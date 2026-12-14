// Inspect a small, orientation-corrected preview. No pixels or scores leave the browser.
export async function photoWarnings(file) {
  if (!file || file.size > 12 * 1024 * 1024) return [];
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...head);
  if (!(signature.startsWith('\x89PNG\r\n\x1a\n') || (head[0] === 255 && head[1] === 216)
    || (signature.startsWith('RIFF') && signature.slice(8) === 'WEBP'))) return [];

  const url = URL.createObjectURL(file);
  const image = new Image();
  const canvas = document.createElement('canvas');
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 960 / Math.max(image.naturalWidth, image.naturalHeight));
    const width = canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', {willReadFrequently:true});
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const rgba = context.getImageData(0, 0, width, height).data;
    const gray = new Uint8Array(width * height);
    let bright = 0;
    for (let i = 0; i < gray.length; i++) {
      const p = i * 4;
      gray[i] = (54 * rgba[p] + 183 * rgba[p+1] + 19 * rgba[p+2]) >> 8;
      if (gray[i] > 95) bright++;
    }
    if (bright < gray.length * 0.12) return ['Снимок слишком тёмный. Добавьте освещение и снимите документ ещё раз.'];

    // Measure both axes so the long outside border of a page does not count as text.
    const marginX = Math.max(1, Math.floor(width * 0.07));
    const marginY = Math.max(1, Math.floor(height * 0.07));
    const tiles = new Uint32Array(16 * 16);
    let cornerPixels = 0, gradients = 0, curvature = 0;
    for (let y = marginY; y < height - marginY; y++) {
      for (let x = marginX; x < width - marginX; x++) {
        const i = y * width + x;
        const dx = Math.abs(gray[i+1] - gray[i-1]);
        const dy = Math.abs(gray[i+width] - gray[i-width]);
        if (dx + dy > 12) {
          gradients += dx + dy;
          curvature += Math.abs(4*gray[i] - gray[i-1] - gray[i+1] - gray[i-width] - gray[i+width]);
        }
        if (dx > 12 && dy > 12) {
          cornerPixels++;
          tiles[Math.floor(y*16/height)*16 + Math.floor(x*16/width)]++;
        }
      }
    }
    if (gradients === 0 || curvature / gradients < 0.16) {
      return ['Детали текста плохо различимы. Коснитесь текста для фокусировки, удерживайте телефон неподвижно и переснимите.'];
    }
    const tilesWithDetail = tiles.filter(n => n >= Math.max(3, gray.length / 64000)).length;
    if (Math.min(image.naturalWidth, image.naturalHeight) < 280 || tilesWithDetail <= 16 || cornerPixels < gray.length * 0.0007) {
      return ['Текст может быть слишком мелким. Поднесите камеру ближе или обрежьте лишний фон вокруг документа.'];
    }
    return [];
  } catch {
    // The importer reports invalid image files and its own file limits.
    return [];
  } finally {
    image.removeAttribute('src');
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}


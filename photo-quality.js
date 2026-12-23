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
    const zone=(x,y)=>['вверху','посередине','внизу'][Math.floor(y*3/height)]+' '+['слева','по центру','справа'][Math.floor(x*3/width)];
    let location='',bright = 0;
    for (let i = 0; i < gray.length; i++) {
      const p = i * 4;
      gray[i] = (54 * rgba[p] + 183 * rgba[p+1] + 19 * rgba[p+2]) >> 8;
      if (gray[i] > 95) bright++;
    }
    if (bright < gray.length * 0.12 && gray.filter(v=>v>45).length<gray.length*.12) return ['Снимок слишком тёмный. Добавьте освещение и снимите документ ещё раз.'];

    // Look for washed-out frames or a clipped highlight on a darker page.
    const washed=gray.reduce((n,v)=>n+(v>=248),0);
    const ink=gray.reduce((n,v)=>n+(v<175),0);
    let glare=washed>gray.length*.93&&ink<gray.length*.001;
    for(const divisor of [10,14,22,32]){const r=Math.floor(Math.min(width,height)/divisor);
    if(!glare&&r>=8&&washed<gray.length*.5){
      for(let y=r*2;y<height-r*2&&!glare;y+=Math.floor(r/2)){
        for(let x=r*2;x<width-r*2;x+=Math.floor(r/2)){
          let white=0,ring=0;
          for(let a=-4;a<=4;a++)for(let b=-4;b<=4;b++){
            const v=gray[(y+Math.round(a*r/2))*width+x+Math.round(b*r/2)];
            if(a*a+b*b<=4&&v>=252)white++;
            if(Math.max(Math.abs(a),Math.abs(b))===4&&v>60&&v<230)ring++;
          }
          if(white===13&&ring>=24){location=zone(x,y);glare=true;break}
        }
      }
    }
    }
    const warnings=[];
    if(glare)warnings.push('Возможна засветка'+(location?' '+location:'')+'. Выключите вспышку, переместите документ под рассеянный свет и проверьте, видны ли все строки.');
    // Repeated narrow dark strokes touching a frame edge suggest clipped characters.
    function cut(length,at){
      let runs=0,start=-1;
      for(let j=1;j<length-1;j++){
        const dark=at(j,1)<135&&at(j,3)<160;
        if(dark&&start<0)start=j;
        if(!dark&&start>=0){
          if(j-start<length*.04&&at(start-1,1)>155&&at(j,1)>155)runs++;
          start=-1;
        }
      }
      return runs>=4;
    }
    if(Math.min(width,height)>100&&(
      cut(height,(y,x)=>gray[y*width+x])||cut(height,(y,x)=>gray[(y+1)*width-1-x])||
      cut(width,(x,y)=>gray[y*width+x])||cut(width,(x,y)=>gray[(height-1-y)*width+x]))){
      warnings.push('Возможно, текст обрезан по краю. Отодвиньте камеру, чтобы в кадр вошли все четыре угла документа.');
    }
    if(warnings.length)return warnings;

    // Measure both axes so the long outside border of a page does not count as text.
    const marginX = Math.max(1, Math.floor(width * 0.07));
    const marginY = Math.max(1, Math.floor(height * 0.07));
    const tiles = new Uint32Array(16 * 16);
    const regions=Array.from({length:9},()=>({g:0,c:0,n:0}));
    let cornerPixels = 0, gradients = 0, curvature = 0;
    for (let y = marginY; y < height - marginY; y++) {
      for (let x = marginX; x < width - marginX; x++) {
        const i = y * width + x;
        const dx = Math.abs(gray[i+1] - gray[i-1]);
        const dy = Math.abs(gray[i+width] - gray[i-width]);
        if (dx + dy > 12) {
          const region=regions[Math.floor(y*3/height)*3+Math.floor(x*3/width)];
          region.g+=dx+dy;region.n++;
          region.c+=Math.abs(4*gray[i]-gray[i-1]-gray[i+1]-gray[i-width]-gray[i+width]);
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
      return ['Текст может быть размыт. Коснитесь текста для фокусировки, удерживайте телефон неподвижно и переснимите.'];
    }
    const weak=regions.findIndex(v=>v.n>Math.max(120,gray.length*.003)&&v.c/v.g<.19&&curvature/gradients>.26);
    if(weak>=0)return ['Возможно, текст размыт '+zone((weak%3+.5)*width/3,(Math.floor(weak/3)+.5)*height/3)+'. Коснитесь этой области для фокусировки и переснимите страницу.'];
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


export async function checkPhoto(file,signal){
  while(file&&!signal?.aborted){
    const warnings=await photoWarnings(file);
    if(signal?.aborted)return null;
    if(!warnings.length)return file;
    const dialog=document.createElement('dialog');
    dialog.className='photo-check';
    dialog.setAttribute('aria-label','Проверка качества снимка');
    const add=(tag,text)=>{
      const el=document.createElement(tag);el.textContent=text;dialog.append(el);return el;
    };
    add('style',`
      @media(min-width:640px) and (max-height:500px){
        dialog.photo-check[open]{display:grid;width:min(96vw,780px);max-width:96vw;grid-template-columns:32% 1fr;gap:6px 16px;padding:12px}
        .photo-check img{grid-area:1/1/10/2;height:min(70dvh,270px);align-self:center}
        .photo-check :is(h2,p,button){grid-column:2;margin:0;line-height:1.25}
        .photo-check p,.photo-check button{font-size:15px}
        .photo-check button{padding:7px;min-height:44px}
      }`);
    add('h2','Проверьте снимок');
    add('p','Страница на фото «'+file.name+'». Проверьте её перед загрузкой.');
    const preview=add('img','');
    preview.alt='Снимок документа';
    const url=URL.createObjectURL(file);
    preview.src=url;
    for(const text of warnings)add('p',text);
    const original=file;
    try{
      file=await new Promise(resolve=>{
        const finish=value=>{signal?.removeEventListener('abort',cancel);resolve(value)};
        const cancel=()=>finish(null);
        signal?.addEventListener('abort',cancel,{once:true});
        dialog.oncancel=cancel;
        const picker=add('input','');picker.type='file';picker.hidden=true;picker.accept='image/jpeg,image/png,image/webp';
        picker.onchange=()=>{if(picker.files.length)finish(picker.files[0])};
        const replace=add('button','Переснять или заменить');replace.className='primary';
        replace.onclick=()=>picker.click();
        add('button','Распознать этот снимок').onclick=()=>finish(original);
        add('button','Пропустить снимок').onclick=cancel;
        document.body.append(dialog);dialog.showModal();
      });
    }finally{
      dialog.close();dialog.remove();URL.revokeObjectURL(url);
    }
    if(file===original)return file;
  }
  return null;
}





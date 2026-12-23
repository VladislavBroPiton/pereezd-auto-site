// All model, font and worker requests resolve against this module's own origin.
const asset = path => new URL(path, import.meta.url).href;
const limit = {bytes: 12 * 1024 * 1024, pages: 6, side: 2600, pixels: 50000000, chars: 200000};
const stopped = () => new DOMException('Распознавание отменено.', 'AbortError');
function check(signal) {
  if (signal?.aborted) throw stopped();
}

function mrzCheck(value,digit) {
  const weights=[7,3,1];
  const sum=Array.from(value,(c,i)=>(c==='<' ? 0 : parseInt(c,36))*weights[i%3])
    .reduce((a,b)=>a+b,0);
  return /^\d$/.test(digit) && sum%10===Number(digit);
}

function makeOCR(progress, signal) {
  // Owning the worker from construction allows cancellation during model download as well.
  const worker = new Worker(asset('ocr/worker.min.js'));
  let resolve, reject, sequence = 0, pageLabel = '';
  const langs = ['eng','rus','kat'];
  let activeLangs = '', loadedMrz = false;
  worker.onmessage = ({data: packet}) => {
    if (packet.status === 'resolve') resolve?.(packet.data);
    if (packet.status === 'reject') reject?.(new Error('Не удалось обработать изображение. Попробуйте более чёткий снимок или повторите загрузку модулей.'));
    if (packet.status === 'progress' && packet.data.status === 'recognizing text')
      progress(pageLabel + 'Распознавание: ' + Math.round(packet.data.progress * 100) + '%');
  };
  worker.onerror = () => reject?.(new Error('Модуль распознавания не загрузился. Проверьте соединение и попробуйте ещё раз.'));
  const cancel = () => { worker.terminate(); reject?.(stopped()); };
  signal?.addEventListener('abort', cancel, {once:true});
  function run(action, payload, transfer = []) {
    check(signal);
    return new Promise((ok, fail) => {
      resolve = ok; reject = fail;
      worker.postMessage({workerId:'document',jobId:String(++sequence),action,payload}, transfer);
    });
  }
  async function activate(languages) {
    const name=languages.join('+');
    if (activeLangs===name) return;
    await run('initialize',{langs:languages,oem:1,config:{}});
    activeLangs=name;
  }
  function load(languages) {
    return run('loadLanguage',{langs:languages,options:{langPath:asset('ocr/'),lstmOnly:true,gzip:true}});
  }
  return {
    async init() {
      progress('Загрузка модулей русского, английского и грузинского распознавания…');
      await run('load', {options:{lstmOnly:true,corePath:asset('ocr/tesseract-core-lstm.wasm.js')}});
      await load(langs);
      await activate(langs);
    },
    async read(canvas, label, page, lines, quality) {
      pageLabel = label;
      const blob = await new Promise(ok => canvas.toBlob(ok, 'image/png'));
      if (!blob) throw new Error('Не удалось подготовить изображение.');
      const image = new Uint8Array(await blob.arrayBuffer());
      await activate(quality?.rowLanguage?[quality.rowLanguage]:langs);
      const read = async(options={}) => {
        const result=await run('recognize',{image,options,output:{text:true,blocks:!!lines}});
        if(quality&&quality.score===undefined)quality.score=result.confidence||0;
        if(lines)for(const block of result.blocks||[])for(const para of block.paragraphs||[])for(const line of para.lines||[]){
          if(!line.bbox)continue;
          const {x0,y0,x1,y1}=line.bbox;
          const box=appendBox(lines,line.text,page,[x0,y0,x1,y1],canvas.width,canvas.height);
          if(box)for(const word of line.words||[]){
            const vin=word.text?.trim().toUpperCase();
            if(!/^[A-Z0-9]{17}$/.test(vin)||word.symbols?.length!==17)continue;
            box.vinSymbols=word.symbols.map((s,index)=>({index,confidence:s.confidence,
              x:s.bbox?.x0/canvas.width,y:s.bbox?.y0/canvas.height,
              w:(s.bbox?.x1-s.bbox?.x0)/canvas.width,h:(s.bbox?.y1-s.bbox?.y0)/canvas.height}));
          }
        }
        return result.text || '';
      };
      if(quality?.rowLanguage)return read({tessedit_pageseg_mode:'7'});
      let text=await read();
      if (/P[<«][A-Z]{3}|(?:[<«]\s*){5}/i.test(text)) {
        progress('Уточняем машиночитаемые строки паспорта…');
        if (!loadedMrz) { await load(['ocrb_int']); loadedMrz=true; }
        await activate(['ocrb_int']);
        const mrz=(await read({tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<'}))
          .split('\n').map(line=>line.replace(/\s/g,'')).filter(line=>/^[A-Z0-9<]{44}$/.test(line));
        if (mrz.length===2 && mrz[0].startsWith('P<')) {
          // A second reading can resolve letter/digit ambiguities. Keep the
          // replacement only when both the document and composite checks agree.
          const second=mrz[1];
          if (!mrzCheck(second.slice(0,9),second[9])) {
            await activate(['eng']);
            for (const raw of (await read()).split('\n')) {
              const line=raw.replace(/\s/g,'');
              if (line.length<28 || line.slice(10,28)!==second.slice(10,28)) continue;
              const alt=line.slice(0,10)+second.slice(10);
              if (mrzCheck(alt.slice(0,9),alt[9]) &&
                  mrzCheck(alt.slice(0,10)+alt.slice(13,20)+alt.slice(21,43),alt[43])) {
                mrz[1]=alt; break;
              }
            }
          }
          text=mrz.join('\n')+'\n'+text.split('\n').filter(line=>!/[<«].*[<«].*[<«]/.test(line)).join('\n');
        }
      }
      // Latin registration plates are particularly prone to script substitutions.
      const plate=/^\s*(?:registration (?:number|plate)|licen[cs]e plate)\s*[:：]\s*(.+)$/im;
      const previous=text.match(plate);
      if (previous && !/^[A-Z0-9][A-Z0-9-]{2,14}$/i.test(previous[1].trim())) {
        await activate(['eng']);
        const retry=(await read()).match(plate);
        if (retry && /^[A-Z0-9][A-Z0-9-]{2,14}$/i.test(retry[1].trim()) && /\d/.test(retry[1]))
          text=text.replace(plate,retry[0]);
      }
      return text;
    },
    close() {
      signal?.removeEventListener('abort', cancel);
      worker.terminate();
    }
  };
}

function makeCanvas(width,height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1,Math.ceil(width)); canvas.height = Math.max(1,Math.ceil(height));
  return canvas;
}

// Rotate the full raster without resampling or dropping the document edges.
function captureUpright(canvas,turn,capture,page){
  if(!capture)return;
  if(!turn){capture(canvas,page);return}
  const side=turn%180!==0,w=canvas.width,h=canvas.height;
  const rotated=makeCanvas(side?h:w,side?w:h),x=rotated.getContext('2d');
  try{
    if(turn===90)x.setTransform(0,1,-1,0,h,0);
    else if(turn===180)x.setTransform(-1,0,0,-1,w,h);
    else x.setTransform(0,-1,1,0,0,w);
    x.drawImage(canvas,0,0);capture(rotated,page);
  }finally{rotated.width=rotated.height=0}
}
function evidence(text){
  return (text.match(/паспорт|фамилия|адрес|выдан|договор|инвойс|транспорт|деклараци|стоимость|регистраци|invoice|registration|engine|total|model|manufacture|\bvin\b|\bmrz\b|P<[A-Z]{3}|<{6}/giu)||[]).length;
}
async function imageText(file, recognize, signal, lines, capture, metrics) {
  const url = URL.createObjectURL(file), image = new Image();
  let canvas;
  const cancel = () => { image.removeAttribute('src'); };
  signal?.addEventListener('abort', cancel, {once:true});
  try {
    image.src = url;
    try { await image.decode(); } catch { check(signal); throw new Error('Изображение не открылось. Выберите JPEG, PNG или WebP.'); }
    check(signal);
    const w = image.naturalWidth, h = image.naturalHeight;
    if (!w || !h || w*h > limit.pixels) throw new Error('Максимальный размер фотографии — 50 мегапикселей. Обрежьте снимок до страницы документа.');
    const scale = Math.min(1,limit.side / Math.max(w,h));
    canvas = makeCanvas(w*scale,h*scale);
    const context = canvas.getContext('2d',{alpha:false});
    context.fillStyle = '#fff';context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);

    const {preparePhoto}=await import('./prepare.js');
    check(signal);
    const {improve,restorePhoto}=await import('./photo.js');
    const photo=improve(canvas);
    check(signal);
    const prepared=preparePhoto(photo.canvas,{keepFrame:true}),work=prepared.canvas;
    const quarter=Math.abs(prepared.angle)>45?90:0;
    try{
      const first={},second={};
      let text,winner=first;
      try{text=await recognize(work,'',1,first)}
      catch(e){check(signal);captureUpright(photo.canvas,quarter,capture,1);throw e}
      if(Math.abs(prepared.angle)>45||first.score<55||!text.trim()||(capture&&!evidence(text))){
        const flipped=makeCanvas(work.width,work.height),ctx=flipped.getContext('2d');
        try{
          ctx.setTransform(-1,0,0,-1,work.width,work.height);ctx.drawImage(work,0,0);
          const other=await recognize(flipped,'',1,second);
          const delta=evidence(other)-evidence(text);
          if(other.trim()&&(!text.trim()||delta>0||(delta===0&&second.score>first.score+3))){winner=second;text=other}
        }finally{flipped.width=flipped.height=0}
      }
      if(metrics)metrics.score=winner.score||0;
      captureUpright(photo.canvas,quarter+(winner===second?180:0),capture,1);
      if(winner.lines){
        prepared.restore(winner.lines,winner===second);
        if(photo.cropped)restorePhoto(winner.lines,photo.map);
        for(const line of winner.lines)lines.push(line);
      }
      // Retry individual fields only on upright full-page A4 declarations.
      if(Math.abs(canvas.width/canvas.height-595/842)<0.004&&winner===first){
        const field=async(x,y,w,rowLanguage)=>{
          const row=makeCanvas(w*4+40,84),ctx=row.getContext('2d');
          ctx.fillStyle='white';ctx.fillRect(0,0,row.width,row.height);
          ctx.drawImage(canvas,x*canvas.width/595.32,y*canvas.height/841.92,w*canvas.width/595.32,11*canvas.height/841.92,20,20,w*4,44);
          return (await recognize(row,'',1,{rowLanguage})).trim();
        };
        if(/сведения о декларанте/iu.test(text)&&/пассажирская таможенная декларация/iu.test(text)){
          const name=(await field(57,281,510,'rus')).replace(/[^А-ЯЁа-яё-]+/g,' ').trim();
          if(/^[А-ЯЁ-]{2,}( [А-ЯЁ-]{2,}){1,2}$/iu.test(name))
            text=text.replace(/^(.*)\n(?=\(фамилия\) \(имя\) \(отчество\))/imu,name+'\n');
        }
        if(/номер кузова/iu.test(text)&&/номер шасси/iu.test(text)&&/прицеп/iu.test(text)){
          const bad=text.match(/\b[A-Z0-9]{15,19}(?= +\d{3,5} *[_ ]*$)/m)?.[0];
          if(bad&&bad.length!==17){
            const vin=(await field(332,420,115,'eng')).toUpperCase().replace(/O/g,'0');
            if(/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)&&vin.slice(0,3)===bad.slice(0,3)&&vin.slice(-4)===bad.slice(-4))
              text=text.replace(bad,vin);
          }
        }
      }
      return text;
    }finally{work.width=work.height=0;photo.canvas.width=0}
  } finally {
    signal?.removeEventListener('abort', cancel);
    image.removeAttribute('src'); URL.revokeObjectURL(url);
    if (canvas) canvas.width = canvas.height = 0;
  }
}

function appendBox(lines,text,page,[x0,y0,x1,y1],width,height) {
  if(!lines||lines.length>=10000||!text?.trim()||![x0,y0,x1,y1].every(Number.isFinite))return;
  const x=Math.max(0,x0/width),y=Math.max(0,y0/height);
  const w=Math.min(1,x1/width)-x,h=Math.min(1,y1/height)-y;
  if(w>0&&h>0){const box={text:text.trim(),page,x,y,w,h};lines.push(box);return box}
}

function extractText(items,styles,viewport,page,lines) {
  let text = '', lastY;
  let parts=[],bounds=null;
  function finish(){
    if(bounds)appendBox(lines,parts.join(' '),page,bounds,viewport.width,viewport.height);
    parts=[];bounds=null;
  }
  for (const item of items) {
    if (typeof item.str !== 'string') continue;
    const y = item.transform[5];
    if (lastY !== undefined && Math.abs(y-lastY) > Math.max(2,item.height*0.55) && !text.endsWith('\n')) {text += '\n';finish()}
    text += item.str + (item.hasEOL ? '\n' : ' ');
    if(lines&&item.str.trim()&&item.width>0){
      const [a,b,c,d,e,f]=item.transform,length=Math.hypot(a,b)||1;
      const style=styles[item.fontName]||{},ascent=style.ascent??0.85,descent=style.descent??-0.2;
      const corners=[];
      for(const width of [0,item.width])for(const offset of [ascent,descent])
        corners.push(viewport.convertToViewportPoint(e+width*a/length+offset*c,f+width*b/length+offset*d));
      const xs=corners.map(v=>v[0]),ys=corners.map(v=>v[1]);
      bounds=[Math.min(bounds?.[0]??Infinity,...xs),Math.min(bounds?.[1]??Infinity,...ys),
        Math.max(bounds?.[2]??-Infinity,...xs),Math.max(bounds?.[3]??-Infinity,...ys)];
      parts.push(item.str);
    }
    if(item.hasEOL)finish();
    lastY = y;
    if (text.length > limit.chars) throw new Error('Документ содержит слишком много текста. Выберите только нужные страницы.');
  }
  finish();return text;
}

async function pdfText(file, recognize, progress, signal, lines, pages, forms) {
  const pdfjs = await import('./pdf/pdf.js');
  pdfjs.GlobalWorkerOptions.workerSrc = asset('pdf/pdf.worker.js');
  check(signal);
  const task = pdfjs.getDocument({
    data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useSystemFonts:true,
    cMapUrl:asset('pdf/cmaps/'),cMapPacked:true,standardFontDataUrl:asset('pdf/standard_fonts/'),
    wasmUrl:asset('pdf/wasm/'),maxImageSize:limit.pixels
  });
  let disposal;
  const destroy = () => { disposal ??= task.destroy().catch(()=>{}); };
  signal?.addEventListener('abort', destroy, {once:true});
  try {
    check(signal);
    const doc = await task.promise;
    if (doc.numPages > limit.pages) throw new Error('В PDF больше 6 страниц. Сохраните нужные страницы отдельным файлом.');
    const chunks = [];
    for (let n=1;n<=doc.numPages;n++) {
      check(signal);
      const label = 'Страница '+n+' из '+doc.numPages+'. ';
      progress(label+'Чтение текста…');
      check(signal);
      const page = await doc.getPage(n);
      let canvas;
      try {
        const content=await page.getTextContent();
        let text = extractText(content.items,content.styles,page.getViewport({scale:1}),n,lines);
        // A sparse text layer may contain only a page number above a scanned document.
        if (text.replace(/\s/g,'').length < 70) {
          const viewport = page.getViewport({scale:1});
          const dim = page.getViewport({scale:Math.min(3,limit.side/Math.max(viewport.width,viewport.height))});
          canvas = makeCanvas(dim.width,dim.height);
          await page.render({canvas,viewport:dim}).promise;
          const scan = await recognize(canvas,label,n);
          if (scan.trim()) {
            const normalizeLine = line => line.trim().replace(/\s+/gu,' ').toLowerCase();
            const remaining = new Map();
            for (const line of text.split(/\r?\n/u)) {
              const key = normalizeLine(line);
              remaining.set(key,(remaining.get(key)||0)+1);
            }
            const extra = scan.split(/\r?\n/u).filter(line => {
              const key = normalizeLine(line), count = remaining.get(key)||0;
              if (!count) return true;
              remaining.set(key,count-1);
              return false;
            });
            text += '\n' + extra.join('\n');
          }
        }
        if(forms&&/декларанте|номер кузова/iu.test(text)){
          const {inspectForm}=await import('./ptd-form.js');
          forms[n-1]=await inspectForm(page,text);
        }
        chunks.push(text);pages?.push(text);
      } finally {
        if (canvas) canvas.width = canvas.height = 0;
        page.cleanup();
      }
    }
    return chunks.join('\n');
  } catch (error) {
    check(signal);
    if (error.name === 'PasswordException') throw new Error('Этот PDF защищён паролем. Выберите открытую копию или фотографию страницы.');
    if (error.name === 'InvalidPDFException') throw new Error('Повреждённый PDF. Выберите другой файл.');
    throw error;
  } finally {
    signal?.removeEventListener('abort',destroy);
    destroy();
    await disposal;
  }
}

export async function readDocument(file,{progress=()=>{},signal,lines,pages,capture,metrics,forms}={}) {
  check(signal);
  if (!file?.size || file.size>limit.bytes) throw new Error('Выберите непустой файл размером до 12 МБ.');
  const magic = new Uint8Array(await file.slice(0,12).arrayBuffer());
  const header = String.fromCharCode(...magic);
  const pdf = header.startsWith('%PDF-');
  const image = header.startsWith('\x89PNG\r\n\x1a\n') || (magic[0]===255 && magic[1]===216)
    || (header.startsWith('RIFF') && header.slice(8)==='WEBP');
  if (!pdf && !image) throw new Error('Поддерживаются JPEG, PNG, WebP и PDF. Снимки HEIC сохраните в JPEG.');
  check(signal);
  let ocr;
  async function recognize(canvas,label,page=1,quality) {
    check(signal);
    if(pdf)capture?.(canvas,page);
    if (!ocr) { ocr=makeOCR(progress,signal); await ocr.init(); }
    if(quality&&lines)quality.lines=[];
    return ocr.read(canvas,label,page,quality?quality.lines:lines,quality);
  }
  try {
    progress(pdf?'Открываем документ на устройстве…':'Проверяем наклон и контраст снимка…');
    const text = pdf ? await pdfText(file,recognize,progress,signal,lines,pages,forms) : await imageText(file,recognize,signal,lines,capture,metrics);
    check(signal);
    if (!text.trim()) throw new Error('Текст не найден. Попробуйте ровный снимок при хорошем освещении.');
    if (text.length>limit.chars) throw new Error('Слишком много текста. Выберите только нужные страницы.');
    return text.trim();
  } finally {
    ocr?.close();
  }
}

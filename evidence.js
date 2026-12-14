import {fields} from './form.js';
import {translatedLabel} from './scan/assist.js';
// Coordinates are normalised to the upright image / rendered PDF viewport.
const normalized=text=>String(text??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}<]+/gu,'');
const tag=(name,text)=>Object.assign(document.createElement(name),{textContent:text});

export function locateLine(lines,source,value){
  if(!Array.isArray(lines))return null;
  const parts=String(source).split(' · ').map(normalized).filter(Boolean);
  const target=normalized(value);
  const ranked=[];
  for(const line of lines){
    const text=normalized(line.text);
    if(!text||![line.x,line.y,line.w,line.h].every(Number.isFinite)||line.w<=0||line.h<=0)continue;
    let score=0;
    if(parts.includes(text))score=4;
    else if(parts.some(part=>part.length>=5&&text.includes(part)))score=3;
    else if(target.length>=4&&text.includes(target))score=2;
    if(score&&target.length>=2&&text.includes(target))score+=0.5;
    if(score)ranked.push({line,score});
  }
  ranked.sort((a,b)=>b.score-a.score);
  if(!ranked.length)return null;
  const {line,score}=ranked[0];
  // The same physical line can be recognised by multiple OCR passes.
  const ambiguous=ranked.some(other=>other.score===score&&
    (other.line.page!==line.page||Math.abs(other.line.y-line.y)>line.h*.55||Math.abs(other.line.x-line.x)>.04));
  return ambiguous?null:line;
}

async function pagePixels(file,pageNumber){
  if((await file.slice(0,5).text())!=='%PDF-'){
    const image=new Image(),url=URL.createObjectURL(file);
    try{image.src=url;await image.decode();return {image,width:image.naturalWidth,height:image.naturalHeight}}
    finally{URL.revokeObjectURL(url)}
  }
  const pdfjs=await import('./scan/pdf/pdf.js');
  const path=name=>new URL('./scan/pdf/'+name,import.meta.url).href;
  pdfjs.GlobalWorkerOptions.workerSrc=path('pdf.worker.js');
  const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,
    cMapUrl:path('cmaps/'),cMapPacked:true,standardFontDataUrl:path('standard_fonts/'),wasmUrl:path('wasm/')});
  try{
    const pdf=await task.promise,page=await pdf.getPage(pageNumber),original=page.getViewport({scale:1});
    const viewport=page.getViewport({scale:Math.min(3,2400/Math.max(original.width,original.height))});
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    await page.render({canvas,viewport}).promise;
    return {image:canvas,width:canvas.width,height:canvas.height};
  }finally{await task.destroy()}
}

function fragment(pixels,box,whole){
  const {image,width,height}=pixels;
  const x=box.x*width,y=box.y*height,w=box.w*width,h=box.h*height;
  const left=whole?0:Math.max(0,x-h),top=whole?0:Math.max(0,y-h);
  const right=whole?width:Math.min(width,x+w+h),bottom=whole?height:Math.min(height,y+h*2);
  const cropW=right-left,cropH=bottom-top,scale=Math.min(2,1600/Math.max(cropW,cropH));
  const out=document.createElement('canvas');out.width=Math.ceil(cropW*scale);out.height=Math.ceil(cropH*scale);
  out.style.cssText='display:block;width:100%;height:auto;margin:12px 0';
  out.setAttribute('role','img');out.setAttribute('aria-label',whole?'Страница с отмеченной строкой':'Увеличенная строка документа');
  const ctx=out.getContext('2d');ctx.drawImage(image,left,top,cropW,cropH,0,0,out.width,out.height);
  ctx.strokeStyle='#c14500';ctx.lineWidth=Math.max(2,out.width/(whole?180:450));
  ctx.strokeRect((x-left)*scale,(y-top)*scale,w*scale,h*scale);
  return out;
}

export function evidenceControl(doc,source,value){
  const box=locateLine(doc.lines,source,value);
  if(!box||!doc.file?.slice)return tag('small','Точную строку не удалось выделить. Сверьте текст с оригиналом.');
  const button=tag('button','Показать строку на оригинале');button.type='button';
  button.onclick=async()=>{
    const dialog=document.createElement('dialog');dialog.setAttribute('aria-label','Строка на оригинале');
    dialog.style.cssText='width:min(94vw,720px);max-width:94vw;max-height:90dvh;overflow:auto';
    const close=tag('button','Закрыть'),heading=tag('h2','Строка на оригинале'),caption=tag('p',doc.file.name+' · Страница '+box.page);
    const view=tag('div','Открываем страницу…');view.setAttribute('role','status');
    dialog.append(close,heading,caption,view,tag('p',source));document.body.append(dialog);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});close.onclick=()=>dialog.close();dialog.showModal();
    try{
      const pixels=await pagePixels(doc.file,box.page);if(!dialog.open)return;
      view.replaceChildren(fragment(pixels,box,false));const details=tag('details','');
      details.append(tag('summary','Показать страницу целиком'));
      details.addEventListener('toggle',()=>{if(details.open&&!details.querySelector('canvas'))details.append(fragment(pixels,box,true))});
      view.append(details);
    }catch{if(dialog.open)view.textContent='Не удалось показать фрагмент. Откройте оригинал и сверьте строку.'}
  };
  return button;
}

export async function savedLineFragment(file,source,value,signal){
  const {readDocument}=await import('./scan/read.js'),lines=[];
  await readDocument(file,{lines,signal});
  const page=/^Стр\.\s*(\d+)\s*·/u.exec(source);
  const box=locateLine(page?lines.filter(line=>line.page===Number(page[1])):lines,source,value);
  if(!box)return null;
  const pixels=await pagePixels(file,box.page);
  return signal.aborted?null:fragment(pixels,box,false);
}

export function lineAssignmentControl(doc,assign,target){
  const lines=[],seen=new Map();
  for(const l of doc.lines||[]){
    if(!l.text||![l.page,l.x,l.y,l.w,l.h].every(Number.isFinite)||l.w<=0||l.h<=0)continue;
    const key=l.page+' '+normalized(l.text),matching=seen.get(key)||[];
    if(matching.some(prior=>Math.abs(prior.y-l.y)<l.h*.55&&Math.abs(prior.x-l.x)<.04))continue;
    matching.push(l);seen.set(key,matching);lines.push(l);
  }
  if(!lines.length||!doc.file)return null;
  const open=tag('button','Выбрать строку на оригинале');open.type='button';
  open.onclick=()=>{
    const dialog=document.createElement('dialog');dialog.setAttribute('aria-label','Перенос строки с оригинала');
    dialog.style.cssText='width:min(94vw,800px);max-width:94vw;max-height:92dvh;overflow:auto';
    const close=tag('button','Закрыть'),heading=tag('h2','Перенос строки с оригинала'),pages=document.createElement('select');
    pages.setAttribute('aria-label','Страница документа');
    for(const n of [...new Set(lines.map(l=>l.page))].sort((a,b)=>a-b))pages.add(new Option('Страница '+n,n));
    const stage=document.createElement('div'),crop=document.createElement('div'),rows=document.createElement('select');
    rows.setAttribute('aria-label','Распознанная строка');
    const field=document.createElement('select');field.setAttribute('aria-label','Поле декларации');field.add(new Option('Выберите поле декларации',''));
    const available=target?[target]:fields;
    for(const f of available)field.add(new Option(f.label,f.key));
    if(target){field.value=target.key;field.disabled=true}
    const valueLabel=tag('label','Значение после проверки'),save=tag('button','Добавить в сверку'),notice=tag('p','');
    notice.setAttribute('role','status');let editor,line,pixels,generation=0;
    function chooseField(){
      const f=available.find(f=>f.key===field.value);
      editor=document.createElement(f?.options?'select':'input');editor.required=true;
      if(f?.options){editor.add(new Option('Выберите значение',''));for(const opt of f.options)editor.add(new Option(opt,opt))}
      else {editor.type=f?.type||'text';if(f?.type==='number'){editor.min=f.key==='price'?'0.01':'0';editor.step=f.key==='price'?'any':'1'}if(f?.pattern)editor.pattern=f.pattern;editor.maxLength=f?.maxLength||400}
      const parsed=doc.parsed?.candidates?.find(c=>c.key===field.value&&locateLine([line].filter(Boolean),c.source,c.value));
      editor.value=parsed?.value||line?.text||'';
      valueLabel.replaceChildren('Значение после проверки',editor);save.disabled=!line||!f;
    }
    function selectLine(index){
      line=lines[index];rows.value=String(index);crop.replaceChildren(fragment(pixels,line,false));
      const caption=translatedLabel(line.text);
      if(caption){crop.append(tag('p',caption.original+' — '+caption.translation));if(!target)field.value=caption.field}
      for(const b of stage.querySelectorAll('button'))b.style.borderColor=b.dataset.line===String(index)?'#a14300':'#2c7a6a';
      chooseField();
    }
    async function showPage(){
      const job=++generation;line=null;pixels=null;chooseField();crop.replaceChildren();stage.replaceChildren();rows.replaceChildren(new Option('Выберите строку',''));rows.disabled=true;
      notice.textContent='Открываем страницу…';
      try{
        const n=Number(pages.value),p=await pagePixels(doc.file,n);if(job!==generation||!dialog.open)return;pixels=p;
        const canvas=document.createElement('canvas'),s=Math.min(1,1600/Math.max(p.width,p.height));
        canvas.width=Math.max(1,Math.round(p.width*s));canvas.height=Math.max(1,Math.round(p.height*s));
        canvas.getContext('2d').drawImage(p.image,0,0,canvas.width,canvas.height);canvas.style.cssText='display:block;width:100%;height:auto';
        canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Оригинал документа, страница '+n);
        stage.style.position='relative';stage.append(canvas);
        lines.forEach((l,i)=>{
          if(l.page!==n)return;
          rows.add(new Option(l.text,i));const b=document.createElement('button');b.type='button';b.dataset.line=i;b.setAttribute('aria-label',l.text);
          b.style.cssText='position:absolute;margin:0;padding:0;min-height:0;min-width:0;border:1px solid #2c7a6a;border-radius:0;background:transparent;left:'+100*l.x+'%;top:'+100*l.y+'%;width:'+100*l.w+'%;height:'+100*l.h+'%';
          b.onclick=()=>selectLine(i);stage.append(b);
        });
        rows.disabled=false;notice.textContent='Коснитесь строки на странице или выберите её из списка.';
      }catch{if(job===generation)notice.textContent='Не удалось открыть оригинал. Закройте окно и повторите.'}
    }
    pages.onchange=showPage;rows.onchange=()=>{if(rows.value!=='')selectLine(Number(rows.value));else{line=null;crop.replaceChildren();chooseField()}};
    field.onchange=chooseField;save.onclick=()=>{
      if(!line||!field.value||!editor.reportValidity()||!editor.value.trim())return;
      assign({key:field.value,value:editor.value.trim(),source:line.text});dialog.close();
    };
    close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    dialog.append(close,heading,tag('p',doc.file.name),pages,notice,stage,rows,crop,field,valueLabel,save);
    document.body.append(dialog);dialog.showModal();showPage();
  };
  return open;
}

const alternatives={S:'5','5':'S',B:'8','8':'B',Z:'2','2':'Z',G:'6','6':'G',T:'7','7':'T'};
export function vinQuestions(doc,otherVins){
  const c=doc.parsed?.candidates.find(c=>c.key==='vin');if(!c)return [];
  const vin=c.value,box=locateLine(doc.lines,c.source,vin);if(!box)return [];
  const result=[];
  for(let i=0;i<vin.length;i++){
    const alt=alternatives[vin[i]],changed=vin.slice(0,i)+alt+vin.slice(i+1);
    if(!alt||doc.checkedVin?.[i]===vin[i])continue;
    const symbol=box.vinSymbols?.[i],reference=otherVins.includes(changed);
    if(reference||Number.isFinite(symbol?.confidence)&&symbol.confidence<78)result.push({c,vin,index:i,alt,box,symbol});
  }
  return result;
}
export function vinQuestionControl(doc,q,resolve){
  const open=tag('button','Проверить символ VIN № '+(q.index+1));open.type='button';
  open.onclick=async()=>{
    const dialog=document.createElement('dialog'),title=tag('h2','Какой символ виден в VIN?'),view=tag('div','Загружаем оригинал…'),close=tag('button','Закрыть');
    dialog.setAttribute('aria-label',title.textContent);close.onclick=()=>dialog.close();
    const position=tag('p','Позиция '+(q.index+1)+' · '),mark=tag('mark',q.vin[q.index]);
    position.append(q.vin.slice(0,q.index),mark,q.vin.slice(q.index+1));dialog.append(close,title,position,view);
    document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
    try{
      const p=await pagePixels(doc.file,q.box.page);if(!dialog.open)return;
      const precise=q.symbol&&[q.symbol.x,q.symbol.y,q.symbol.w,q.symbol.h].every(Number.isFinite)&&q.symbol.w>0&&q.symbol.h>0;
      const start=q.box.text.toUpperCase().indexOf(q.vin);
      if(!precise&&start>=0){
        const unit=q.box.w/q.box.text.length,index=start+q.index,left=Math.max(0,index-2),right=Math.min(q.box.text.length,index+3);
        const region={...q.box,x:q.box.x+unit*left,w:unit*(right-left)};
        view.replaceChildren(tag('small','Область символа по расположению текста'),fragment(p,region,false),fragment(p,q.box,false));
      }else view.replaceChildren(fragment(p,precise?q.symbol:q.box,false));
      for(const ch of [q.vin[q.index],q.alt]){
        const choose=tag('button',ch);choose.onclick=()=>{resolve(ch);dialog.close()};dialog.append(choose);
      }
    }catch{view.textContent='Не удалось открыть оригинал. Повторите проверку.'}
  };
  return open;
}

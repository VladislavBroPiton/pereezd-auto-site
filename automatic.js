import {expandFiles,acceptsOffice,officeType,readOffice} from './office-import.js';
import {provenance,corroborate,rankPages,recordSources,explain,oneField,target,installChecks} from './check-fields.js';
import {pages as requiredPages} from './journey.js';
const pageLabels=['Паспорт с фото','Регистрация','Техпаспорт','Договор или инвойс'];
function showPack(result,data,rows,pick,review,retake,issues=[]){
 const box=node('section');box.id='pack-report';
 const gaps=requiredPages.map(([,keys])=>keys.filter(k=>!String(data[k]??'').trim()));
 const blocked=issues.length>0;
 const affected=requiredPages.map(([,keys])=>issues.filter(k=>keys.includes(k)||k==='buyer'&&keys.some(x=>x==='surname'||x==='price')));
 const ready=gaps.filter((a,i)=>!a.length&&!affected[i].length).length;
 box.dataset.blocked=String(blocked);
 box.dataset.ready=String(ready);
 box.append(node('h3',blocked?'Проверьте расхождения':ready===4?'Все 4 раздела заполнены':'Готово разделов — '+ready+' из 4'));
 const meter=node('progress');meter.max=4;meter.value=ready;meter.setAttribute('aria-label','Готовность разделов');box.append(meter);
 if(blocked){
   const note=node('p',issues.includes('vin')?'VIN различается. Сверьте номера в документах и в черновике.':'Сверьте данные с оригиналами. Подробности под списком.');
   note.setAttribute('role','alert');box.append(note,node('small','Новые данные не сохранены. Ниже показан прежний черновик. Загрузите комплект повторно без ошибочных файлов.'));
 }else if(ready===4)box.append(node('small','Сверьте заполненные поля с оригиналами перед продолжением.'));
 const list=node('ul');
 gaps.forEach((missing,i)=>{
  const [,keys,kind,hint]=requiredPages[i];
  const issue=affected[i],partial=missing.length&&missing.length<keys.length;
  const li=node('li');li.dataset.section=kind;li.dataset.done=String(!missing.length&&!issue.length);
  const meta=keys.map(k=>data[k]&&provenance(data,k));
  const sources=[...new Set(meta.map(m=>m?.name).filter(Boolean))];
  const recognized=meta.every(m=>m?.name&&m.kind===kind);
  li.dataset.state=issue.length?'conflict':missing.length?'missing':'complete';
  const label=issue.length?'! Расхождение':missing.length?(partial?'Нужны данные':'Нужна страница'):recognized?'✓ Распознано':'✓ Заполнено';
  const header=node('div');header.className='pack-heading';
  header.append(node('strong',pageLabels[i]),node('span',label));li.append(header);
  if(issue.length)li.append(node('small','Сверьте '+issue.map(k=>k==='buyer'?'ФИО покупателя':k==='vin'?'VIN':names[k]||k).join(', ')+'.'));
  else if(partial)li.append(node('small','Не хватает данных — '+missing.map(k=>names[k]||k).join(', ')+'.'));
  if(sources.length)li.append(node('small',sources.join(' · ')));
  if(missing.length&&!blocked){
   if(missing.length===keys.length)li.append(node('small',hint));
   if(missing.length===1&&partial)li.append(target(missing[0],retake));
   else if(missing.length<keys.length){
     const details=node('details');
     details.append(node('summary','Доснять отдельные строки ('+missing.length+')'));
     for(const k of missing)details.append(target(k,retake));
     li.append(details);
   }
   const btn=action(['Добавить разворот с фото','Добавить страницу с регистрацией',missing.length===1&&missing[0]==='engine'?'Добавить оборот или заключение':'Добавить сторону с данными авто','Добавить страницу с ценой'][i],pick);
   btn.dataset.need=String(i);li.append(btn);
  }
  list.append(li);
 });
 box.append(list);
 const next=action(blocked?'Загрузить исправленный комплект':ready===4?'Проверить заполненные данные':'Добавить недостающие страницы',!blocked&&ready===4?review:pick);
 next.className='primary';next.id='pack-next';box.append(next);
 result.prepend(box);
}


import {encodePage,cloudScan} from './cloud-ocr.js';
import {makeGrid} from './grid.js';
const voteKeys=new Set(['surname','name','patronymic','documentNumber','documentDate','vin','plate','make','model','engine','manufacture','currency','price','address']);
function extracted(t){
 try{const row=readPage(t);return Object.keys(row.out).some(k=>row.out[k]&&Object.hasOwn(names,k))?row:null}catch{return null}
}
function distinct(key,x,y){return !!x&&!!y&&comparable(key,x)!==comparable(key,y)}
export async function verifyDifferences(page,signal,show){
 const {cloud,text,image}=page;
 if(!cloud||!image||cloud.status==='retry'||cloud.second)return;
 const left=extracted(text),right=extracted(cloud.text);
 if(!left||!right||left.kind!==right.kind)return;
 const keys=[...voteKeys].filter(k=>distinct(k,left.out[k],right.out[k]));
 if(!keys.length)return;
 const mrz=cloud.status==='checked';
 if(mrz&&(keys.length!==1||keys[0]!=='documentNumber'))return;
 show('Данные расходятся. Проверяем ещё раз — '+keys.map(k=>names[k]).join(', ')+'…');
 try{
  const src=mrz?await makeGrid(image):image;
  if(!src)return;
  signal.throwIfAborted();
  const r=await fetch('/api/recognize',{method:'POST',headers:{'Content-Type':'application/json','X-PTD-Scan':'1','X-PTD-Verify':mrz?'grid':'page'},body:JSON.stringify([src]),signal:AbortSignal.any([signal,AbortSignal.timeout(35000)]),cache:'no-store',redirect:'error'});
  if(!r.ok)return;
  const {reading}=await r.json();
  if(!reading||typeof reading!=='string')return;
  if(mrz){
   if(!/^[A-Z0-9]{9}$/.test(reading)||!cloud.text.split('\n')[1]?.startsWith(reading))return;
   cloud.vote={documentNumber:reading};
  }else{
   const third=extracted(reading);
   if(third?.kind===right.kind)cloud.vote=third.out;
  }
 }catch{signal.throwIfAborted()}
 finally{delete page.image}
}

export function reconcile(pages){
 const merged=[],notes=[];
 for(const page of pages){
  const {text,source,cloud}=page;
  if(!cloud){merged.push(page);continue}
  if(cloud.status==='retry'||cloud.status!=='checked'&&/P<[A-Z]{3}|<{5}|>{5}|\bMRZ\b/i.test(text+'\n'+cloud.text)){
   throw Error(source+' · Не удалось проверить строки паспорта. Переснимите их целиком, без бликов.');
  }
  const parse=t=>{try{const row=readPage(t);return Object.keys(row.out).some(k=>row.out[k]&&Object.hasOwn(names,k))?row:null}catch{return null}};
  const local=parse(text),remote=parse(cloud.text);
  const second=cloud.second&&parse(cloud.second);
  if(!remote&&!local)throw Error(source+' · Не удалось прочитать страницу. Загрузите более чёткий снимок.');
  if(cloud.status==='checked'&&(!remote||remote.kind!=='passport'||!remote.out.documentNumber))throw Error('Не удалось проверить паспорт.');
  if(local&&remote&&local.kind!==remote.kind&&local.kind!=='other'&&remote.kind!=='other')throw Error(source+' · Не совпадает тип документа. Загрузите страницу отдельно.');
  const row=remote||local;
  const out={};
  for(const key of Object.keys(names)){
   const a=local?.out[key],b=remote?.out[key],c=second?.out[key];
   const different=(x,y)=>x&&y&&comparable(key,x)!==comparable(key,y);
   if(different(a,b)&&voteKeys.has(key)&&cloud.vote?.[key]&&!second){
    const third=cloud.vote[key];
    const agreeA=!different(a,third),agreeB=!different(b,third);
    if(agreeA!==agreeB&&(cloud.status!=='checked'||(key==='documentNumber'&&agreeB))){
     out[key]=agreeB?b:a;
     (page.confirmed??=[]).push(names[key]);
     continue;
    }
   }
   if(different(a,b)||different(a,c)||different(b,c))throw Error(source+' · Разные значения поля «'+names[key]+'». Переснимите страницу крупнее.');
   if(b)out[key]=b;
   else if(a&&c)out[key]=a;
   else if(a&&remote&&cloud.status!=='checked'&&!['documentNumber','vin','plate','price','currency','surname','name','patronymic'].includes(key))out[key]=a;
   else if(a)notes.push('Не подтверждено поле «'+names[key]+'». Загрузите более чёткую страницу.');
  }
  if(!Object.keys(out).length)throw Error(source+' · Не удалось подтвердить данные. Попробуйте более чёткий снимок.');
  const agreed=Object.keys(out).filter(k=>[local?.out[k],remote?.out[k],second?.out[k],cloud.vote?.[k]].filter(v=>v&&comparable(k,v)===comparable(k,out[k])).length>=2);
  if(page.repaired)agreed.splice(0,agreed.length,...agreed.filter(k=>k!=='vin'));
  merged.push({agreed,text:[text,cloud.text].join('\n'),source,verified:{kind:row.kind,out}});
 }
 return {merged,notes};
}

import {fields} from './form.js';
import {pageHints,finalIssues} from './journey.js';
import {declaration,extract,labels,kindNames,comparable} from './kit.js';
const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const action=(text,onclick)=>Object.assign(node('button',text),{type:'button',onclick});
const byId=id=>document.getElementById(id);
const owner=fields.filter(f=>f.group==='Декларант').map(f=>f.key);
const personal=new Set([...owner,'_issuer','_inn']);
const names={...labels,_motor:'Тип двигателя'};
export function valuesList(data,keys,retake){
  const list=node('dl');list.className='auto-list';
  for(const key of keys){
    if(!data[key])continue;
    const value=key==='_motor'?({ice:'Бензин или дизель без гибрида',other:'Другой двигатель'}[data[key]]||data[key]):data[key];
    const row=node('div');
    row.dataset.valueKey=key;
    row.append(node('dt',names[key]||key),node('dd',String(value).replace(/^(\d{4})-(\d\d)-(\d\d)$/,'$3.$2.$1')));
    explain(row.lastElementChild,data,key,retake);
    list.append(row);
  }
  return list;
}
export function questionSource(key){
  if(owner.includes(key))return key==='address'?'Страница с регистрацией':'Разворот паспорта';
  if(['price','currency'].includes(key))return 'Договор или инвойс с итоговой суммой';
  if(key==='signedDate')return 'Дата заполнения';
  return 'Техпаспорт или техническое заключение';
}
export const sampleDeclaration=text=>/учебный\s+образец/iu.test(text)&&/не\s+для\s+подачи/iu.test(text);
export function ancillary(text){
  return /приложение\s+к\s+пассажирской/iu.test(text)&&/денежных/iu.test(text)&&/сведения о декларанте/iu.test(text)&&!/номер кузова/iu.test(text)
    || /происхождени/iu.test(text)&&/денежных/iu.test(text)&&/декларант/iu.test(text)&&!/номер кузова/iu.test(text);
}
function contractParty(text){
  if(!/плат[её]жные\s+реквизиты/iu.test(text)||!/продавец/iu.test(text)||!/договор/iu.test(text))return;
  const lines=text.split(/\r?\n/).map(s=>s.trim());
  const i=lines.findIndex(s=>/^паспорт\s+\d{2}\s?\d{2}\s+\d{6}\b/iu.test(s));
  if(i<2||!/продавец/iu.test(lines[i-2]))return;
  const id=lines[i].match(/^паспорт\s+(\d{2})\s?(\d{2})\s+(\d{6})\b/iu);
  const name=lines[i-1].match(/^([А-ЯЁ][а-яё-]+) +([А-ЯЁ][а-яё-]+) +([А-ЯЁ][а-яё-]+)(?=\s|$)/u);
  const out={documentNumber:id[1]+id[2]+' '+id[3]};
  if(name)[,out.surname,out.name,out.patronymic]=name;
  const date=lines[i+1]?.match(/^выдан\s+["«]?(\d{1,2})["»]?\s+([а-яё]+)\s+(\d{4})\b/iu);
  if(date){
    const m='января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ').indexOf(date[2].toLowerCase())+1;
    const value=date[3]+'-'+String(m).padStart(2,'0')+'-'+date[1].padStart(2,'0');
    if(m&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value)out.documentDate=value;
  }
  return {kind:'invoice',out};
}
function readPage(text){
  if(sampleDeclaration(text))throw Error('Это учебный образец. Загрузите свои документы.');
  if(ancillary(text))throw Error('Приложение о наличных деньгах не требуется для заполнения данных автомобиля.');
  const party=contractParty(text);
  if(party)return party;
  const {out,title,role,vins}=declaration(text)||extract(text);
  if(/российская федерация/iu.test(text)&&/паспорт выдан/iu.test(text)&&!out.vin&&!/договор|инвойс/iu.test(text)){
    out.documentCountry||='Россия';out.documentType||='Паспорт';
    const serials=new Set(Array.from(text.matchAll(/^[ \t]*(\d{2}[ \t]+\d{2}[ \t]+\d{6})[ \t]*$/gm),m=>m[1].replace(/\s/g,'')));
    if(serials.size===1&&!out.documentNumber){const n=[...serials][0];out.documentNumber=n.slice(0,4)+' '+n.slice(4)}
  }
  if(vins)throw Error('На странице несколько VIN. Загрузите документы одного автомобиля.');
  const kind=title==='Пассажирская таможенная декларация'?'ptd':title==='Банковская справка'?'bank':title==='Техническое заключение'?'expert':
    title==='Выписка ИНН'?'inn':title==='Договор или инвойс'?'invoice':
    owner.some(key=>out[key])||out._issuer?'passport':out.vin||out.make||out.model||out.engine?'vehicle':'other';
  if(kind==='bank'){
    if(!role)throw Error('Не удалось определить назначение платежа. Сумма не перенесена. Приложите подтверждение с указанием ЕЛС или утилизационного сбора.');
    if(role==='util')return {kind,out:{_utilPaid:out._paid,_utilOrder:out._order}};
  }
  if(kind==='passport'&&Object.keys(out).every(k=>['documentType','documentCountry'].includes(k)))
    throw Error('Не удалось прочитать паспорт. Снимите разворот с фото целиком, без бликов.');
  if(/тип двигателя\s*[:–-]?\s*(?:бензин[а-яё]*|дизел[а-яё]*)\s+без гибрида/iu.test(text))out._motor='ice';
  if(/тип двигателя\s*[:–-]?\s*(?:гибрид|электрич)/iu.test(text))out._motor='other';
  return {kind,out};
}
export function collectPages(pages,initial,today){
  const patch={},sources=new Map(),conflicts=new Set(),problems=[];
  const rows=[];
  for(const {text,source,verified,parsed} of pages){
    if(sampleDeclaration(text)||ancillary(text))continue;
    try{
      const {kind,out}=parsed||verified||readPage(text);
      const values=Object.entries(out).filter(([k,v])=>v&&Object.hasOwn(names,k));
      if(!values.length)throw Error('Текст не распознан. Приложите более чёткий снимок страницы.');
      rows.push({kind,source,values});
      for(const [key,value] of values){
        // Existing declarations and buyer details participate in comparisons.
        // Assignment below still requires an identity document.
        if(!sources.has(key))sources.set(key,[]);
        sources.get(key).push({kind,value,source});
      }
    }catch(e){problems.push(source+' · '+e.message)}
  }
  if(problems.some(p=>p.includes('несколько VIN')))return {patch:{},rows:[],problems,blocked:true,issues:["vin"]};
  for(const [key,items] of sources){
    const values=items.map(x=>x.value);
    if(initial[key])values.push(initial[key]);
    if(new Set(values.map(v=>comparable(key,v))).size>1)conflicts.add(key);
  }
  const person=['surname','name','patronymic'].map(k=>initial[k]||sources.get(k)?.find(x=>['passport','inn','ptd'].includes(x.kind))?.value);
  const buyers=[];
  const old=provenance(initial,'price');
  if(old.buyer)buyers.push({candidate:old.buyer,source:old.name});
  for(const {text,source} of pages){
    for(const named of text.matchAll(/^(?:buyer(?:'s)?(?:\s+(?:full\s+)?name)?|მყიდველი|покупатель(?:\s*\(фио\))?)[ \t]*[:–-][ \t]*([^\r\n,;]{3,110})/gimu)){
      buyers.push({candidate:named[1].trim(),source});
    }
  }
  if(new Set(buyers.map(b=>comparable('buyer',b.candidate))).size>1){
    const base=buyers.map(b=>comparable('buyer',b.candidate).split(' ')).sort((a,b)=>a.length-b.length);
    if(!base.every(words=>words.join(' ')===base[0].join(' ')||
      base[0].length===2&&words.length===3&&base[0].every(word=>words.includes(word))&&person[2]&&words.includes(comparable('buyer',person[2])))){
      problems.push('В документах указаны разные покупатели. Сверьте ФИО в договоре и паспорте.');
      return {patch:{},rows:[],problems,blocked:true,issues:['buyer']};
    }
  }
  if(person[0]&&person[1])for(const {candidate,source} of buyers){
    if(comparable('buyer',candidate)!==comparable('buyer',person.filter(Boolean).join(' '))&&
      comparable('buyer',candidate)!==comparable('buyer',person.slice(0,2).join(' '))){
      problems.push(source+' · Написание имени покупателя отличается от паспорта. Приложите документ с совпадающими данными.');
      return {patch:{},rows:[],problems,blocked:true,issues:['buyer']};
    }
  }
  if(conflicts.size){
    for(const key of conflicts){
      const parts=sources.get(key).map(x=>x.source+' — '+x.value);
      if(initial[key])parts.unshift('Черновик — '+initial[key]);
      problems.push(names[key]+'. '+parts.join(' · '));
    }
    return {patch:{},rows:[],problems,blocked:true,issues:[...conflicts]};
  }
  for(const [key,items] of sources){
    if(initial[key])continue;
    // Owner details must come from the person's documents, never a contract alone.
    const item=items.find(x=>!personal.has(key)||x.kind==='passport'||x.kind==='inn'&&key==='_inn');
    if(!item)continue;
    patch[key]=item.value;patch['_guide_'+key]=item.kind;
  }
  if(Object.keys(patch).length&&!initial.signedDate)patch.signedDate=today;
  const invalid=finalIssues({...initial,...patch});
  for(const [key,message] of invalid){
    if(!patch[key])continue;
    delete patch[key];delete patch['_guide_'+key];problems.push(message);
  }
  return {patch,rows,problems,blocked:false,buyer:buyers[0]?.candidate};
}
export function setupAutomatic(get,commit,today,showUpload,showReview,setTask){
  installChecks();
  byId('cloud-box').hidden=true;byId('cloud-enable').checked=false;
  const host=byId('kit-import'),picker=host.querySelector('input[type=file]'),choose=byId('choose-kit');
  const status=node('p'),result=node('div');
  host.replaceChildren(node('summary','Результат распознавания'),picker,status,result);
  picker.multiple=true;picker.accept='image/jpeg,image/png,image/webp,application/pdf,'+acceptsOffice;picker.hidden=true;host.hidden=true;status.setAttribute('role','status');
  byId('upload-guide').after(host);
  choose.hidden=false;choose.disabled=false;
  const camera=node('input');camera.type='file';camera.hidden=true;camera.accept='image/*';camera.setAttribute('capture','environment');
  host.append(camera);
  const shoot=action('Камера с автосъёмкой',async()=>{
    const {smartCamera}=await import('./smart-camera.js');
    const shot=await smartCamera('Документ',byId('cloud-enable').checked);
    if(shot==='choose')picker.click();
    else if(shot)await load([shot]);
  });
  choose.after(shoot);shoot.className='auto-shoot';
  const urls=[];
  function clear(){
    result.replaceChildren();
    for(const url of urls)URL.revokeObjectURL(url);
    urls.length=0;
  }
  const retake=key=>oneField(key,get,patch=>{
    commit(patch);
    clear();status.textContent='Строка добавлена. Сверьте данные с документом.';
    showPack(result,get(),[],pick,showReview,retake);
    result.append(valuesList(get(),[key],retake));
  });
  const pick=()=>{showUpload();picker.click()};
  const replacement=picker.cloneNode();replacement.multiple=true;host.append(replacement);
  const replacePassport=()=>replacement.click();
  replacement.onchange=()=>{const files=[...replacement.files];replacement.value='';if(files.length)load(files,true)};
  choose.onclick=()=>picker.click();
  function discard(){
    clear();host.hidden=true;setTask('');showUpload();
  }
  function preview(file){
    const type=['image/png','image/webp','image/jpeg','application/pdf'].includes(file.type)?file.type:'application/octet-stream';
    const url=URL.createObjectURL(file.slice(0,file.size,type));urls.push(url);
    const link=node('a',file.name+' ↗');link.href=url;link.target='_blank';link.rel='noopener noreferrer';
    if(['image/png','image/webp','image/jpeg'].includes(file.type)){
      const img=node('img');img.src=url;img.alt='Снимок документа';link.prepend(img);
    }
    return link;
  }
  async function load(files,replacing=false,session){
    if(!files.length||picker.disabled)return false;
    showUpload();clear();host.hidden=false;host.open=true;setTask('');
    host.scrollIntoView({block:'start'});picker.disabled=choose.disabled=shoot.disabled=true;
    const pages=[],errors=[],originals=node('div');originals.className='auto-originals';
    const initial={...get()};
  const toggle=byId('cloud-enable'),stop=byId('cloud-stop');
  status.after(stop);
  const useCloud=false;
  const controller=session?.controller||new AbortController();
  toggle.disabled=true;
  stop.hidden=!useCloud;
  stop.onclick=()=>controller.abort();
  const take=(images)=>(canvas,n)=>{
    controller.signal.throwIfAborted();
    if(images[n-1])return;
    if(++count>12)throw Error('Загрузите не более 12 сканированных страниц за раз.');
    images[n-1]=encodePage(canvas);
  };
  let count=0;

    try{
      const {checkPhoto}=await import('./photo-quality.js');
      const {readDocument}=await import('./scan/read.js');
      if(replacing&&files.some(f=>/\.zip$/i.test(f.name)))throw Error('Для замены паспорта выберите фото или PDF.');
      status.textContent='Проверяем комплект…';
      files=await expandFiles(files,controller.signal);
      const embedded=new Set();
      let index=0;
      for(const original of files){
        const position='Файл '+(++index)+' из '+files.length+' · ';
        controller.signal.throwIfAborted();
        try{
          status.textContent=position+'Проверяем снимок…';
          if(officeType(original)){
            if(replacing)throw Error('Для замены паспорта выберите фото или PDF.');
            status.textContent=position+'Читаем документ на устройстве…';
            const office=await readOffice(original,controller.signal);
            pages.push(...office);
            for(const photo of office.photos){
              if(embedded.size>=12)throw Object.assign(Error('В Word больше 12 фотографий. Разделите комплект.'),{conflict:true});
              embedded.add(photo);files.push(photo);
            }
            originals.append(node('span',original.name+' · прочитан на устройстве'));
            continue;
          }
          const file=await checkPhoto(original,controller.signal);
          if(!file)continue;
          const parts=[],images=[],metrics={},forms=[];
          let text='';
          try{
            text=await readDocument(file,{metrics,forms,pages:parts,signal:controller.signal,capture:useCloud&&!embedded.has(original)?take(images):undefined,progress:m=>status.textContent=position+m});
          }catch(e){
            if(!useCloud||!images.length||file.type==='application/pdf'||/\.pdf$/i.test(file.name)||controller.signal.aborted)throw e;
          }
          if(sampleDeclaration(text)){
            errors.push(file.name+' · Учебный образец не перенесён. Добавьте заполненные документы.');
            continue;
          }
          originals.append(preview(file));
          (parts.length?parts:[text]).forEach((text,i)=>pages.push({text,verified:forms[i],score:metrics.score,image:images[i],source:file.name+(parts.length>1?' · стр. '+(i+1):'')}));
        }catch(e){if(e.conflict||controller.signal.aborted)throw e;errors.push(original.name+' · '+e.message)}
      }
      const compareWith={...initial};
      const previous=Object.keys(names).filter(k=>initial['_guide_'+k]==='passport');
      if(replacing)for(const k of previous)delete compareWith[k];
      if(controller.signal.aborted)throw controller.signal.reason;
      if(errors.length&&(replacing||!pages.length||count>12))throw Error(errors.join(' '));
      const scanned=useCloud?await cloudScan(pages,controller.signal,m=>status.textContent=m):0;
      controller.signal.throwIfAborted();
      corroborate(pages,compareWith);
      const merged=[],notes=[];
      for(const page of pages){
        if(ancillary(page.text))continue;
        try{
          if(useCloud)await verifyDifferences(page,controller.signal,m=>status.textContent=m);
          delete page.image;
          controller.signal.throwIfAborted();
          const checked=reconcile([page]);
          for(const row of checked.merged){
            row.score=page.score;row.repaired=page.repaired;
          }
          merged.push(...checked.merged);notes.push(...checked.notes);
        }catch(e){
          if(replacing||pages.length===1||!/Не удалось (проверить строки|прочитать страницу|подтвердить данные)/.test(e.message))throw e;
          errors.push(e.message);
        }
      }
      if(scanned)result.append(node('p','Облачная сверка завершена. Страниц обработано — '+scanned+'.'+(pages.some(p=>p.cloud?.status==='checked')?' Контрольные цифры паспорта совпали.':'')+(pages.some(p=>p.cloud?.second||p.cloud?.vote)?' Дополнительно использован Mistral.':'')));
      if(pages.some(p=>['docx','xls','xlsx'].includes(p.verified?.kind)))result.append(node('p','Файлы Word и Excel прочитаны на устройстве.'));
      else if(useCloud&&!scanned&&pages.length)result.append(node('p','Текст PDF прочитан на устройстве. Страницы в облако не передавались.'));
      const confirmed=[...new Set(pages.flatMap(p=>p.confirmed||[]))];
      errors.push(...notes);
      rankPages(merged,readPage);
      const {patch,rows,problems,blocked,buyer,issues}=collectPages(merged,compareWith,today());

      if(!blocked)recordSources(merged,compareWith,patch,buyer);
      if(pages.some(p=>p.repaired))result.append(node('p','Неоднозначные символы VIN исправлены по совпадающему номеру.'));
      if(pages.some(p=>p.suspect))errors.push('Не удалось подтвердить символы VIN. Переснимите строку с номером.');
      if(replacing){
        const missing=previous.filter(k=>!patch[k]);
        if(blocked||!rows.length||rows.some(row=>row.kind!=='passport')||!patch.documentNumber||
          !patch.surname||!patch.name||missing.length||errors.length||problems.length){
          status.textContent='Паспорт не заменён. Загрузите все страницы заново, включая разворот с фото.'+(missing.length?' Не найдены поля «'+missing.map(k=>names[k]).join('», «')+'».':'');
          result.append(action('Повторить загрузку паспорта',replacePassport));return false;
        }
        if(['documentNumber','surname','name','patronymic'].some(k=>initial[k]&&comparable(k,initial[k])!==comparable(k,patch[k]))&&
          Object.keys(initial).some(k=>k.startsWith('_guide_')&&initial[k]==='invoice')){
          status.textContent='Паспортные данные отличаются. Для повторной сверки начните отдельный черновик с паспортом и договором.';return false;
        }
      }
      const changed=Object.keys({...initial,...get()}).some(k=>initial[k]!==get()[k]);
      const failed=blocked||changed;
      if(!failed&&rows.length>1){
        const winners=[...new Set(Object.keys(names).map(k=>provenance(patch,k)).filter(m=>m.selected).map(m=>m.name))];
        if(winners.length)result.append(node('p','Для совпадающих полей выбраны более читаемые снимки — '+winners.join(', ')));
      }
      if(!failed&&Object.keys(patch).length)commit(patch);
      const data=get();
      status.textContent=changed?'Черновик изменился. Загрузите страницы ещё раз.':blocked?'Данные расходятся. Эта загрузка не изменила черновик.':
        Object.keys(patch).length?'Черновик заполнен автоматически. Сверьте сведения с оригиналом.':rows.length?'Новых данных нет. Сверьте сведения с оригиналом.':'Ничего не добавлено. Загрузите другой снимок.';
      if(!failed&&rows.length&&(errors.length||problems.length))status.textContent='Часть данных требует проверки. Посмотрите замечания под списком разделов.';
      for(const problem of [...errors,...problems]){
        const warning=node('p',(blocked?'Противоречие · ':'')+problem);warning.className=blocked?'auto-warning proof-alert':'auto-warning';result.append(warning);
      }
      if(!failed&&rows.length){
        const body=node('div'),details=node('div');body.className='auto-result';
        const shown=new Set();
        for(const row of [...rows].sort((a,b)=>['invoice','vehicle','passport'].indexOf(b.kind)-['invoice','vehicle','passport'].indexOf(a.kind))){
          if(row.kind==='invoice'&&row.values.length&&row.values.every(([k])=>personal.has(k))){
            details.append(node('h3','Реквизиты покупателя'),node('small',row.source),
              node('p','Эти сведения используются для сверки. Внесите данные владельца со страницы паспорта.'));
            continue;
          }
          if(row.kind==='ptd'){
            const display=Object.fromEntries(row.values);
            for(const [k,v] of row.values)display['_source_'+k]=JSON.stringify({name:row.source,kind:'ptd',value:v});
            details.append(node('h3',kindNames.ptd),node('small',row.source),valuesList(display,row.values.map(([k])=>k)));
            if(row.values.some(([k])=>personal.has(k)))details.append(node('p','Данные декларанта показаны для сверки. Для заполнения личных данных загрузите паспорт.'));
            continue;
          }
          const keys=row.values.map(([k])=>k).filter(k=>data[k]&&!shown.has(k)&&
            (!provenance(data,k).name||provenance(data,k).name===row.source.slice(0,160)||!rows.some(r=>r.source.slice(0,160)===provenance(data,k).name))&&
            (!personal.has(k)||row.kind==='passport'||row.kind==='inn'));
          keys.forEach(k=>shown.add(k));
          if(!keys.length)continue;
          details.append(node('h3',kindNames[row.kind]||'Документ'),node('small',row.source),valuesList(data,keys,retake));
        }
        body.append(originals,details);result.append(body);
        if(confirmed.length)result.prepend(node('p','Дополнительная сверка подтвердила данные — '+confirmed.join(', ')+'. Сравните с оригиналом.'));
        showPack(result,data,rows,pick,showReview,retake);
      }
      if(failed){
        if(blocked&&!changed)showPack(result,data,[],pick,showReview,retake,issues);
        setTask('Проверить загрузку');result.append(action('Отклонить эту загрузку',discard));
      }else if(!rows.length){
        showPack(result,data,[],pick,showReview,retake);
        result.append(action('Повторить загрузку',pick));
      }
      if(!failed&&Object.keys(patch).length){
        const undo=action('Отменить последнее автозаполнение',()=>{
          if(Object.keys(patch).some(k=>get()[k]!==patch[k])){status.textContent='Черновик изменился. Отмена недоступна.';return}
          commit(Object.fromEntries(Object.keys(patch).map(k=>[k,initial[k]||''])));
          discard();
        });
        result.append(undo);
      }
      host.scrollIntoView({block:'start'});
      if(session){
        session.names=[...new Set(rows.map(r=>kindNames[r.kind]).filter(Boolean))];
        session.changed=!failed&&Object.keys(patch).length>0;
        session.warning=errors[0]||problems[0];
      }
      return !failed;
    }catch(e){
      clear();if(e.conflict||/Разные значения|не совпадает тип|противореч/i.test(e.message)){
        showPack(result,get(),[],pick,showReview,retake,[/VIN/i.test(e.message)?'vin':'other']);
        const alert=node('p','Противоречие · '+e.message);alert.className='auto-warning proof-alert';result.append(alert);
      }
      status.textContent=controller.signal.aborted?'Сверка остановлена. Черновик не изменён.':e.message+' Черновик не изменён.';
      if(!result.querySelector('#pack-report'))result.append(action('Загрузить ещё раз',pick));return false
    }
    finally{toggle.disabled=false;stop.hidden=true;stop.onclick=null;pages.length=0;picker.disabled=choose.disabled=shoot.disabled=false;picker.value=camera.value=''}
  }
  picker.onchange=()=>load([...picker.files]);
  camera.onchange=()=>load([...camera.files]);
  return {pick,load,replacePassport,retake};
}




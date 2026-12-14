import {fields} from './form.js';
import {pageHints,finalIssues} from './journey.js';
import {declaration,extract,labels,kindNames,comparable} from './kit.js';
const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const action=(text,onclick)=>Object.assign(node('button',text),{type:'button',onclick});
const byId=id=>document.getElementById(id);
const owner=fields.filter(f=>f.group==='Декларант').map(f=>f.key);
const personal=new Set([...owner,'_issuer','_inn']);
const names={...labels,_motor:'Тип двигателя'};
export function valuesList(data,keys){
  const list=node('dl');list.className='auto-list';
  for(const key of keys){
    if(!data[key])continue;
    const value=key==='_motor'?({ice:'Бензин или дизель без гибрида',other:'Другой двигатель'}[data[key]]||data[key]):data[key];
    const row=node('div');
    row.dataset.valueKey=key;
    row.append(node('dt',names[key]||key),node('dd',String(value).replace(/^(\d{4})-(\d\d)-(\d\d)$/,'$3.$2.$1')));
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
function readPage(text){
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
    if(!role)throw Error('Не видно назначения платежа. Добавьте справку с назначением платежа.');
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
  for(const {text,source} of pages){
    try{
      const {kind,out}=readPage(text);
      const values=Object.entries(out).filter(([k,v])=>v&&Object.hasOwn(names,k));
      if(!values.length)throw Error('Текст не распознан. Приложите более чёткий снимок страницы.');
      rows.push({kind,source,values});
      for(const [key,value] of values){
        if(kind==='ptd'&&personal.has(key))continue;
        if(!sources.has(key))sources.set(key,[]);
        sources.get(key).push({kind,value,source});
      }
    }catch(e){problems.push(source+' · '+e.message)}
  }
  for(const [key,items] of sources){
    const values=items.map(x=>x.value);
    if(initial[key])values.push(initial[key]);
    if(new Set(values.map(v=>comparable(key,v))).size>1)conflicts.add(key);
  }
  const person=['surname','name','patronymic'].map(k=>initial[k]||sources.get(k)?.find(x=>x.kind==='passport')?.value);
  if(person[0]&&person[1])for(const {text,source} of pages){
    const named=text.match(/^(?:buyer(?:'s)?(?:\s+(?:full\s+)?name)?|მყიდველი|покупатель\s*\(фио\))[ \t]*[:–-][ \t]*([^\r\n,;]{3,110})/imu);
    if(!named)continue;
    const candidate=named[1].trim();
    if(comparable('buyer',candidate)!==comparable('buyer',person.filter(Boolean).join(' '))&&
      comparable('buyer',candidate)!==comparable('buyer',person.slice(0,2).join(' '))){
      problems.push(source+' · Написание имени покупателя отличается от паспорта. Приложите документ с совпадающими данными.');
      return {patch:{},rows:[],problems,blocked:true};
    }
  }
  if(conflicts.size){
    for(const key of conflicts){
      const parts=sources.get(key).map(x=>x.source+' — '+x.value);
      if(initial[key])parts.unshift('Черновик — '+initial[key]);
      problems.push(names[key]+'. '+parts.join(' · '));
    }
    return {patch:{},rows:[],problems,blocked:true};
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
  return {patch,rows,problems,blocked:false};
}
export function setupAutomatic(get,commit,today,showUpload,showReview,setTask){
  const host=byId('kit-import'),picker=host.querySelector('input[type=file]'),choose=byId('choose-kit');
  const status=node('p'),result=node('div');
  host.replaceChildren(node('summary','Результат распознавания'),picker,status,result);
  picker.hidden=true;host.hidden=true;status.setAttribute('role','status');
  byId('upload-guide').after(host);
  choose.hidden=false;choose.disabled=false;
  const camera=node('input');camera.type='file';camera.hidden=true;camera.accept='image/*';camera.setAttribute('capture','environment');
  host.append(camera);
  const shoot=action('Сфотографировать страницу',()=>camera.click());
  choose.after(shoot);shoot.className='auto-shoot';
  const urls=[];
  function clear(){
    result.replaceChildren();
    for(const url of urls)URL.revokeObjectURL(url);
    urls.length=0;
  }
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
  async function load(files,replacing=false){
    if(!files.length||picker.disabled)return false;
    showUpload();clear();host.hidden=false;host.open=true;setTask('');
    host.scrollIntoView({block:'start'});picker.disabled=choose.disabled=shoot.disabled=true;
    const pages=[],errors=[],originals=node('div');originals.className='auto-originals';
    const initial={...get()};
    try{
      const {checkPhoto}=await import('./photo-quality.js');
      const {readDocument}=await import('./scan/read.js');
      for(const original of files){
        try{
          status.textContent='Проверяем снимок…';
          const file=await checkPhoto(original);
          if(!file)continue;
          const parts=[];
          const text=await readDocument(file,{pages:parts,progress:m=>status.textContent=m});
          originals.append(preview(file));
          (parts.length?parts:[text]).forEach((text,i)=>pages.push({text,source:file.name+(parts.length>1?' · стр. '+(i+1):'')}));
        }catch(e){errors.push(original.name+' · '+e.message)}
      }
      const compareWith={...initial};
      const previous=Object.keys(names).filter(k=>initial['_guide_'+k]==='passport');
      if(replacing)for(const k of previous)delete compareWith[k];
      const {patch,rows,problems,blocked}=collectPages(pages,compareWith,today());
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
      if(!failed&&Object.keys(patch).length)commit(patch);
      const data=get();
      status.textContent=changed?'Черновик изменился. Загрузите страницы ещё раз.':blocked?'Данные расходятся. Эта загрузка не изменила черновик.':
        Object.keys(patch).length?'Черновик заполнен автоматически. Сверьте сведения с оригиналом.':rows.length?'Новых данных нет. Сверьте сведения с оригиналом.':'Ничего не добавлено. Загрузите другой снимок.';
      for(const problem of [...errors,...problems]){
        const warning=node('p',problem);warning.className='auto-warning';result.append(warning);
      }
      if(!failed&&rows.length){
        const body=node('div'),details=node('div');body.className='auto-result';
        for(const row of rows){
          if(row.kind==='ptd'){
            details.append(node('h3',kindNames.ptd),node('small',row.source),valuesList(Object.fromEntries(row.values),row.values.map(([k])=>k)));
            if(row.values.some(([k])=>personal.has(k)))details.append(node('p','Данные декларанта показаны для сверки. Для заполнения личных данных загрузите паспорт.'));
            continue;
          }
          const keys=row.values.map(([k])=>k).filter(k=>data[k]);
          if(!keys.length)continue;
          details.append(node('h3',kindNames[row.kind]||'Документ'),node('small',row.source),valuesList(data,keys));
        }
        body.append(originals,details);result.append(body);
        const hints=pageHints(data);
        for(const msg of Object.values(hints).flat())result.append(node('p',msg));
      }
      if(failed){
        setTask('Проверить загрузку');result.append(action('Отклонить эту загрузку',discard));
      }else if(rows.length){
        result.append(action('Сверить весь черновик',showReview));
      }
      result.append(action('Загрузить ещё одну страницу',pick));
      if(!failed&&Object.keys(patch).length){
        const undo=action('Отменить последнее автозаполнение',()=>{
          if(Object.keys(patch).some(k=>get()[k]!==patch[k])){status.textContent='Черновик изменился. Отмена недоступна.';return}
          commit(Object.fromEntries(Object.keys(patch).map(k=>[k,initial[k]||''])));
          discard();
        });
        result.append(undo);
      }
      host.scrollIntoView({block:'start'});
      return !failed;
    }catch(e){status.textContent=e.message;return false}
    finally{picker.disabled=choose.disabled=shoot.disabled=false;picker.value=camera.value=''}
  }
  picker.onchange=()=>load([...picker.files]);
  camera.onchange=()=>load([...camera.files]);
  return {pick,load,replacePassport};
}

import {parseDocument} from './scan/parse.js';
import {comparable} from './kit.js';

export const acceptsOffice='.docx,.xls,.xlsx,.zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel';
export const officeType=file=>file.name.match(/\.(docx|xlsx?)$/i)?.[1]?.toLowerCase();
const vinPattern=/^[A-HJ-NPR-Z0-9]{17}$/;
function unpack(kind,buf,signal){
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./office/reader.js',import.meta.url));
    const stop=()=>finish(signal.reason);
    const bad=code=>finish(Error(code==='limit'?'Превышен лимит распаковки. До 12 файлов, 12 МБ каждый и 32 МБ суммарно.':code==='format'?'В ZIP есть неподдерживаемые файлы. Оставьте только фото, PDF, DOCX, XLS и XLSX.':kind==='zip'?'Не удалось открыть ZIP. Проверьте архив и снимите пароль.':'Не удалось прочитать '+kind.toUpperCase()+'. Снимите пароль или сохраните документ в PDF.'));
    const timer=setTimeout(()=>finish(Error('Слишком сложный документ. Сохраните нужную страницу в PDF.')),20000);
    function finish(error,value){
      clearTimeout(timer);signal.removeEventListener('abort',stop);worker.terminate();
      if(error)reject(error);else resolve(value);
    }
    signal.addEventListener('abort',stop,{once:true});
    worker.onmessage=({data})=>data.error?bad(data.error):finish(null,data.result);
    worker.onerror=bad;
    worker.postMessage({kind,buf},[buf]);
  });
}

function asFile(name,data){
  const ext=name.split('.').pop().toLowerCase();
  const type={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',pdf:'application/pdf'}[ext]||'';
  return new File([data],name,{type});
}
export async function expandFiles(files,signal){
  const list=[];
  for(const file of files){
    if(/\.zip$/i.test(file.name)){
      if(file.size>12582912)throw Error('ZIP должен занимать до 12 МБ.');
      const items=await unpack('zip',await file.arrayBuffer(),signal);
      for(const [name,data] of Object.entries(items))list.push(asFile(name,data));
    }else list.push(file);
    if(list.length>12)throw Error('Выберите до 12 файлов с учётом содержимого ZIP.');
  }
  return list;
}
function paragraphs(parts,photos,name){
  const decode=key=>new TextDecoder('utf-8',{fatal:true}).decode(parts[key]);
  const xml=decode('word/document.xml');

  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Сохраните документ в формате PDF.');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.documentElement.localName!=='document'||doc.querySelector('parsererror'))throw Error('Неверная структура DOCX.');
  const ns=doc.documentElement.namespaceURI;
  const rel='word/_rels/document.xml.rels';
  if(parts[rel]){
    const raw=decode(rel);
    if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error('Неверные ссылки DOCX.');
    const links=new DOMParser().parseFromString(raw,'application/xml');
    const ids=new Set();
    for(const n of doc.getElementsByTagNameNS('*','blip')){
      let hidden=false;
      for(let el=n.parentElement;el;el=el.parentElement){
        if(['del','moveFrom'].includes(el.localName)||el.localName==='r'&&el.getElementsByTagNameNS(ns,'vanish').length)hidden=true;
      }
      if(hidden)continue;
      if(n.parentElement?.getElementsByTagNameNS('*','srcRect').length)throw Error('Для обрезанного фото загрузите видимую часть отдельно или сохраните Word в PDF.');
      for(const a of n.attributes)if(a.localName==='embed')ids.add(a.value);
    }
    const seen=new Set();
    for(const link of links.getElementsByTagNameNS('*','Relationship')){
      if(!ids.has(link.getAttribute('Id'))||link.getAttribute('TargetMode')==='External')continue;
      const path=(link.getAttribute('Target')||'').replace(/^\/word\//,'');
      if(!/^media\/[^/]+\.(jpe?g|png|webp)$/i.test(path)||seen.has(path)||!parts['word/'+path])continue;
      seen.add(path);
      photos.push(asFile(name+' · '+path.slice(6),parts['word/'+path]));
    }
  }
  const lines=[];
  for(const p of doc.getElementsByTagNameNS(ns,'p')){
    let text='';
    for(const n of p.getElementsByTagNameNS(ns,'*')){
      if(['br','tab','cr'].includes(n.localName))text+=' ';
      if(n.localName!=='t')continue;
      let hidden=false;
      for(let a=n.parentElement;a&&a!==p;a=a.parentElement){
        if(a.localName==='del'||a.localName==='p'||a.localName==='moveFrom'||a.localName==='r'&&a.getElementsByTagNameNS(ns,'vanish').length){hidden=true;break}
      }
      if(!hidden)text+=n.textContent;
    }
    text=text.trim().replace(/\s+/g,' ');
    if(text)lines.push(text);
  }
  return lines;
}
function conflict(key){
  throw Object.assign(Error(key==='vin'?'В файле разные VIN. Загрузите документы одного автомобиля.':'В файле несколько разных значений одного поля. Разделите документы.'),{conflict:true});
}
function put(out,k,v){
  if(!v)return;
  if(out[k]&&comparable(k,v)!==comparable(k,out[k]))conflict(k);
  out[k]=v;
}
const allowed=new Set(['make','model','vin','engine','manufacture','body','chassis','plate','registration']);
function vehicle(out,text){
  for(const c of parseDocument(text,'vehicle').candidates){
    if(allowed.has(c.key)&&c.value.length<=85)put(out,c.key,c.value);
  }
}
function identifiers(out,line){
  for(const match of line.matchAll(/(?:^|[^A-Z0-9])([A-HJ-NPR-Z0-9]{17})(?![A-Z0-9])/gi)){
    const value=match[1].toUpperCase();
    if(/\d/.test(value)&&/[A-Z]/.test(value))put(out,'vin',value);
  }
  for(const m of line.matchAll(/(?:^|\s)ИНН\s*[:№]?\s*(\d{12})(?!\d)/giu))put(out,'_inn',m[1]);
}
function fromWord(lines){
  const out={},text=lines.join('\n');
  for(const line of lines){
    identifiers(out,line);
    if(!/\b[A-HJ-NPR-Z0-9]{17}\b/i.test(line))continue;
    const desc=line.match(/(?:^|[\s,])марк[аи]\s+([A-Z][A-Z0-9-]{1,14})\s+([A-Za-z0-9][A-Za-z0-9./ -]{0,62}?)\s*,/iu)||line.match(/(?:^|[\s«"])([A-Z][A-Z0-9-]{1,14})\s+([A-Za-z0-9][A-Za-z0-9./-]*(?:\s+[A-Za-z0-9./-]+){0,4}?)(?:\s+(?:19|20)\d{2}\s+г[^№,]*?)?\s*[,;]?\s*(?:идентификационный\s+номер|идент\.?\s*номер|номер\s+кузова|№|\(?VIN\b)/iu);
    if(desc&&!/^(?:VIN|USD|EUR|RUB)$/i.test(desc[1])){
      put(out,'make',desc[1]);put(out,'model',desc[2]);
    }
  }
  vehicle(out,text);
  if(/договор купли|invoice|инвойс/iu.test(text)){
    for(const c of parseDocument(text,'invoice').candidates)if(['price','currency'].includes(c.key))put(out,c.key,c.value);
    if(!out.price||!out.currency){delete out.price;delete out.currency}
  }
  return {out,text};
}
const columns=[
 ['vin',/^(?:vin\b|идентификационный номер.*vin|vehicle identification number)/iu],
 ['make',/^(?:марка|make|brand)(?: тс| автомобиля)?$/iu],
 ['model',/^(?:модель|model)(?: тс| автомобиля)?$/iu],
 ['engine',/^(?:рабочий )?объ[её]м двигателя|^engine capacity/iu],
 ['manufacture',/^дата (?:изготовления|выпуска|производства)|^date of manufacture/iu]
];
const captions={vin:'VIN',make:'Марка',model:'Модель',engine:'Объем двигателя',manufacture:'Дата изготовления'};
function fromSheet(sheet){
  const out={},lines=[];let columnsById=new Map(),rowIndex;
  for(const [row,cells] of sheet.rows){
    const labels=new Map();
    for(const [c,v] of cells){
      const key=columns.find(([,re])=>re.test(v.replace(/\s+/g,' ').trim()))?.[0];
      if(key)labels.set(c,key);
    }
    if([...labels.values()].includes('vin')&&labels.size>=2){columnsById=labels;continue}
    const line=cells.map(([,v])=>v).join(' ');
    if(/^.{0,8}ИНН(?:\/КПП)?/iu.test(line)){
      const inn=cells.find(([,v])=>/^\d{12}$/.test(v));
      if(inn)put(out,'_inn',inn[1]);
    }
    if(cells.length===2&&labels.size===1&&labels.has(cells[0][0])){
      const k=labels.get(cells[0][0]);
      vehicle(out,captions[k]+': '+cells[1][1]);
    }
    const number=cells.find(([c,v])=>columnsById.get(c)==='vin'&&vinPattern.test(v.toUpperCase()));
    if(!number)continue;
    rowIndex??=row;
    put(out,'vin',number[1].toUpperCase());
    for(const [c,v] of cells){
      const key=columnsById.get(c);if(!key||key==='vin')continue;
      vehicle(out,captions[key]+': '+v);
    }
    lines.push(line);
  }
  return {out,text:lines.join('\n'),rowIndex};
}
export async function readOffice(file,signal){
  const kind=officeType(file);
  if(!kind||!file.size||file.size>12*1024*1024)throw Error('Выберите непустой DOCX, XLS или XLSX до 12 МБ.');
  const doc=await unpack(kind,await file.arrayBuffer(),signal);
  signal.throwIfAborted();
  const photos=[];
  const inputs=kind==='docx'?[fromWord(paragraphs(doc,photos,file.name))]:doc.map(s=>({...fromSheet(s),sheet:s.index}));
  const pages=[];
  for(const {out,text,sheet,rowIndex} of inputs){
    if(/учебный\s+образец/iu.test(text)&&/не\s+для\s+подачи/iu.test(text))throw Error('Учебный образец не перенесён.');
    if(!Object.keys(out).length)continue;
    const source=file.name+(sheet?' · лист '+sheet+(rowIndex?' · строка '+rowIndex:''):'');
    pages.push({text,source,verified:{kind,out}});
  }
  if(!pages.length&&!photos.length)throw Error('Нет читаемых данных автомобиля. Для сканов внутри документа загрузите фото или PDF.');
  pages.photos=photos;
  return pages;
}


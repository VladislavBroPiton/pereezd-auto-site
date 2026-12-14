import {fields,makePdf} from './form.js';
import {finalIssues} from './journey.js';
import {pdfValues} from './return-review.js';
import {rememberOriginal,readOriginal,forgetOriginals} from './originals.js';
export {forgetOriginals};

const enc=new TextEncoder(),node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
function crc32(bytes){let n=0xffffffff;for(const b of bytes)n=table[(n^b)&255]^(n>>>8);return (n^0xffffffff)>>>0}
function header(size,signature){
  const b=new Uint8Array(size),v=new DataView(b.buffer);v.setUint32(0,signature,true);
  return {b,word:(i,x)=>v.setUint16(i,x,true),dword:(i,x)=>v.setUint32(i,x,true)};
}
// Stored entries avoid recompressing photographs and PDFs; all file names are UTF-8.
export async function makeTripZip(entries){
  const parts=[],directory=[];let offset=0,dirSize=0;
  for(const entry of entries){
    const bytes=entry.data instanceof Blob?new Uint8Array(await entry.data.arrayBuffer()):entry.data;
    const name=enc.encode(entry.name),crc=crc32(bytes),local=header(30,0x04034b50),central=header(46,0x02014b50);
    local.word(4,20);local.word(6,0x800);local.word(12,33);local.dword(14,crc);local.dword(18,bytes.length);local.dword(22,bytes.length);local.word(26,name.length);
    central.word(4,20);central.word(6,20);central.word(8,0x800);central.word(14,33);central.dword(16,crc);central.dword(20,bytes.length);central.dword(24,bytes.length);central.word(28,name.length);central.dword(42,offset);
    parts.push(local.b,name,bytes);directory.push(central.b,name);offset+=30+name.length+bytes.length;dirSize+=46+name.length;
  }
  const end=header(22,0x06054b50);end.word(8,entries.length);end.word(10,entries.length);end.dword(12,dirSize);end.dword(16,offset);
  return new Blob([...parts,...directory,end.b],{type:'application/zip'});
}
const safeName=name=>name.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/^\.+/,'').slice(0,145)||'Документ';
export function usedSources(data){
  const items=new Map();
  for(const field of fields){
    const raw=data['_source_'+field.key];if(!raw||!data[field.key])continue;
    const source=JSON.parse(raw);if(!source.name)continue;
    const id=source.id||raw;
    if(!items.has(id))items.set(id,{...source,packed:false,fields:[]});
    const item=items.get(id);item.fields.push(field.label);item.packed||=data['_packed_'+raw]==='1';
  }
  return [...items.values()];
}
export function setupTrip(getData,getSecret,onDownload=()=>{}){
  const keep=node('label',''),toggle=document.createElement('input'),status=node('small','');
  toggle.type='checkbox';keep.className='owner-choice';keep.append(toggle,' Запомнить оригиналы для папки поездки на этом устройстве');keep.append(status);
  document.querySelector('.single-import').after(keep);
  window.addEventListener('ptd-original',e=>{
    rememberOriginal(getSecret(),e.detail.id,e.detail.file,toggle.checked).catch(()=>{status.textContent='Не удалось записать оригинал на устройство. Пока вкладка открыта, его можно включить в ZIP.'});
  });
  const open=node('button','Собрать папку поездки');open.id='trip-folder';open.type='button';
  const inputs=document.getElementById('inputs');
  const place=()=>{const panel=inputs.querySelector('.finish-panel');if(panel&&!panel.contains(open))panel.append(open)};
  new MutationObserver(place).observe(inputs,{childList:true});place();
  open.onclick=async()=>{
    const secret=getSecret(),snapshot=pdfValues(getData()),sources=usedSources(getData());
    const dlg=document.createElement('dialog'),title=node('h2','Папка поездки'),close=node('button','Закрыть'),download=node('button','Скачать ZIP'),msg=node('p','');
    dlg.id='trip-dialog';dlg.setAttribute('aria-label','Папка поездки');close.onclick=()=>dlg.close();
    dlg.append(close,title,node('p','В архив войдут текущая декларация в PDF, список документов и выбранные оригиналы.'));
    const list=node('div',''),rows=[];msg.setAttribute('role','status');download.disabled=true;
    dlg.append(list,msg,download);document.body.append(dlg);dlg.addEventListener('close',()=>dlg.remove(),{once:true});dlg.showModal();
    for(const source of sources){
      let blob;try{blob=await readOriginal(secret,source)}catch{/* The user can retrieve the original on its source device. */}
      if(!dlg.open)return;
      const label=node('label',''),box=document.createElement('input');box.type='checkbox';box.checked=Boolean(blob);box.disabled=!blob;label.className='owner-choice';
      label.append(box,' '+source.name+(!blob?' — оригинал недоступен здесь. Откройте на устройстве загрузки или приложите файл вручную.':''));
      list.append(label);rows.push({source,box,blob});
    }
    const extra=node('input','');extra.type='file';extra.multiple=true;extra.accept='image/jpeg,image/png,image/webp,application/pdf';
    const extraLabel=node('label','Приложить ещё оригиналы с устройства');extraLabel.append(extra);list.append(extraLabel);
    const missing=fields.find(f=>f.required&&!snapshot[f.key]);const problem=finalIssues(snapshot)[0];
    if(missing||problem){msg.textContent=missing?'Для PDF заполните поле «'+missing.label+'».':problem[1];return}
    download.disabled=false;download.onclick=async()=>{
      download.disabled=true;msg.textContent='Собираем папку…';
      try{
        if(JSON.stringify(pdfValues(getData()))!==JSON.stringify(snapshot))throw Error('Декларация изменилась. Откройте состав папки ещё раз.');
        const files=[...rows.filter(r=>r.box.checked&&r.blob).map(r=>({name:r.source.name,blob:r.blob})),...Array.from(extra.files,file=>({name:file.name,blob:file}))];
        if(files.length>40||files.reduce((n,f)=>n+f.blob.size,0)>150*1024*1024)throw Error('Выберите до 40 файлов общим размером до 150 МБ.');
        const checklist=['Документы для поездки','',...rows.map(r=>(r.source.packed?'[✓] ':'[ ] ')+r.source.name+' · '+(r.box.checked?'в архиве':'отдельно')+' · '+r.source.fields.join(', ')),...Array.from(extra.files,f=>'[ ] '+f.name+' · добавлен вручную')].join('\r\n');
        const entries=[{name:'Декларация.pdf',data:await makePdf(snapshot)},{name:'Список документов.txt',data:enc.encode(checklist)}];
        files.forEach((f,i)=>entries.push({name:'Оригиналы/'+String(i+1).padStart(2,'0')+' '+safeName(f.name),data:f.blob}));
        const url=URL.createObjectURL(await makeTripZip(entries)),link=node('a','');link.href=url;link.download='Папка поездки.zip';
        document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);onDownload(snapshot);
        msg.textContent='Архив готов. Приложено оригиналов: '+files.length+'.';
      }catch(e){msg.textContent=e.message}finally{download.disabled=false}
    };
  };
}

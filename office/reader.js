// Dedicated, short-lived worker. Only data is read, never macros or links.

function archive(bytes,kind){
  importScripts('./fflate.js');
  const files=Object.create(null),pending=new Set();
  let total=0,count=0;
  const zip=new fflate.Unzip(entry=>{
    if(++count>2048)throw Error();
    const name=entry.name.replace(/\\/g,'/');
    if(/(^\/|:|[\x00-\x1f]|(^|\/)\.\.(\/|$))/.test(name))throw Error();
    if(name.endsWith('/'))return;
    if(kind==='zip'){
      if(/(^|\/)(__MACOSX|\.|~\$)/.test(name))return;
      if(!/\.(png|jpe?g|webp|pdf|docx|xlsx?)$/i.test(name))throw Error('format');
      if(Object.keys(files).length>=12)throw Error('limit');
    }
    if(kind==='docx'&&!/^word\/(document\.xml|_rels\/document\.xml\.rels|media\/[^/]+\.(jpe?g|png|webp))$/i.test(name))return;
    if(kind==='xlsx'&&!/(\.xml|\.rels)$/i.test(name))return;
    if(name in files||name in Object.prototype)throw Error();
    const max=(kind==='docx'&&!name.startsWith('word/media/')?4:12)*1048576;
    if(entry.originalSize>max)throw Error('limit');
    files[name]=null;pending.add(name);
    let len=0;const chunks=[];
    entry.ondata=(err,chunk,last)=>{
      if(err)throw err;
      len+=chunk.length;total+=chunk.length;
      if(len>max||total>32*1048576)throw Error('limit');
      chunks.push(chunk.slice());
      if(last){
        const data=new Uint8Array(len);
        let offset=0;
        for(const c of chunks){data.set(c,offset);offset+=c.length}
        files[name]=data;pending.delete(name);
      }
    };
    entry.start();
  });
  zip.register(fflate.UnzipInflate);
  for(let i=0;i<bytes.length;i+=4096)zip.push(bytes.subarray(i,i+4096),i+4096>=bytes.length);
  if(pending.size||!Object.keys(files).length)throw Error();
  const view=new DataView(bytes.buffer);
  let end=bytes.length-22;
  while(end>=0&&end>=bytes.length-65557&&view.getUint32(end,true)!==0x06054b50)end--;
  if(end<0||end<bytes.length-65557||view.getUint16(end+10,true)!==count)throw Error();
  let pos=view.getUint32(end+16,true);
  const table=Uint32Array.from({length:256},(_,c)=>{
    for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);
    return c;
  });
  const checked=new Set();
  for(let i=0;i<count;i++){
    if(view.getUint32(pos,true)!==0x02014b50||view.getUint16(pos+8,true)&1)throw Error();
    const n=view.getUint16(pos+28,true);
    const key=new TextDecoder().decode(bytes.subarray(pos+46,pos+46+n)).replace(/\\/g,'/');
    const data=files[key];
    if(data){
      let crc=-1;
      for(const b of data)crc=table[(crc^b)&255]^(crc>>>8);
      if((~crc>>>0)!==view.getUint32(pos+16,true)||data.length!==view.getUint32(pos+24,true))throw Error();
      checked.add(key);
    }
    pos+=46+n+view.getUint16(pos+30,true)+view.getUint16(pos+32,true);
  }
  if(checked.size!==Object.keys(files).length||pos!==end)throw Error();
  if(kind==='xlsx'){
    if(!files['xl/workbook.xml'])throw Error();
    return excel(fflate.zipSync(files,{level:0}),true);
  }
  return files;
}
function excel(bytes,modern=false){
  if(!modern&&![208,207,17,224,161,177,26,225].every((v,i)=>bytes[i]===v))throw Error();
  importScripts('./xlsx.full.min.js');
  const book=XLSX.read(bytes,{type:'array',cellFormula:true,cellHTML:false,cellStyles:true,cellDates:true,bookVBA:false,sheetRows:5001});
  if(book.SheetNames.length>32)throw Error();
  const result=[];
  let cells=0,chars=0;
  book.SheetNames.forEach((name,index)=>{
    const sheet=book.Sheets[name];
    if(!sheet||book.Workbook?.Sheets?.[index]?.Hidden)return;
    if(sheet['!fullref']&&sheet['!fullref']!==sheet['!ref'])throw Error();
    const rows=new Map();
    for(const address of Object.keys(sheet)){
      if(!/^[A-Z]+\d+$/.test(address))continue;
      const {r,c}=XLSX.utils.decode_cell(address),cell=sheet[address];
      if(r>=5000||c>=512)throw Error();
      if(sheet['!rows']?.[r]?.hidden||sheet['!cols']?.[c]?.hidden||cell.f||cell.F||!['d','s','n'].includes(cell.t))continue;
      const value=cell.t==='d'?XLSX.utils.format_cell(cell,undefined,{dateNF:'dd.mm.yyyy'}):String(cell.v??'').trim();
      if(!value)continue;
      chars+=value.length;
      if(++cells>50000||chars>500000)throw Error();
      if(!rows.has(r))rows.set(r,[]);
      rows.get(r).push([c,value]);
    }
    const ordered=Array.from(rows,([r,cells])=>[r+1,cells.sort((a,b)=>a[0]-b[0])]).sort((a,b)=>a[0]-b[0]);
    if(ordered.length)result.push({index:index+1,rows:ordered});
  });
  return result;
}
self.onmessage=({data})=>{
  try{
    const bytes=new Uint8Array(data.buf);
    self.postMessage({result:data.kind==='xls'?excel(bytes):archive(bytes,data.kind)});
  }catch(e){self.postMessage({error:e.message||true})}
};

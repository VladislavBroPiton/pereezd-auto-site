/* Included by both the share target worker and its local picker. */
const shareInbox=(()=>{
  const lifetime=15*60*1000;
  const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
  const bytes=value=>Uint8Array.from(value.match(/../g),s=>parseInt(s,16));
  function database(){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('ptd-share-inbox',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('inbox',{keyPath:'id'});
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
  }
  async function access(mode,action){
    const db=await database();
    try{return await new Promise((resolve,reject)=>{
      const tx=db.transaction('inbox',mode),request=action(tx.objectStore('inbox'));
      tx.oncomplete=()=>resolve(request?.result);tx.onabort=tx.onerror=()=>reject(tx.error);
    })}finally{db.close()}
  }
  async function prune(){
    await access('readwrite',store=>{
      const req=store.openCursor();
      req.onsuccess=()=>{const cursor=req.result;if(cursor){if(cursor.value.expires<=Date.now())cursor.delete();cursor.continue()}};
    });
  }
  function validate(files){
    if(!files.length||files.length>12)throw Error('Выберите от 1 до 12 файлов.');
    if(files.some(f=>!f.size||f.size>12*1024*1024))throw Error('Каждый файл должен быть непустым и занимать до 12 МБ.');
    if(files.some(f=>!(/^(image\/(jpeg|png|webp)|application\/pdf)$/i.test(f.type)||/\.(docx|xlsx?|zip)$/i.test(f.name)||(!f.type&&/\.(jpe?g|png|webp|pdf)$/i.test(f.name)))))throw Error('Поддерживаются JPG, PNG, WebP, PDF, DOCX, XLS, XLSX или ZIP.');
  }
  function parts(ticket){
    if(!/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(ticket))throw Error('Передача недоступна. Выберите файлы ещё раз.');
    return ticket.split('.');
  }
  async function storeFiles(files){
    validate(files);await prune();
    const id=hex(crypto.getRandomValues(new Uint8Array(16))),raw=crypto.getRandomValues(new Uint8Array(32));
    const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);
    const body=new FormData();for(const f of files)body.append('files',f,f.name);
    const payload=new Response(body),iv=crypto.getRandomValues(new Uint8Array(12));
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,await payload.arrayBuffer());
    await access('readwrite',s=>s.put({id,expires:Date.now()+lifetime,type:payload.headers.get('Content-Type'),iv,ciphertext}));
    return id+'.'+hex(raw);
  }
  async function readFiles(ticket){
    const [id,raw]=parts(ticket);await prune();
    const record=await access('readonly',s=>s.get(id));if(!record)throw Error('Время передачи истекло. Поделитесь файлами ещё раз.');
    const key=await crypto.subtle.importKey('raw',bytes(raw),'AES-GCM',false,['decrypt']);
    const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv},key,record.ciphertext);
    const data=await new Response(clear,{headers:{'Content-Type':record.type}}).formData();
    return data.getAll('files');
  }
  async function discard(ticket){const [id]=parts(ticket);await access('readwrite',s=>s.delete(id))}
  return {storeFiles,readFiles,discard,prune,validate};
})();

// Only ciphertext and a non-exportable device key are stored in IndexedDB.
const enc=new TextEncoder(),dec=new TextDecoder();
const info=enc.encode('PTD local review v1');
let opened;
function db(){
  if(!opened)opened=new Promise((resolve,reject)=>{
    const req=indexedDB.open('ptd-local-review',1);
    req.onupgradeneeded=()=>{
      for(const name of ['device','reviews','files'])req.result.createObjectStore(name);
    };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  }).catch(e=>{opened=undefined;throw e});
  return opened;
}
function request(req){
  return new Promise((ok,fail)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error)});
}
function complete(tx){
  return new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=()=>fail(tx.error||Error('Сверка была изменена в другом окне.'));});
}
async function idFor(secret){
  const hash=await crypto.subtle.digest('SHA-256',enc.encode('review:'+secret));
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}
async function localKey(database,secret){
  const fresh=await crypto.subtle.importKey('raw',crypto.getRandomValues(new Uint8Array(32)),'HKDF',false,['deriveKey']);
  const tx=database.transaction('device','readwrite'),device=tx.objectStore('device'),req=device.get('key');
  let base;
  req.onsuccess=()=>{base=req.result||fresh;if(!req.result)device.put(base,'key')};
  await complete(tx);
  return crypto.subtle.deriveKey({name:'HKDF',salt:enc.encode(secret),info,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
function write(database,id,version,record,files){
  const tx=database.transaction(['reviews','files'],'readwrite'),reviews=tx.objectStore('reviews'),store=tx.objectStore('files');
  const req=reviews.get(id);let next;
  req.onsuccess=()=>{
    const old=req.result;
    if(version!==undefined&&(old?.version||0)!==version){tx.abort();return}
    next=(old?.version||0)+1;
    for(const key of old?.fileKeys||[])if(!files.has(key))store.delete(key);
    for(const [key,blob] of files)if(!old?.fileKeys?.includes(key))store.put(blob,key);
    reviews.put({version:next,fileKeys:[...files.keys()],record},id);
  };
  return complete(tx).then(()=>next);
}
export async function forgetCheckpoint(secret){
  if(!secret||!globalThis.indexedDB)return;
  const database=await db(),id=await idFor(secret);
  // A generation marker also invalidates a first save still encrypting its files in another tab.
  await write(database,id,undefined,null,new Map());
}
export async function openCheckpoint(secret){
  const database=await db(),id=await idFor(secret);
  const initial=await request(database.transaction('reviews').objectStore('reviews').get(id));
  let version=initial?.version||0,key;
  const cache=new WeakMap();
  async function cipher(){return key||=await localKey(database,secret)}
  async function seal(bytes,tag){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(tag)},await cipher(),bytes);
    return {iv,data};
  }
  async function unseal(blob,tag){
    return crypto.subtle.decrypt({name:'AES-GCM',iv:blob.iv,additionalData:enc.encode(tag)},await cipher(),blob.data);
  }
  return {
    exists:!!initial?.record,
    async load(){
      if(!initial?.record)return null;
      const state=JSON.parse(dec.decode(await unseal(initial.record,id)));
      for(const doc of state.docs){
        const {token,name,type,modified}=doc.file;
        const blob=await request(database.transaction('files').objectStore('files').get(token));
        if(!blob)throw Error('Файл сохранённой сверки недоступен.');
        doc.file=new File([await unseal(blob,token)],name,{type,lastModified:modified});
        cache.set(doc.file,{token,blob});
      }
      return state;
    },
    async save(state){
      const files=new Map(),docs=[];
      for(const doc of state.docs){
        const file=doc.file;let entry=cache.get(file);
        if(!entry){
          const token=id+'-'+crypto.randomUUID();
          entry={token,blob:await seal(await file.arrayBuffer(),token)};cache.set(file,entry);
        }
        files.set(entry.token,entry.blob);
        docs.push({...doc,file:{token:entry.token,name:file.name,type:file.type,modified:file.lastModified}});
      }
      const blob=await seal(enc.encode(JSON.stringify({...state,docs})),id);
      version=await write(database,id,version,blob,files);
    },
    async remove(){version=await write(database,id,version,null,new Map())}
  };
}


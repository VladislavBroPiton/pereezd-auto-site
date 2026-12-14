// The draft carries a random file identifier. Bytes stay in this browser.
const ids=new WeakMap(),session=new Map(),pending=new Map();
const enc=new TextEncoder();
let opened;
export function originalRef(file){
  if(!(file instanceof File))return {};
  if(!ids.has(file))ids.set(file,crypto.randomUUID());
  const id=ids.get(file);
  window.dispatchEvent(new CustomEvent('ptd-original',{detail:{id,file}}));
  return {id};
}
async function vault(){
  if(!opened)opened=new Promise((resolve,reject)=>{
    const r=indexedDB.open('ptd-trip-originals',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('files');
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  }).catch(e=>{opened=null;throw e});
  return opened;
}
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const prefix=secret=>hash('trip namespace '+secret);
async function fileKey(secret){
  const raw=await crypto.subtle.digest('SHA-256',enc.encode('trip file key '+secret));
  return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
}
async function operation(mode,fn){
  const tx=(await vault()).transaction('files',mode),r=fn(tx.objectStore('files'));
  return new Promise((ok,fail)=>{tx.oncomplete=()=>ok(r.result);tx.onabort=tx.onerror=()=>fail(tx.error)});
}
export function rememberOriginal(secret,id,file,persist){
  const ref=secret+':'+id;session.set(ref,file);
  if(!persist)return Promise.resolve();
  if(pending.has(ref))return pending.get(ref);
  const task=(async()=>{
    const key=(await prefix(secret))+':'+id,iv=crypto.getRandomValues(new Uint8Array(12));
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id)},await fileKey(secret),await file.arrayBuffer());
    await operation('readwrite',s=>s.put({ciphertext,iv},key));
  })().finally(()=>pending.delete(ref));pending.set(ref,task);return task;
}
export async function readOriginal(secret,source,durableOnly=false){
  if(!source.id)return null;
  const ref=secret+':'+source.id;
  if(!durableOnly&&session.has(ref))return session.get(ref);
  if(pending.has(ref))await pending.get(ref);
  const key=(await prefix(secret))+':'+source.id;
  const entry=await operation('readonly',s=>s.get(key));if(!entry)return null;
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:entry.iv,additionalData:enc.encode(source.id)},await fileKey(secret),entry.ciphertext);
  return new Blob([bytes]);
}
export async function reopenOriginal(secret,source){
  const blob=await readOriginal(secret,source);
  if(!blob)return null;
  const file=blob instanceof File?blob:new File([blob],source.name,{type:blob.type});
  ids.set(file,source.id);return file;
}
export async function forgetOriginals(secret){
  for(const key of session.keys())if(key.startsWith(secret+':'))session.delete(key);
  await Promise.allSettled([...pending].filter(([key])=>key.startsWith(secret+':')).map(([,task])=>task));
  if(!globalThis.indexedDB)return;
  const p=(await prefix(secret))+':';
  await operation('readwrite',s=>s.delete(IDBKeyRange.bound(p,p+'\uffff')));
}

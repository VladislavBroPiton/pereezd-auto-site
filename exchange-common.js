const enc=new TextEncoder(),dec=new TextDecoder();
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g),b=>parseInt(b,16));
const random=n=>hex(crypto.getRandomValues(new Uint8Array(n)));
const b64=bytes=>btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''));
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export const ttlText=expires=>new Date(expires*1000).toLocaleString();
export const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
export const pages={
  price:{ru:'Страница договора с итоговой ценой и валютой',en:'Contract page with the total price and currency',ka:'ხელშეკრულების გვერდი საბოლოო ფასითა და ვალუტით'},
  vehicle:{ru:'Сторона техпаспорта с VIN и данными автомобиля',en:'Vehicle registration page with VIN and vehicle details',ka:'მანქანის სარეგისტრაციო მოწმობის გვერდი VIN კოდით და ავტომობილის მონაცემებით'},
  back:{ru:'Оборотная сторона техпаспорта',en:'Reverse side of the vehicle registration document',ka:'ავტომობილის სარეგისტრაციო მოწმობის უკანა მხარე'}
};
export const requestText=(page,lang)=>({
  ru:'Здравствуйте! Пожалуйста, пришлите чёткое фото или PDF. Нужна следующая страница — ',
  en:'Hello! Please send a clear photo or PDF of the following page — ',
  ka:'გამარჯობა! გთხოვთ, გამოგვიგზავნოთ შემდეგი გვერდის მკაფიო ფოტო ან PDF — '
})[lang]+pages[page][lang]+'.';
async function aes(secret){
  return crypto.subtle.importKey('raw',unhex(secret),'AES-GCM',false,['encrypt','decrypt']);
}
async function seal(secret,bytes){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},await aes(secret),bytes));
  const result=new Uint8Array(12+ciphertext.length);result.set(iv);result.set(ciphertext,12);return result;
}
async function unseal(secret,bytes){
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},await aes(secret),bytes.slice(12)));
}
export async function exchange(rec,role,path='',options={}){
  const result=await fetch('https://industries-partnerships-flower-bonus.trycloudflare.com/api/exchanges/'+rec.id+path,{...options,cache:'no-store',credentials:'omit',
    headers:{...options.headers,Authorization:'Bearer '+rec[role]}});
  if(!result.ok){
    const error=new Error(({404:'Ссылка недоступна или срок истёк.',409:'По этой ссылке уже отправлен ответ.',413:'Файл слишком большой.',507:'Хранилище заполнено. Попробуйте позже.'})[result.status]||'Не удалось выполнить запрос. Проверьте соединение.');
    error.status=result.status;throw error;
  }
  return result;
}
export async function createExchange(kind,details,draft){
  const rec={id:random(16),guest:random(32),owner:random(32),secret:random(32),kind};
  const guest=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(rec.guest))));
  const result=await exchange(rec,'owner','',{method:'PUT',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({kind,guest,draft,details:b64(await seal(rec.secret,enc.encode(JSON.stringify(details))))})});
  rec.expires=(await result.json()).expires;return rec;
}
export const guestUrl=rec=>location.origin+'/pereezd-auto-site/exchange.html#'+[rec.id,rec.guest,rec.secret].join('.');
export async function detailsFor(rec,role){
  const state=await (await exchange(rec,role)).json();
  return {...state,details:JSON.parse(dec.decode(await unseal(rec.secret,unb64(state.details))))};
}
export async function sendReply(rec,metadata,file){
  const header=enc.encode(JSON.stringify(metadata)),payload=new Uint8Array(4+header.length+(file?.size||0));
  new DataView(payload.buffer).setUint32(0,header.length);payload.set(header,4);
  if(file)payload.set(new Uint8Array(await file.arrayBuffer()),4+header.length);
  await exchange(rec,'guest','/reply',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:await seal(rec.secret,payload)});
}
export async function readReply(rec){
  const result=await exchange(rec,'owner','/reply'),clear=await unseal(rec.secret,new Uint8Array(await result.arrayBuffer()));
  if(clear.length<5)throw Error('Получен повреждённый ответ.');
  const n=new DataView(clear.buffer).getUint32(0);
  if(n>20000||4+n>clear.length)throw Error('Получен повреждённый ответ.');
  const meta=JSON.parse(dec.decode(clear.slice(4,4+n)));
  if(rec.kind==='review')return meta;
  const file=new File([clear.slice(4+n)],String(meta.name||'document').slice(0,160).replace(/[\\/]/g,'_'),{type:meta.type});
  validateFile(file);return file;
}
export function validateFile(file){
  if(!file?.size||file.size>12*1024*1024||!(/^(image\/(jpeg|png|webp)|application\/pdf)$/i.test(file.type)||(!file.type&&/\.(jpe?g|png|webp|pdf)$/i.test(file.name))))throw Error('JPG, PNG, WebP, PDF · до 12 МБ / max 12 MB');
}

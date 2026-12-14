import {parseDocument} from './scan/parse.js';
import {readOriginal} from './originals.js';
import {fingerprint} from './capture-plan.js';
const vehicleFields=['vin','make','model','engine','plate','registration','body','chassis','manufacture'];
export const requestedKeys=page=>page==='price'?['price','currency']:vehicleFields;
export async function inspectPage(file,page,draft,secret,previous){
  const digest=await fingerprint(file);
  if(digest===previous)return {reason:'duplicate',digest};
  const seen=new Set();
  for(const key of Object.keys(draft).filter(k=>k.startsWith('_source_')&&draft[k])){
    const ref=JSON.parse(draft[key]);if(ref.size!==file.size||!ref.id||seen.has(ref.id))continue;
    seen.add(ref.id);const blob=await readOriginal(secret,ref).catch(()=>null);
    if(blob&&await fingerprint(blob)===digest)return {reason:'duplicate',digest};
  }
  const {readDocument}=await import('./scan/read.js'),lines=[],pages=[],text=await readDocument(file,{lines,pages});
  const verdicts=(pages.length?pages:[text]).map((part,i)=>({reason:pageVerdict(part,page),page:i+1}));
  const reason=verdicts.some(v=>v.reason==='match')?'match':verdicts.some(v=>v.reason==='unknown')?'unknown':'wrong';
  return {reason,digest,allowedPages:verdicts.filter(v=>v.reason===reason).map(v=>v.page),scan:{file,text,pages,lines}};
}
function pageVerdict(text,page){
  const candidates=parseDocument(text,page==='price'?'invoice':'vehicle').candidates;
  const data=Object.fromEntries(candidates.map(c=>[c.key,c.value]));
  const invoice=/\binvoice\b|инвойс|договор|purchase\s+agreement|ნასყიდობის/iu.test(text);
  const front=/лицев(?:ая|ой)\s+сторон|front\s*(?:side|page)|წინა\s+მხარე/iu.test(text);
  const back=/оборот|обратн(?:ая|ой)\s+сторон|reverse\s*(?:side|page)|back\s*(?:side|page)|უკანა\s+მხარე/iu.test(text);
  const keys=requestedKeys(page).filter(k=>data[k]);
  let reason='match';
  if(page==='price'){
    if(!data.price||!data.currency)reason=invoice?'unknown':keys.length?'unknown':'wrong';
  }else if(invoice||page==='back'&&front&&!back){reason='wrong'}
  else if(page==='back'&&!back||!keys.length){reason='unknown'}
  return reason;
}
export const followupText=(page,lang)=>{
  const phrases={
    ru:{price:'На предыдущем файле не удалось подтвердить цену. Пришлите страницу, где видны полная стоимость и валюта.',vehicle:'Пришлите страницу техпаспорта, на которой видны VIN и данные автомобиля.',back:'Пожалуйста, переверните техпаспорт и сфотографируйте оборотную сторону целиком.'},
    en:{price:'Please send the contract page showing the full vehicle price and currency.',vehicle:'Please send the registration page showing the VIN and vehicle details.',back:'Please turn the registration document over and photograph the entire reverse side.'},
    ka:{price:'გთხოვთ, გამოგვიგზავნოთ ხელშეკრულების გვერდი, სადაც ჩანს სრული ფასი და ვალუტა.',vehicle:'გთხოვთ, გამოგვიგზავნოთ სარეგისტრაციო მოწმობის გვერდი VIN კოდით და ავტომობილის მონაცემებით.',back:'გთხოვთ, გადააბრუნოთ სარეგისტრაციო მოწმობა და მთლიანად გადაიღოთ უკანა მხარე.'}
  };return phrases[lang][page];
};

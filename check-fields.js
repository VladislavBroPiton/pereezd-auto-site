import {comparable,kindNames,labels} from './kit.js';
import {pages,finalIssues} from './journey.js';
import {parseDocument} from './scan/parse.js';
import {fields} from './form.js';

const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
function button(text,run){
  const b=node('button',text);b.type='button';b.onclick=run;return b;
}
const same=(k,a,b)=>!!a&&!!b&&comparable(k,a)===comparable(k,b);
export function provenance(data,k){
  try{
    const meta=JSON.parse(data['_source_'+k]);
    if(meta&&typeof meta.name==='string'&&(!meta.value||meta.value===data[k]))return meta;
  }catch{}
  return {};
}
const vin=/^[A-HJ-NPR-Z0-9]{17}$/;
const ambiguous=/^([ \t]*VIN(?: number)?[ \t]*[:–-]?[ \t]*)([A-Z0-9]{17})[ \t]*$/gim;
// An invalid VIN is never repaired solely on the basis of its shape.
export function corroborate(inputs,initial){
  const known=new Set([initial.vin,...inputs.map(p=>p.verified?.out?.vin),...inputs.flatMap(p=>[p.text,p.cloud?.text].flatMap(t=>
    String(t||'').toUpperCase().match(/\b[A-HJ-NPR-Z0-9]{17}\b/g)||[]))].filter(v=>v&&vin.test(v)));
  for(const p of inputs){
    // A wrapped VIN in a purchase contract can be split again inside the identifier.
    // Never change a valid but different identifier, even if it is only one character off.
    if(/договор/iu.test(p.text)&&/марки/iu.test(p.text)){
      p.text=p.text.replace(/(\bVIN[ \t:]*\r?\n)([A-Z0-9][A-Z0-9 ]{15,21})(?=,|$)/gim,(line,label,raw)=>{
        const value=raw.replace(/ /g,'').toUpperCase();
        if(value.length!==17){p.suspect=true;return line}
        if(vin.test(value))return label+value;
        const alternatives=['S5','O0Q','I1L','8B','Z2','G6','G9','D0','9Q','9O'];
        const match=[...known].filter(v=>{
          const diffs=[...v].flatMap((c,i)=>c===value[i]?[]:[i]);
          return diffs.length<=2&&diffs.every(i=>alternatives.some(g=>g.includes(value[i])&&g.includes(v[i])));
        });
        if(known.size!==1||match.length!==1){p.suspect=true;return line}
        p.repaired=true;return label+match[0];
      });
    }
    p.text=p.text.replace(ambiguous,(line,label,raw)=>{
      const value=raw.toUpperCase();
      if(vin.test(value))return line;
      const fixed=value.replaceAll('O','0').replaceAll('I','1');
      if(!vin.test(fixed)||!known.has(fixed)){
        p.suspect=true;return line;
      }
      p.repaired=true;return label+fixed;
    });
  }
}
export function rankPages(list,parse){
  for(const item of list){
    try{
      const row=item.verified||parse(item.text);
      item.rank=(item.score??90)+Math.min(15,Object.values(row.out).filter(Boolean).length);
      item.parsed=row;
    }catch{item.rank=-1}
  }
  return list.sort((a,b)=>b.rank-a.rank);
}
export function recordSources(merged,initial,patch,buyer){
  const data={...initial,...patch};
  for(const k of Object.keys(labels)){
    if(!data[k])continue;
    const matches=merged.filter(p=>same(k,p.parsed?.out[k],data[k]));
    const eligible=matches.filter(p=>!['surname','name','patronymic','address','documentNumber','documentType','documentDate','documentCountry'].includes(k)||p.parsed.kind==='passport');
    if(!eligible.length)continue;
    const best=eligible[0],prior=provenance(initial,k);
    const duplicate=eligible.some(p=>p!==best&&p.parsed.kind===best.parsed.kind);
    const stronger=prior.kind===best.parsed.kind&&Number.isFinite(prior.rank)&&best.rank>prior.rank;
    if(!patch[k]&&!prior.name)continue;
    const shared=matches.find(p=>!p.repaired&&!best.repaired&&p.parsed.kind!==best.parsed.kind&&p.source!==best.source);
    const voted=matches.some(p=>p.agreed?.includes(k));
    const reason=shared?'Совпало в разных документах':voted?'Совпало при повторном распознавании':'';
    const meta={rank:best.rank,buyer:k==='price'?buyer:undefined,kind:best.parsed.kind,name:best.source.slice(0,160),size:0,value:data[k],reason,
      also:shared?.source.slice(0,160),corrected:k==='vin'&&matches.some(p=>p.repaired),
      selected:duplicate||stronger};
    if(!patch[k]){
      if(!meta.corrected&&prior.kind!==meta.kind&&prior.name!==meta.name){
        meta.also=prior.name;meta.reason='Совпало в разных документах';
       }else if(stronger){
        if(!meta.reason&&prior.reason){meta.reason=prior.reason;meta.also=prior.also}
      }else if(!reason||prior.reason)continue;
    }
    patch['_source_'+k]=JSON.stringify(meta);
  }
}
export function installChecks(){
  if(document.getElementById('proof-style'))return;
  const css=node('style');css.id='proof-style';
  css.textContent=[
    '.auto-list .proof{white-space:normal;margin:0;padding:0;border:0;background:transparent;overflow-wrap:anywhere}',
    '.auto-list .proof summary{cursor:pointer;display:flex;flex-direction:column;align-items:flex-start;gap:4px;padding:3px 0;list-style:none;overflow-wrap:anywhere}',
    '.proof summary strong{font:inherit;text-decoration:underline dotted;text-underline-offset:4px}',
    '.proof summary small,.proof-alert{border-radius:8px;font-size:13px;font-weight:650;padding:4px 8px;line-height:1.4}',
    '.proof summary small{background:#fff1ce;color:#764600}.proof summary .ok{background:#e2f5e8;color:#12633b}',
    '.proof p{font-size:14px;line-height:1.45;font-weight:400;margin:8px 0}.proof-alert{color:#8e2222;background:#ffe8e5;overflow-wrap:anywhere}',
    '#kit-import .target,.automatic-data .target{font-size:14px;min-height:44px;white-space:normal;padding:6px 10px;margin:4px 0;max-width:100%}',
    '#one-field{box-sizing:border-box;width:min(94vw,480px);max-height:92dvh;overflow:auto;padding:20px;border-radius:20px;border:0;color:#153e34;overflow-wrap:anywhere}',
    '#one-field h2{font-size:21px;margin:0}#one-field button{width:100%;margin:5px 0;white-space:normal}#one-field::backdrop{background:#09291ebd}'
  ].join('\n');document.head.append(css);
}
export function explain(dd,data,key,retake){
  const meta=provenance(data,key),kind=meta.kind||data['_guide_'+key];
  
  if(!kind&&!meta.name){
    const detail=node('details');detail.className='proof';
    const head=node('summary');head.append(node('strong',dd.textContent),node('small',key==='signedDate'?'Дата заполнения':'! Сверьте с оригиналом'));
    detail.append(head,node('p',key==='signedDate'?'Дата заполнения декларации.':'Источник не сохранён.'));
    if(retake&&key!=='signedDate')detail.append(target(key,retake));
    dd.replaceChildren(detail);return;
  }
  const info=node('details'),head=node('summary'),badge=node('small',meta.reason?'✓ Подтверждено':'! Сверьте с оригиналом');
  info.className='proof';
  if(meta.reason)badge.className='ok';
  head.append(node('strong',dd.textContent),badge);
  head.setAttribute('aria-label',(labels[key]||key)+' — '+dd.textContent+'. '+badge.textContent+'. Показать источник');
  info.append(head,node('p',[kindNames[kind]||'Документ',meta.name,meta.also].filter(Boolean).join(' · ')),
    node('p',meta.reason||'Одно чтение. Проверьте значение по документу.'));
  if(meta.selected)info.append(node('p','Выбран снимок с лучшим результатом распознавания.'));
  if(meta.corrected)info.append(node('p','Неоднозначные символы VIN сверены с другим чтением.'));
  if(retake&&pages.some(([,keys])=>keys.includes(key)))info.append(target(key,retake));
  dd.replaceChildren(info);
}
export function target(key,retake){
  const b=button('Доснять · '+(labels[key]||key),()=>retake(key));b.className='target';return b;
}
export function oneField(key,get,commit){
  const group=pages.find(([,keys])=>keys.includes(key));
  if(!group)return;
  const kind=group[2],baseline={...get()};
  const d=node('dialog'),title=node('h2','Доснять · '+labels[key]),status=node('p'),result=node('div');
  d.id='one-field';d.setAttribute('aria-label',title.textContent);status.setAttribute('role','status');
  const picker=node('input');picker.type='file';picker.hidden=true;picker.accept='image/jpeg,image/png,image/webp,application/pdf';
  const camera=node('input');camera.type='file';camera.hidden=true;camera.accept='image/*';camera.capture='environment';
  const controller=new AbortController(),signal=controller.signal;
  const take=button('Сфотографировать строку',()=>camera.click()),choose=button('Выбрать снимок',()=>picker.click());
  take.className='primary';
  d.append(title,node('p','Снимите крупно строку вместе с её названием. Распознавание на устройстве. Остальные поля не изменятся.'),take,choose,picker,camera,status,result,button('Закрыть',()=>d.close()));
  d.onclose=()=>{controller.abort();d.remove()};
  for(const input of [picker,camera])input.onchange=async()=>{
    const file=input.files[0];input.value='';if(!file)return;
    take.disabled=choose.disabled=true;result.replaceChildren();
    try{
      status.className='';const {readDocument}=await import('./scan/read.js');
      const text=await readDocument(file,{signal,progress:t=>status.textContent=t});
      signal.throwIfAborted();
      const candidates=parseDocument(text,kind).candidates;
      for(const field of fields.filter(f=>f.key!==key&&baseline[f.key])){
        if(candidates.some(c=>c.key===field.key&&!same(c.key,c.value,baseline[c.key])))throw Error('Данные снимка отличаются от черновика. Загрузите строку из того же документа.');
      }
      const found=candidates.filter(c=>c.key===key);
      if(found.length!==1)throw Error('Не удалось однозначно прочитать строку. Снимите её с названием или добавьте всю страницу.');
      let value=found[0].value;
      if(key==='documentDate')value=value.replace(/^(\d\d)\.(\d\d)\.(\d{4})$/,'$3-$2-$1');
      const error=finalIssues({...baseline,[key]:value}).find(([k])=>k===key);
      if(error)throw Error(error[1]);
      const old=baseline[key],changed=old&&!same(key,value,old);
      status.textContent=changed?'Значения расходятся. В черновике — '+old+'. На снимке — '+value:'Распознано · '+value;
      if(changed){status.className='proof-alert';return}
      status.className='';
      result.append(button('Подтвердить только это поле',()=>{
        const now=get();
        if(Object.keys({...baseline,...now}).some(k=>baseline[k]!==now[k])){status.textContent='Черновик изменился. Откройте поле заново.';result.replaceChildren();return}
        const prior=provenance(now,key);
        const meta={...prior,kind,name:file.name.slice(0,160),size:file.size,value:old||value,reason:prior.reason||'',also:prior.name};
        if(!prior.reason&&old&&prior.name)meta.reason='Совпало при повторном чтении строки';
        commit({[key]:old||value,['_guide_'+key]:kind,['_source_'+key]:JSON.stringify(meta)});
        d.close();
      }));
    }catch(e){if(!signal.aborted)status.textContent=e.message}
    finally{take.disabled=choose.disabled=false}
  };
  document.body.append(d);d.showModal();
}

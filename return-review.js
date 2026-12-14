import {fields} from './form.js';
import {toRubles} from './rates.js';
import {originalRef} from './originals.js';

const kinds={seller:'Ранее введённые данные',passport:'Паспорт',vehicle:'Документ на авто',invoice:'Договор или инвойс'};
const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const sourceKey=key=>'_source_'+key;
export function attachSources(values,documents,quote){
  for(const [key,doc] of Object.entries(documents)){
    if(!kinds[doc.kind])continue;
    values[sourceKey(key)]=JSON.stringify({kind:doc.kind,name:(doc.file?.name||'').slice(0,160),size:doc.file?.size||0,...originalRef(doc.file)});
  }
  if('price' in values||'currency' in values){
    values._gel='';
    if(quote&&quote.price===values.price&&quote.currency===values.currency){
      const {amount,date,publishedDate,price,currency,nominal,rate}=quote;
      values._gel=JSON.stringify({amount,date,publishedDate,price,currency,nominal,rate});
    }
  }
  return values;
}
export const pdfValues=data=>Object.fromEntries(fields.map(f=>[f.key,data[f.key]||'']));
export function metadataLabel(key){
  if(key.startsWith('_photoEvent_'))return 'Подтверждение поля с телефона';
  if(key==='_fieldPhoto')return 'Подтверждённая строка с телефона';
  if(key==='_undo')return 'Последний импорт';
  if(key==='_resume')return 'Место продолжения';
  if(key.startsWith('_excerpt_'))return 'Строка источника';
  if(key.startsWith('_exchange_'))return 'Временная ссылка';
  if(key==='_lastPdf')return 'Последняя версия PDF';
  if(key==='_gel')return 'Пересчёт из GEL';
  if(key.startsWith('_packed_'))return 'Отметка о сборе документа';
  if(key.startsWith('_source_'))return 'Источник поля «'+(fields.find(f=>sourceKey(f.key)===key)?.label||'Документ')+'»';
}
export function reviewExtras(data,update){
  const host=node('section','');host.className='wide return-review';
  const sources=new Map();
  for(const f of fields){
    const raw=data[sourceKey(f.key)];
    if(data[f.key]&&raw){const labels=sources.get(raw)||[];labels.push(f.label);sources.set(raw,labels)}
  }
  host.append(node('h3','Что взять с собой'),node('p','Здесь собраны источники, из которых вы перенесли сведения. Полный обязательный комплект зависит от вашей ситуации.'));
  if(!sources.size)host.append(node('p','Пока нет подтверждённых источников. После импорта они появятся здесь.'));
  for(const [raw,labels] of sources){
    const doc=JSON.parse(raw),line=node('label',''),check=document.createElement('input');
    const key='_packed_'+raw;check.type='checkbox';check.checked=data[key]==='1';
    check.onchange=()=>update({[key]:check.checked?'1':''},false);
    line.append(check,' '+kinds[doc.kind]+(doc.name?' · '+doc.name:''));host.append(line,node('small',labels.join(', ')));
  }
  const saved=data._lastPdf&&JSON.parse(data._lastPdf);
  host.append(node('h3','Изменения после скачивания PDF'));
  if(!saved)host.append(node('p','После первого скачивания здесь можно сравнить заполненные поля.'));
  else{
    const differences=fields.filter(f=>(data[f.key]||'')!==saved.values[f.key]);
    host.append(node('p',new Date(saved.at).toLocaleString('ru-RU')+' · '+(differences.length?'Изменено полей: '+differences.length:'Все значения совпадают.')));
    const list=node('ul','');for(const f of differences){
      const line=node('li',f.label+' — '+(saved.values[f.key]||'пусто')+' → '+(data[f.key]||'пусто'));
      line.id='pdf-change-'+f.key;line.tabIndex=-1;list.append(line);
    }host.append(list);
  }
  if(data._gel){
    const q=JSON.parse(data._gel);
    if(q.price===data.price&&q.currency===data.currency){
      host.append(node('h3',q.registered?'Курс на дату регистрации':'Уточните предварительный пересчёт GEL'),node('p',q.amount+' GEL · '+q.price+' ₽ · '+q.date));
      const label=node('label','Дата регистрации ПТД'),date=document.createElement('input');date.type='date';date.required=true;label.append(date);
      const check=node('button','Проверить курс на дату регистрации'),confirm=node('button','Применить подтверждённый курс'),message=node('p','');
      message.setAttribute('role','status');confirm.hidden=true;let proposal,seq=0;
      date.oninput=()=>{seq++;proposal=null;confirm.hidden=true;message.textContent=''};
      check.onclick=async()=>{
        if(!date.reportValidity())return;
        const day=date.value,attempt=++seq;confirm.hidden=true;proposal=null;message.textContent='Получаем курс…';
        try{
          const r=await fetch('https://industries-partnerships-flower-bonus.trycloudflare.com/api/rates/gel/'+day,{cache:'no-store'}),v=await r.json();if(attempt!==seq)return;
          if(!r.ok||v.date!==day)throw Error(v.error||'Не удалось проверить курс.');
          const price=toRubles(q.amount,v.rate,v.nominal);
          proposal={...q,date:day,rate:v.rate,nominal:v.nominal,publishedDate:v.publishedDate,price,registered:true};
          const delta=(BigInt(price.replace('.',''))-BigInt(q.price.replace('.','')));
          const magnitude=delta<0n?-delta:delta;
          message.textContent=q.price+' ₽ → '+price+' ₽. Разница '+(delta<0n?'−':delta>0n?'+':'')+(magnitude/100n)+','+String(magnitude%100n).padStart(2,'0')+' ₽. Курс Банка России '+v.rate+' за '+v.nominal+' GEL, действует с '+v.publishedDate+'.';
          confirm.hidden=false;
        }catch(e){if(attempt===seq)message.textContent=e.message}
      };
      confirm.onclick=()=>{if(proposal)update({price:proposal.price,_gel:JSON.stringify(proposal)},true)};
      host.append(label,check,message,confirm);
    }
  }
  return host;
}

import {gelAssistant} from './rates.js';
import {paymentAudit} from './scan/parse.js';
const names={price:'Цена автомобиля',deposit:'Уже внесено',balance:'Остаток к оплате',fee:'Доставка или отдельный сбор'};
export function paymentRows(rows,selected,apply,quote){
  if(!rows?.length)return null;
  const box=document.createElement('section'),title=document.createElement('h4');
  title.textContent='Суммы по строкам договора';box.className='payment-rows';box.append(title);
  for(const [index,row] of rows.entries()){
    const item=document.createElement('p'),label=document.createElement('strong');
    label.textContent=names[row.kind];item.append(label,' — '+row.source+(row.currencySource?' · '+row.currencySource:''));box.append(item);
    if(row.kind!=='price'||!row.candidates.price&&!row.gel)continue;
    const choose=document.createElement('button');choose.type='button';choose.textContent=index===selected?'Строка цены выбрана':'Подтвердить эту строку цены';choose.disabled=index===selected;
    item.append(' ',choose);choose.onclick=()=>apply(index,null);
    if(index===selected&&row.gel){
      box.append(gelAssistant('Total: '+row.gel+' GEL',q=>apply(index,q?{...q,source:row.source+' · '+q.source}:null),quote));
    }
  }
  if(!rows.some(r=>r.kind==='price'&&(r.candidates.price||r.gel))){const p=document.createElement('p');p.textContent='Для заполнения нужна строка с полной ценой автомобиля и валютой.';box.append(p)}
  const audit=paymentAudit(rows),result=document.createElement('p');
  result.dataset.arithmetic=audit.state;result.textContent='Проверка расчёта. '+audit.message;box.append(result);
  return box;
}
export function selectedMoney(row,quote){
  if(!row)return [];
  const values=quote||row.candidates;
  if(!values.price||!values.currency)return [];
  const source=quote?.source||[row.source,row.currencySource].filter(Boolean).join(' · ');
  return ['price','currency'].map(key=>({key,value:values[key],source}));
}

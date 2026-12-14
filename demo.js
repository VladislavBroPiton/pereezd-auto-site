import {samples} from './demo-data.js';
import {parseDocument} from './scan/parse.js';
import {contractChecks} from './scan/assist.js';

const start=document.querySelector('#example-start'),result=document.querySelector('#example-result'),invoice=document.querySelector('#example-invoice');
const labels={vin:'VIN',make:'Марка',model:'Модель',buyer:'Покупатель'};
const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const button=(text,action)=>Object.assign(node('button',text),{type:'button',onclick:action});
function check(version){
  const documents=['passport','registration',version].map(id=>{
    const {text,kind}=samples[id];
    return {text,kind,file:{name:id+'.pdf'},parsed:parseDocument(text,kind)};
  });
  return contractChecks(documents,{});
}
function showVin(list,label,vin,other){
  const value=node('dd','');for(let i=0;i<vin.length;i++)value.append(vin[i]===other[i]?vin[i]:node('mark',vin[i]));
  list.append(node('dt',label),value);
}
function render(version){
  const checks=check(version),mismatch=checks.find(c=>c.key==='vin'&&!c.incomplete&&!c.matches);
  const complete=checks.length===4&&checks.every(c=>c.matches);
  result.replaceChildren();start.hidden=true;
  invoice.href='/pereezd-auto-site/demo-files/'+version+'.pdf';invoice.textContent=version==='invoice'?'Договор':'Исправленный договор';
  if(mismatch){
    result.append(node('h3','Один символ VIN отличается'));
    const list=node('dl','');showVin(list,'В договоре',mismatch.actual,mismatch.expected);showVin(list,'В техпаспорте',mismatch.expected,mismatch.actual);result.append(list);
    result.append(node('p','Совпали: '+checks.filter(c=>c.matches).map(c=>labels[c.key]).join(', ').toLowerCase()+'.'));
    result.append(node('p','Сверьте VIN с оригиналами документов. Для примера уже подготовлена исправленная версия.'));
    result.append(button('Сверить исправленный договор',()=>render('invoice-corrected')));
  }else if(complete){
    const success=node('h3','Все четыре значения совпали');success.className='example-state';result.append(success);
    result.append(node('p','VIN, марка, модель и имя покупателя совпадают с техпаспортом и паспортом. В учебной декларации будет указан VIN '+checks.find(c=>c.key==='vin').actual+'.'));
    result.append(button('Пройти ещё раз',()=>{invoice.href='/pereezd-auto-site/demo-files/invoice.pdf';invoice.textContent='Договор';result.replaceChildren();start.hidden=false;start.focus()}));
  }else result.append(node('p','Часть сведений не удалось сопоставить. Откройте учебные оригиналы для проверки.'));
  result.focus();
}
start.onclick=()=>render('invoice');start.disabled=false;

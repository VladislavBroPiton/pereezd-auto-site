import {gelTotal} from './scan/parse.js';

const ruleUrl='https://eec.eaeunion.org/upload/iblock/93c/TK-EAES.pdf#page=121';
function element(tag,text){
  const el=document.createElement(tag);el.textContent=text;return el;
}
function link(text,url){
  const a=element('a',text);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;
}
function sourceUrl(date){
  return 'https://www.cbr.ru/scripts/XML_daily.asp?date_req='+date.split('-').reverse().join('/');
}
export function toRubles(amount,rate,nominal){
  if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(amount)||!/^\d{1,6}\.\d{1,8}$/.test(rate)||
     !Number.isSafeInteger(nominal)||nominal<1)throw Error('Проверьте сумму и официальный курс.');
  const [whole,fraction='']=amount.split('.');
  const minor=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  const denominator=BigInt(nominal)*10n**BigInt(rate.split('.')[1].length);
  const numerator=minor*BigInt(rate.replace('.',''));
  const kopecks=(2n*numerator+denominator)/(2n*denominator);
  if(kopecks<1n)throw Error('Результат меньше одной копейки.');
  return (kopecks/100n).toString()+'.'+(kopecks%100n).toString().padStart(2,'0');
}
function quoteSummary(q){
  return q.amount+' GEL × '+q.rate+' ₽ / '+q.nominal+' GEL = '+q.price+' ₽. Дата расчёта '+q.date+'; курс действует с '+q.publishedDate+'.';
}
export function gelAssistant(text,onConfirm,accepted){
  if(!/\bGEL\b|лари|ლარი|₾/iu.test(text))return null;
  const panel=element('section','');panel.className='gel-helper';
  panel.append(element('h4','Стоимость из лари в рубли'));
  if(accepted){
    const reset=element('button','Изменить пересчёт');reset.type='button';reset.onclick=()=>onConfirm(null);
    panel.append(element('p',quoteSummary(accepted)),link('Курс Банка России',sourceUrl(accepted.date)),' ',reset);
    return panel;
  }
  const info=element('p','Для обычного ввоза автомобиля в РФ при расчёте таможенных платежей применяют курс на день регистрации ПТД таможней. Пока дата регистрации не подтверждена, расчёт предварительный. ');
  info.append(link('ТК ЕАЭС, ст. 52 п. 6 и ст. 266 п. 18',ruleUrl));
  const amount=document.createElement('input'),date=document.createElement('input');
  amount.type='text';amount.inputMode='decimal';amount.value=gelTotal(text);amount.placeholder='Сумма по договору';amount.required=true;
  const aLabel=element('label','Стоимость автомобиля в GEL');aLabel.append(amount);
  date.type='date';date.required=true;const dLabel=element('label','День регистрации ПТД или дата для предварительного расчёта');dLabel.append(date);
  const button=element('button','Получить курс и рассчитать'),confirm=element('button','Подтвердить сумму в рублях');
  button.type=confirm.type='button';confirm.hidden=true;
  const status=element('p','');status.setAttribute('role','status');
  let quote=null,sequence=0;
  function invalidate(){sequence++;quote=null;confirm.hidden=true;status.replaceChildren();button.disabled=false}
  date.oninput=amount.oninput=invalidate;
  button.onclick=async()=>{
    invalidate();if(!amount.reportValidity()||!date.reportValidity())return;
    const sum=amount.value.trim().replace(',','.'),day=date.value,attempt=sequence;
    if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(sum)||Number(sum)<=0){status.textContent='Укажите положительную сумму в GEL с точностью до двух знаков.';return}
    button.disabled=true;status.textContent='Получаем курс Банка России…';
    try{
      const response=await fetch('https://industries-partnerships-flower-bonus.trycloudflare.com/api/rates/gel/'+day,{cache:'no-store',signal:AbortSignal.timeout(9000)});
      const result=await response.json();
      if(attempt!==sequence)return;
      if(!response.ok)throw Error(result.error||'Курс сейчас недоступен. Попробуйте позже.');
      if(day!==result.date)throw Error('Дата полученного курса не совпала с запросом.');
      const price=toRubles(sum,result.rate,result.nominal);
      quote={...result,amount:sum,price,currency:'Российский рубль'};
      const sourceLines=text.split(/[\r\n]+/).filter(line=>{const amount=gelTotal(line);return amount&&Number(amount)===Number(sum)});
      quote.source=(sourceLines.length===1?sourceLines[0].trim()+' · ':'')+quoteSummary(quote);
      status.replaceChildren(quote.source,' ',link('Таблица Банка России',sourceUrl(day)));
      confirm.hidden=false;
    }catch(error){if(attempt===sequence)status.textContent=error instanceof TypeError||error.name==='TimeoutError'||error instanceof SyntaxError?'Курс сейчас недоступен. Попробуйте позже.':error.message}
    finally{if(attempt===sequence)button.disabled=false}
  };
  confirm.onclick=()=>{if(quote)onConfirm(quote)};
  panel.append(info,aLabel,dLabel,button,status,confirm);return panel;
}

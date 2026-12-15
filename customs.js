// Постановление № 1291, раздел I, п. 4. Пары коэффициентов за 2026 год для машин до трёх лет включительно и старше.
const factors=[
  [[0.17,0.26],[0.17,0.26],[0.17,0.26],[0.17,0.26],[15.36,28.44],[15.84,29.28],[16.2,30.12],[17.28,30.12],[17.28,30.12],[17.28,30.12],[17.28,30.12],[17.28,30.12],[17.28,30.12],[17.28,30.12],[17.28,30.12],[17.28,30.12]],
  [[0.17,0.26],[0.17,0.26],[0.17,0.26],[0.17,0.26],[45,74.64],[47.64,79.2],[50.52,83.88],[57.12,91.92],[64.56,100.56],[72.96,110.16],[83.16,120.6],[94.8,132],[108,144.6],[123.24,158.4],[140.4,173.4],[160.08,189.84]],
  [[0.17,0.26],[0.17,0.26],[0.17,0.26],[0.17,0.26],[115.34,172.8],[118.2,175.08],[120.12,177.6],[126,183],[131.04,188.52],[136.32,193.68],[141.72,199.08],[147.48,204.72],[153.36,210.48],[159.48,216.36],[165.84,222.36],[172.44,228.6]],
  [[129.2,197.81],[129.2,197.81],[129.2,197.81],[129.2,197.81],[131.76,200.04],[134.4,202.2],[137.16,204.36],[140.52,207.24],[144,212.4],[151.92,217.8],[160.32,224.28],[169.2,231],[178.44,237.96],[188.28,245.04],[198.6,252.48],[209.52,260.04]],
  [[164.53,216.29],[164.53,216.29],[164.53,216.29],[164.53,216.29],[167.28,219.48],[170.16,222.84],[173.04,226.2],[176.52,231.36],[180,236.64],[186.36,249.6],[192.88,263.4],[199.68,277.92],[206.64,293.16],[213.84,309.36],[221.28,326.4],[229.08,344.28]]
];
const powerLimits=[51.48,73.55,95.61,117.68,139.75,161.81,183.88,205.94,228,250.07,272.13,294.20,316.26,338.33,367.75,Infinity];
const band=(value,limits)=>limits.findIndex(limit=>value<=limit);
const currencyCodes={'Российский рубль':'RUB','Евро':'EUR','Доллар США':'USD','Армянский драм':'AMD','Белорусский рубль':'BYN','Казахстанский тенге':'KZT','Киргизский сом':'KGS'};
const rub=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const money=value=>Math.round(value*100)/100;

function ageGroup(manufacture,day){
  const date=manufacture.trim().replace(/^(\d\d)\.(\d\d)\.(\d{4})$/,'$3-$2-$1');
  const group=stamp=>[3,5].filter(n=>stamp<String(Number(day.slice(0,4))-n)+day.slice(4)).length;
  if(/^\d{4}$/.test(date)){
    if(group(date+'-01-01')!==group(date+'-12-31'))throw Error('Для выбора ставки уточните день и месяц изготовления в разделе «Автомобиль».');
    return group(date+'-01-01');
  }
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date>day)
    throw Error('Проверьте дату изготовления автомобиля.');
  return group(date);
}

export function recyclingAmount(draft,day){
  if(!/^2026-\d\d-\d\d$/.test(day||'')||draft._motor!=='ice'||draft._personalRate!=='yes')return null;
  const cc=Number(draft.engine),kw=Number(draft._powerKw);
  if(!draft.manufacture||!(cc>0)||!(kw>0)||!/^\d+(\.\d{1,2})?$/.test(draft._powerKw))return null;
  const age=ageGroup(draft.manufacture,day);
  const row=factors[band(cc,[1000,2000,3000,3500,Infinity])];
  return money(20000*row[band(kw,powerLimits)][age===0?0:1]);
}
export function estimate(draft,day,eur,rate){
  const cc=Number(draft.engine),price=Number(draft.price);
  if(!/^2026-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)
    throw Error('Ставки проверены для 2026 года. Выберите дату в этом году.');
  if(draft._motor!=='ice')throw Error('Расчёт доступен для легковых авто с обычным бензиновым или дизельным двигателем.');
  if(!Number.isInteger(cc)||cc<=0||!(price>0)||!draft.manufacture||!currencyCodes[draft.currency])
    throw Error('Укажите объём двигателя, дату изготовления, цену и валюту в разделе «Автомобиль».');
  if(![eur,rate,price].every(n=>Number.isFinite(n)&&n>0))throw Error('Проверьте курсы валют и цену.');
  const age=ageGroup(draft.manufacture,day);
  const value=money(price*rate);
  const fee=[1231,2462,4924,13541,18465,21344,49240,73860][band(value,[200000,450000,1200000,2700000,4200000,5500000,10000000,Infinity])];
  const volume=band(cc,[1000,1500,1800,2300,3000,Infinity]);
  let duty;
  if(age===0){
    const tier=band(value,[8500,16700,42300,84500,169000,Infinity].map(n=>money(n*eur)));
    duty=Math.max(value*(tier===0?0.54:0.48),cc*eur*[2.5,3.5,5.5,7.5,15,20][tier]);
  }else{
    duty=cc*eur*(age===1?[1.5,1.7,2.5,2.7,3,3.6]:[3,3.2,3.5,4.8,5,5.7])[volume];
  }
  duty=money(duty);
  const recycling=recyclingAmount(draft,day);
  return {value,fee,duty,recycling,total:recycling===null?null:money(fee+duty+recycling)};
}

function node(tag,text){
  const item=document.createElement(tag);
  item.textContent=text;
  return item;
}
async function quote(code,day){
  if(code==='RUB')return 1;
  const response=await fetch('https://industries-partnerships-flower-bonus.trycloudflare.com/api/rates/'+code.toLowerCase()+'/'+day,{signal:AbortSignal.timeout(9000)});
  if(!response.ok)throw Error('Курс ЦБ недоступен. Проверьте дату и повторите расчёт.');
  const data=await response.json();
  if(data.date!==day)throw Error('Проверьте дату курса.');
  return Number(data.rate)/data.nominal;
}
export function estimatePanel(draft,onChange,automatic=false){
  const box=node('div',''),result=node('div','');
  box.className='customs-estimate';
  result.setAttribute('role','status');
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow'}).format(new Date());
  let revision=0;
  function field(key,title,type,choices){
    const label=node('label',title);
    const input=document.createElement(choices?'select':'input');
    if(choices)for(const [value,name] of choices)input.add(new Option(name,value));
    else input.type=type;
    input.id='calc'+key;
    input.value=draft[key]||(type==='date'?today:'');
    input.oninput=()=>{
      draft[key]=input.value;
      onChange();
      update();
    };
    if(automatic&&!choices){
      label.append(node('span',type==='date'?input.value.split('-').reverse().join('.'):input.value||'Нужно техническое заключение'));
    }else if(automatic&&key==='_motor'&&draft._guide__motor){
      label.append(node('span',input.selectedOptions[0]?.textContent));
    }else label.append(input);
    box.append(label);
    return input;
  }
  box.append(node('p','Предварительный расчёт для прямого ввоза из Грузии в РФ. За основу берём цену из декларации. Таможня может уточнить стоимость.'));
  const date=field('_customsDate','Дата регистрации декларации или расчёта','date');
  date.min='2026-01-01';
  date.max=today;
  field('_motor','Тип двигателя',null,[['','Выберите тип'],['ice','Бензин или дизель без гибрида'],['other','Гибрид, электрический или другой']]);
  const power=field('_powerKw','Мощность по документу, кВт','number');
  power.min='0.01';
  power.step='0.01';
  field('_personalRate','Условия личного ввоза для утильсбора',null,[['','Нужно уточнить'],['yes','Условия соблюдены'],['no','Условия не соблюдены']]);
  box.append(node('small','Проверьте условия личного ввоза по постановлению № 1291, включая регистрацию на себя, предыдущий ввоз и ограничения на отчуждение в течение 12 месяцев.'));
  const sources=node('details','');
  sources.append(node('summary','Ставки и условия на 2026 год'));
  for(const [name,url] of [['Пошлина · решение № 107','https://www.alta.ru/tamdoc/17sr0107/'],['Сбор · постановление № 1637','https://www.consultant.ru/document/cons_doc_LAW_491874/92d969e26a4326c5d02fa79b8f9cf4994ee5633b/'],['Утильсбор · постановление № 1291','https://www.alta.ru/tamdoc/13ps1291/']]){
    const link=node('a',name);
    link.href=url;link.target='_blank';link.rel='noopener noreferrer';
    sources.append(link);
  }
  box.append(result,sources);
  const quotes=new Map();
  function cachedQuote(code,day){
    // Published EUR quotation for the fixed training date.
    if(draft._training==='yes'&&day==='2026-12-11'&&code==='EUR')return 90.0556;
    const key=code+day;
    if(!quotes.has(key))quotes.set(key,quote(code,day).catch(error=>{
      quotes.delete(key);
      throw error;
    }));
    return quotes.get(key);
  }
  async function update(){
    const current=++revision,day=date.value,code=currencyCodes[draft.currency];
    result.replaceChildren();
    try{
      if(!draft._motor)throw Error('Выберите тип двигателя для расчёта.');
      if(day>today)throw Error('Для оценки выберите сегодняшнюю или прошедшую дату.');
      estimate(draft,day,1,1);
      result.textContent='Получаем курс Банка России…';
      const [eur,rate]=await Promise.all([cachedQuote('EUR',day),cachedQuote(code,day)]);
      if(current!==revision)return;
      const amounts=estimate(draft,day,eur,rate);
      result.replaceChildren(node('p','Стоимость по курсу ЦБ · '+rub.format(amounts.value)),node('p','Пошлины и налоги · '+rub.format(amounts.duty)),node('p','Таможенный сбор · '+rub.format(amounts.fee)));
      if(amounts.total===null){
        result.append(node('p','Утильсбор и итог требуют уточнения мощности в кВт и права на ставку для личного ввоза.'));
      }else{
        result.append(node('p','Утилизационный сбор · '+rub.format(amounts.recycling)),node('strong','Предварительно всего · '+rub.format(amounts.total)));
      }
    }catch(error){
      if(current!==revision)return;
      result.textContent=error.message;
      if(error.name==='TimeoutError'||error instanceof SyntaxError||error instanceof TypeError||error.message.includes('Курс ЦБ')){
        const retry=node('button','Повторить расчёт');
        retry.type='button';retry.onclick=update;
        result.replaceChildren(node('p','Не удалось получить курсы ЦБ. Для расчёта проверьте доступ к сети и дату.'),retry);
      }
    }
  }
  update();
  return box;
}

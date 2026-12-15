import {fields} from './form.js';

const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const id=name=>document.getElementById(name);
const required=fields.filter(f=>f.required);
const has=(data,key)=>Boolean(String(data[key]??'').trim());
const prefix='ptd-car:';

export function trackCar(secret,data){
  if(!/^[a-f0-9]{64}$/.test(secret))return;
    const record={owner:fields.some(f=>f.group==='Декларант'&&f.key!=='temporaryAddress'&&has(data,f.key)),name:[data.make,data.model].filter(Boolean).join(' ')||'Автомобиль без названия',
    vin:(data.vin||'').slice(-5),done:required.filter(f=>has(data,f.key)).length,total:required.length};
  try{
    const previous=JSON.parse(localStorage.getItem(prefix+secret)||'null');
    if(previous&&Object.keys(record).every(k=>record[k]===previous[k]))return;
    localStorage.setItem(prefix+secret,JSON.stringify({...record,updated:Date.now()}));
  }catch{/* Device storage can be unavailable in private mode. */}
}
export function forgetCar(secret){localStorage.removeItem(prefix+secret)}
export function setupCars(current,navigate,create,forget){
  const host=id('car-list');
  const draw=()=>{
    const entries=[];
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);if(!key?.startsWith(prefix))continue;
      const token=key.slice(prefix.length);if(!/^[a-f0-9]{64}$/.test(token))continue;
      try{const item=JSON.parse(localStorage.getItem(key));if(item?.name)entries.push({token,...item})}catch{}
    }
    host.replaceChildren();
    if(!entries.length)host.append(el('p','Здесь появятся сохранённые на этом устройстве декларации.'));
    for(const entry of entries.sort((a,b)=>b.updated-a.updated)){
      const row=el('div','');row.className='car-row';
      row.append(el('strong',entry.name+(entry.vin?' · …'+entry.vin:'')),el('small','Заполнено '+entry.done+' из '+entry.total+' обязательных полей'));
      const open=el('button',entry.token===current()?'Открыта сейчас':'Открыть');open.disabled=entry.token===current();open.onclick=()=>navigate(entry.token);row.append(open);
      if(entry.owner){const reuse=el('button','Ещё авто с этим владельцем');reuse.onclick=()=>navigate(entry.token+'/reuse');row.append(reuse)}
      if(entry.token!==current()){const remove=el('button','Убрать с устройства');remove.onclick=()=>forget(entry.token);row.append(remove)}
      host.append(row);
    }
  };
  id('cars').addEventListener('toggle',draw);window.addEventListener('storage',draw);
  id('new-car').onclick=create;return draw;
}

export const pages=[
  ['Страница паспорта с фотографией',['surname','name','documentType','documentNumber','documentDate','documentCountry'],'passport','Приложите разворот паспорта с фотографией'],
  ['Страница с адресом проживания',['address'],'passport','Приложите страницу с регистрацией'],
  ['Сторона техпаспорта с VIN и данными авто',['vin','make','model','manufacture','engine'],'vehicle','Приложите сторону техпаспорта с данными автомобиля'],
  ['Страница договора с итоговой ценой и валютой',['price','currency'],'invoice','Приложите страницу договора или инвойса с итоговой суммой']
];
const shortNames={surname:'фамилия',name:'имя',documentType:'вид документа',documentNumber:'серия и номер',
  documentDate:'дата выдачи',documentCountry:'страна выдачи',address:'адрес проживания',
  vin:'VIN',make:'марка',model:'модель',manufacture:'дата изготовления',engine:'объём двигателя',
  price:'итоговая цена',currency:'валюта покупки'};
export function pageHints(data){
  const hints={passport:[],vehicle:[],invoice:[]};
  pages.forEach(([,keys,kind,action])=>{
    const missing=keys.filter(k=>!has(data,k));
    if(!missing.length)return;
    const names=missing.map(k=>shortNames[k]);
    let message=action+'. '+(names.length===1?'Нужно заполнить поле «'+names[0]+'».':'Не заполнены поля «'+names.join('», «')+'».');
    if(kind==='vehicle'&&missing.length===1&&missing[0]==='engine'){
      message='Нужен объём двигателя в см³. Проверьте оборот техпаспорта и приложите сторону с этим значением или техническое заключение.';
    }else if(kind==='vehicle'&&missing.length<keys.length){
      message+=' Проверьте также оборот техпаспорта.';
    }
    hints[kind].push(message);
  });
  return hints;
}
export function neededPages(data){
  return pages.filter(([,keys])=>keys.some(k=>!has(data,k))).map(([label,keys])=>({label,missing:keys.filter(k=>!has(data,k)).map(k=>fields.find(f=>f.key===k).label)}));
}
export function pageChecklist(host,data){
  const remaining=neededPages(data);
  const list=el('ul','');
  for(const page of remaining){const item=el('li',page.label);item.append(el('small','Нужны: '+page.missing.join(', ')));list.append(item)}
  host.replaceChildren(remaining.length?list:el('p','Сведения с основных страниц собраны.'));
}

export function finalIssues(data){
  const problems=[];
  if(data.vin&&!/^[A-HJ-NPR-Z0-9]{17}$/i.test(data.vin))problems.push(['vin','Сверьте VIN: требуются 17 букв и цифр без I, O и Q.']);
  if(data.documentDate&&data.signedDate&&data.documentDate>data.signedDate)problems.push(['documentDate','Дата выдачи паспорта позже даты декларации. Проверьте обе даты.']);
  if(data.manufacture&&data.signedDate){
    const match=/^(\d{2})\.(\d{2})\.(\d{4})$/.exec(data.manufacture.trim());
    const built=match?[match[3],match[2],match[1]].join('-'):data.manufacture.trim();
    if(/^\d{4}-\d{2}-\d{2}$/.test(built)&&(!Number.isFinite(Date.parse(built))||new Date(built).toISOString().slice(0,10)!==built))problems.push(['manufacture','Такой календарной даты изготовления не существует. Сверьте её с документом.']);
    else if((/^\d{4}(-\d{2}-\d{2})?$/.test(built))&&built>data.signedDate)problems.push(['manufacture','Дата изготовления автомобиля позже даты декларации.']);
  }
  for(const [key,valid,msg] of [
    ['price',n=>Number.isFinite(n)&&n>0,'Проверьте стоимость автомобиля. Она должна быть больше нуля.'],
    ['engine',n=>Number.isInteger(n)&&n>=0,'Объём двигателя указывается целым числом в см³.'],
    ['children',n=>Number.isInteger(n)&&n>=0,'Укажите число детей целым неотрицательным числом.']
  ])if(has(data,key)&&!valid(Number(data[key])))problems.push([key,msg]);
  return problems;
}
export function declarationProgress(data,review=''){
  const errors=new Map(finalIssues(data));
  const actions=[];
  if(review)actions.push({key:'review',text:review});
  for(const [key,text] of errors)actions.push({key,text});
  for(const field of required){
    if(!has(data,field.key)&&!errors.has(field.key)){
      actions.push({key:field.key,text:'Заполнить поле «'+field.label+'»'});
    }
  }
  const valid=required.filter(f=>has(data,f.key)&&!errors.has(f.key)).length;
  const percent=Math.round(100*valid/(valid+actions.length));
  return {actions,percent,valid,total:required.length};
}
export function finishPanel(data,focus){
  const host=el('section','');host.className='finish-panel wide';
  const issues=finalIssues(data),empty=required.filter(f=>!has(data,f.key));
  host.append(el('h3',issues.length||empty.length?'Перед скачиванием':'Бланк готов к скачиванию'));
  for(const [key,text] of [...issues,...empty.map(f=>[f.key,'Заполнить: '+f.label])]){
    const button=el('button',text);button.onclick=()=>focus(key);host.append(button);
  }
  const print=el('details',''),sign=el('details','');print.append(el('summary','Как распечатать'),el('p','Откройте скачанный PDF. Выберите A4, обе страницы, двустороннюю печать и переворот по длинной стороне.'));
  const sample=el('img','');sample.src='signature-guide.png';sample.alt='Фрагмент второй страницы. Зелёной рамкой отмечена строка подписи сразу справа от даты.';
  sign.append(el('summary','Где подписать'),el('p','На обороте, над разделом «Для служебных отметок», поставьте подпись на линии справа от даты.'),sample);
  host.append(el('p','После печати отметьте способ перемещения в графе 2 на первой странице. Выберите 2.1 для сопровождаемого багажа, 2.2 для несопровождаемого или 2.3 для доставки перевозчиком без вашего въезда.'));
  host.append(print,sign);return host;
}

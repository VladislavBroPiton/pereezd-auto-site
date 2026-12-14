import {recyclingAmount} from './customs.js';
import {fields} from './form.js';
import {parseDocument} from './scan/parse.js';
import {journal} from './draft-actions.js';
const extra={
 _post:'Название таможенного поста',_code:'Код поста (8 цифр)',_inn:'ИНН физического лица',_issuer:'Кем выдан паспорт',_foreign:'Сведения при отсутствии налогового учёта в РФ',
 _crossing:'Дата пересечения границы',_category:'Категория ТС',_motorId:'Модель и номер двигателя',_fuel:'Тип двигателя по документу',_mass:'Максимальная масса, кг',_pts:'ПТС или ЭПТС при наличии',_tpo:'Номер ТПО при наличии',
 _expert:'Номер технического заключения',_contract:'Номер договора',_order:'Номер платёжного поручения ЕЛС',_orderDate:'Дата платежа ЕЛС',_paid:'Сумма пополнения ЕЛС, ₽',_utilOrder:'Номер платежа по утильсбору',_utilPaid:'Сумма платежа по утильсбору, ₽'
};
const labels={...Object.fromEntries(fields.map(f=>[f.key,f.label])),...extra,_powerKw:'Мощность, кВт'};
const node=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el};
const button=(title,fn)=>{const el=node('button',title);el.type='button';el.onclick=fn;return el};
const dates=new Set(['_orderDate','_crossing','documentDate']);
function toISO(s){return s.replace(/^(\d\d)\.(\d\d)\.(\d{4})$/,'$3-$2-$1')}
export function extract(text){
  const t=text.replace(/\s+/g,' '),out={};
  const match=(key,re)=>{const v=t.match(re)?.[1]?.trim();if(v)out[key]=dates.has(key)?toISO(v):v};
  const bank=/плат[её]жное поручение|подтверждение платежа|сумма платежа/iu.test(t);
  const expert=/заключение экспертизы|технических характеристик|максимальная масса/iu.test(t);
  const inn=/реестра налогоплательщиков|сведения об инн|^ИНН[ :]+[0-9]{12}/iu.test(t);
  const contract=/купли.продажи|договор\s*№|покупатель|invoice|цене:\s*[\d .]+(?:USD|EUR|RUB)|паспорт\s+\d{2}\s?\d{2}\s?\d{6}/iu.test(t);
  if(bank){
    match('_order',/плат[её]жное поручение\s*№\s*([\d/-]+)/iu);
    match('_orderDate',/плат[её]жное поручение\s*№\s*[\d/-]+\s+от\s+(\d{4}-\d\d-\d\d|\d\d\.\d\d\.\d{4})/iu);
    match('_paid',/([\d ]+[,.]\d{2})\s*(?:₽|руб\.?)?\s*Сумма платежа/iu);
    if(out._paid)out._paid=out._paid.replaceAll(' ','').replace(',','.');
    return {title:'Банковская справка',out};
  }
  if(inn){
    match('_inn',/(?:^|\D)(\d{12})(?!\d)/);
    return {title:'Выписка ИНН',out};
  }
  if(!expert){
    const type=contract&&!/passport|дата выдачи|P</iu.test(t)?'invoice':/паспорт|passport|P</iu.test(t)?'passport':'vehicle';
    const parsed=parseDocument(text,type);
    for(const c of parsed.candidates)if(labels[c.key]&&parsed.candidates.filter(x=>x.key===c.key).length===1)out[c.key]=c.value;
  }
  match('vin',/\b([A-HJ-NPR-Z0-9]{17})\b/);
  if(expert){
    match('_expert',/№\s*(\d[\d/-]*)/);
    match('manufacture',/дата изготовления (?:ТС\s*)?[:.]?\s*(\d\d\.\d\d\.\d{4})/iu);
    match('engine',/рабочий объ[её]м[ ,:]*куб\.?\s*см\.?\s*[:.]?\s*(\d{3,5})/iu);
    match('_powerKw',/(?:\(|^|\s)(\d(?:[ ]?\d){0,3}(?:[.,]\d+)?)\s*кВт/iu);
    if(out._powerKw)out._powerKw=out._powerKw.replaceAll(' ','').replace(',','.');
    match('_mass',/максимальная масса[ ,:]*кг\.?\s*(\d{3,5})/iu);
    match('_fuel',/тип двигателя\s*[:.]?\s*([а-яё-]+)/iu);
    match('_category',/категория ТС по КВТ ЕЭК ООН\s*([A-ZА-Я]\d(?: ?G)?)/iu);
    if(out._category)out._category=out._category.replace(' ','').replace('М','M');
    match('_motorId',/модель,?\s*№ двигателя\s*(.{2,65}?)\s*(?:9\.|шасси)/iu);
    match('body',/кузов \(кабина, прицеп\) №\s*([A-Z0-9]{5,20})/iu);
    match('chassis',/шасси \(рама\)\s*(отсутствует|[A-Z0-9]{6,20})/iu);
    const model=t.match(/марка,?\s*модель ТС\s+(\S+)\s+(.+?)\s+(?:3\.|наименование)/iu);
    if(model){out.make=model[1];out.model=model[2]}
  }
  if(contract){
    match('_contract',/договор\s*№\s*([\d/-]+)/iu);
    const price=t.match(/(?:по )?цене[: ]+([\d .,]+?)\s*(USD|EUR|RUB)\b/iu);
    if(price){
      const literal=price[1].replace(/\s/g,'').replace(/[.,](?=\d{3}$)/,'').replace(',','.');
      if(/^\d+(?:\.\d{1,2})?$/.test(literal)&&Number(literal)>0){
        out.price=literal;out.currency={USD:'Доллар США',EUR:'Евро',RUB:'Российский рубль'}[price[2].toUpperCase()];
      }
    }
    match('documentNumber',/паспорт\s*(?:РФ)?\s*№?\s*(\d\d\s?\d\d\s?\d{6})/iu);
  }
  return {title:expert?'Техническое заключение':contract?'Договор или инвойс':'Личный документ или сведения об авто',out};
}

export function setupKitImport(getData,save){
  const host=document.querySelector('#kit-import'),input=host.querySelector('input'),status=node('p'),review=node('div');
  status.setAttribute('role','status');
  host.append(status,review);
  input.onchange=async()=>{
    const files=[...input.files];
    if(!files.length)return;
    review.replaceChildren();
    input.disabled=true;
    const groups=new Map(),initial={...getData()};
    try{
      const {readDocument}=await import('./scan/read.js');
      for(const file of files){
        try{
          const text=await readDocument(file,{progress:m=>status.textContent=file.name+' · '+m});
          const {title,out}=extract(text);
          const isBank=title==='Банковская справка';
          review.append(node('p',file.name+' · '+title+' · найдено полей: '+Object.keys(out).length));
          if(isBank){
            const role=node('select');
            role.add(new Option('Укажите назначение платежа',''));
            role.add(new Option('Пополнение ЕЛС','els'));
            role.add(new Option('Утилизационный сбор','util'));
            role.setAttribute('aria-label','Назначение · '+file.name);
            review.append(role);
            role.onchange=()=>{
              for(const [k,list] of groups)groups.set(k,list.filter(x=>x.file!==file));
              if(role.value==='els')collect(out,file);
              if(role.value==='util')collect({_utilOrder:out._order,_utilPaid:out._paid},file);
              draw();
            };
          }else collect(out,file);
        }catch(e){review.append(node('p',file.name+' · '+e.message))}
      }
      const choices=node('div');review.append(choices);
      function collect(out,file){
        for(const [key,value] of Object.entries(out)){
          if(!value)continue;
          if(!groups.has(key))groups.set(key,[]);
          groups.get(key).push({file,value});
        }
      }
      function draw(){
        choices.replaceChildren();
        const controls=new Map();
        for(const [key,list] of groups){
          if(!list.length)continue;
          const values=new Set(list.map(x=>x.value));
          const label=node('label',labels[key]),select=node('select');
          select.add(new Option(initial[key]?'Оставить в черновике · '+initial[key]:'Пропустить',''));
          for(const {file,value} of list)select.add(new Option(value+' · '+file.name,value));
          if(values.size===1&&!initial[key])select.selectedIndex=1;
          if(values.size>1||initial[key]&&!values.has(initial[key]))label.prepend(node('strong','Расхождение · '));
          controls.set(key,select);label.append(select);choices.append(label);
        }
        if(!controls.size)return;
        if(groups.has('_order')&&initial._order&&groups.get('_order').some(row=>row.value!==initial._order)){
          choices.prepend(node('strong','Номер платежа ЕЛС отличается от указанного в черновике. Сверьте номер и дату.'));
        }
        choices.append(button('Подтвердить выбранные данные',()=>{
          const patch={};
          for(const [key,select] of controls){
            if(!select.value)continue;
            if(getData()[key]!==initial[key]){status.textContent='Черновик изменился. Повторите сверку.';return}
            patch[key]=select.value;
          }
          const vins=groups.get('vin')||[];
          const target=patch.vin||initial.vin;
          if(vins.some(x=>x.value!==target)){
            status.textContent='VIN различаются. Загрузите документы одного автомобиля отдельно.';return;
          }
          if(!Object.keys(patch).length){status.textContent='Выберите значения для переноса.';return}
          if(Boolean(patch.price)!==Boolean(patch.currency)&&groups.has('price')&&groups.has('currency')&&
              (patch.price&&!initial.currency||patch.currency&&!initial.price)){
            status.textContent='Подтвердите стоимость и валюту вместе.';return;
          }
          for(const keys of [['price','currency'],['_order','_orderDate','_paid'],['_utilOrder','_utilPaid']]){
            const chosen=keys.filter(k=>patch[k]);
            if(!chosen.length)continue;
            const source=groups.get(chosen[0])[controls.get(chosen[0]).selectedIndex-1].file;
            for(const k of keys){
              const value=groups.get(k)?.find(x=>x.file===source)?.value;
              if((value&&value!==(patch[k]||initial[k]))||(patch[k]&&!value)){
                status.textContent='Выберите связанные реквизиты из одного документа.';return;
              }
            }
          }
          save(patch);review.replaceChildren();status.textContent='Подтверждено полей: '+Object.keys(patch).length;
        }));
      }
      draw();status.textContent='Сверьте значения с оригиналами. Для справок укажите назначение платежа.';
    }catch(e){status.textContent=e.message}
    finally{input.disabled=false;input.value=''}
  };
}
function download(bytes,name){
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
  const link=node('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export function kitPanel(getData,changed){
  const panel=node('section');panel.className='journey wide kit';panel.id='kit-panel';
  panel.append(node('h3','Комплект для таможни'),node('p','Заполните недостающие реквизиты. Название поста укажите без слов «таможенный пост». Дата заявлений и расчёта берётся из раздела «Поездка».'));
  const grid=node('div');grid.className='kit-grid';
  const warning=node('p'),status=node('p');status.setAttribute('role','status');
  function check(){
    const d=getData();
    warning.textContent=d._order&&d._order===d._utilOrder?'Один номер указан для двух платежей. Проверьте назначение и реквизиты.':'';
    if(d._utilPaid){
      try{
        const sum=recyclingAmount(d,d.signedDate);
        const paid=Number(d._utilPaid.replace(',','.'));
        if(sum&&paid!==sum)warning.textContent+=' По справке указано '+d._utilPaid+' ₽, по расчёту '+sum+' ₽. Проверьте сумму и назначение платежа.';
      }catch(e){warning.textContent=e.message}
    }
  }
  for(const [key,text] of Object.entries(extra)){
    const label=node('label',text),input=node('input');
    input.type=dates.has(key)?'date':'text';input.id='kit'+key;input.maxLength=160;
    input.value=getData()[key]||'';
    input.oninput=()=>{getData()[key]=input.value;changed();check()};
    label.append(input);grid.append(label);
  }
  panel.append(grid,node('h4','Какие копии приложите самостоятельно?'));
  for(const [key,text] of Object.entries({passport:'Паспорт',inn:'Выписка ИНН',contract:'Договор',expert:'Техническое заключение',bank:'Платёж на ЕЛС',util:'Платёж по утильсбору'})){
    const label=node('label',text),input=node('input'),field='_attach_'+key;
    label.className='kit-check';input.type='checkbox';input.checked=getData()[field]==='yes';
    input.onchange=()=>{getData()[field]=input.checked?'yes':'';changed()};
    label.prepend(input);panel.append(label);
  }
  panel.addEventListener('refresh-payment',check);
  check();
  panel.append(warning,node('p','Проверьте реквизиты и требования вашего поста. После печати заполните графу 2 декларации и подпишите документы. В архив входят только сформированные файлы.'));
  const actions=node('div');actions.className='kit-actions';
  const output=async index=>{
    const snapshot={...getData()};
    status.textContent='Формируем документы…';
    try{
      const {names,buildFile,archive}=await import('./kit-files.js');
      if(index===null){
        const files=await Promise.all(names.map((_,i)=>buildFile(i,snapshot)));
        download(archive(files),'Комплект для таможни.zip');
      }else download(await buildFile(index,snapshot),names[index]);
      status.textContent='Файлы подготовлены для скачивания.';
    }catch(e){status.textContent=e.message}
  };
  const all=button('Сформировать все документы',()=>output(null));all.className='primary';
  const details=node('details');details.append(node('summary','Скачать по отдельности'));
  for(const [i,title] of ['Декларация · PDF','Расчёт утильсбора · Excel','Списание утильсбора · Word','Списание с ЕЛС · Word','Уведомление · Word','Опись · Word'].entries())actions.append(button(title,()=>output(i)));
  details.append(actions);panel.append(all,status,details);
  return panel;
}

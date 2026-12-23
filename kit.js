import {recyclingAmount} from './customs.js';
import {pageHints} from './journey.js';
import {fields} from './form.js';
import {parseDocument} from './scan/parse.js';
import {journal} from './draft-actions.js';
export const extra={
 _post:'Название таможенного поста',_code:'Код поста (8 цифр)',_inn:'ИНН физического лица',_issuer:'Кем выдан паспорт',_foreign:'Сведения при отсутствии налогового учёта в РФ',
 _crossing:'Дата пересечения границы',_category:'Категория ТС',_motorId:'Модель и номер двигателя',_fuel:'Тип двигателя по документу',_mass:'Максимальная масса, кг',_pts:'ПТС или ЭПТС при наличии',_tpo:'Номер ТПО при наличии',
 _expert:'Номер технического заключения',_contract:'Номер договора',_order:'Номер платёжного поручения ЕЛС',_orderDate:'Дата платежа ЕЛС',_paid:'Сумма пополнения ЕЛС, ₽',_utilOrder:'Номер платежа по утильсбору',_utilPaid:'Сумма платежа по утильсбору, ₽'
};
export const labels={...Object.fromEntries(fields.map(f=>[f.key,f.label])),...extra,_powerKw:'Мощность, кВт'};
const node=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el};
const button=(title,fn)=>{const el=node('button',title);el.type='button';el.onclick=fn;return el};
const dates=new Set(['_orderDate','_crossing','documentDate']);
function toISO(s){return s.replace(/^(\d\d)\.(\d\d)\.(\d{4})$/,'$3-$2-$1')}
function uniqueMatch(text,pattern){
  const found=new Set(Array.from(text.matchAll(pattern),m=>m[1].trim()));
  return found.size===1?[...found][0]:'';
}
function readPersonalDetails(text,out){
  const name=uniqueMatch(text,/^(?:ФИО(?: покупателя)?|Покупатель|Собственник(?: \(владелец\))?)[ \t]*[:—-][ \t]*([А-ЯЁ-]+[ \t]+[А-ЯЁ-]+(?:[ \t]+[А-ЯЁ-]+)?)\s*$/gimu);
  if(name){
    const [surname,first,patronymic]=name.split(/\s+/);
    out.surname ||= surname;
    out.name ||= first;
    if(patronymic)out.patronymic ||= patronymic;
  }
  if(/паспорт\s*(?:гражданина\s+)?(?:РФ|Российской Федерации)|Российская Федерация\s+Паспорт/iu.test(text)){
    out.documentCountry ||= 'Россия';
    out.documentType ||= 'Паспорт';
  }
  const lines=[
    ['documentNumber',/^(?:серия и номер(?: паспорта)?|паспорт(?: РФ)?)\s*[:№ ]*\s*(\d{2} *\d{2} *\d{6})(?=\s|,|$)/gimu],
    ['documentDate',/^(?:дата выдачи(?: паспорта)?|паспорт выдан)\s*[: ]*(\d\d\.\d\d\.\d{4})/gimu],
    ['_issuer',/^(?:кем выдан|паспорт выдан|орган выдачи)\s*[: ]+([А-ЯЁ][^\n]{3,145})$/gimu],
    ['address',/^(?:адрес регистрации|место жительства|зарегистрирован[а]? по адресу|адрес покупателя)\s*[: ]+([^\n]{5,180})$/gimu],
    ['_inn',/^ИНН(?: физического лица| покупателя)?\s*[: ]+(\d{12})\s*$/gimu]
  ];
  for(const [key,re] of lines){
    const value=uniqueMatch(text,re);
    if(value&&!out[key]){
      if(key==='documentDate'){
        const iso=toISO(value);
        if(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().slice(0,10)===iso)out[key]=iso;
      }else out[key]=value;
    }
  }
}


// A passenger declaration is supporting evidence, not proof of identity.
export function declaration(text){
  const t=text.replace(/[ \t]+/g,' ').trim(),out={};
  const front=/пассажирская таможенная декларация/iu.test(t)&&/сведения о декларанте/iu.test(t);
  const back=/номер кузова/iu.test(t)&&/номер шасси/iu.test(t)&&/прицеп/iu.test(t)&&/стоимость/iu.test(t);
  if(!front&&!back)return null;
  if(front){
    const passport=t.match(/^Паспорт гражданина [А-ЯA-Z]{2}, Россия, (\d{2}) ?(\d{2}) (\d{6}), (\d\d\.\d\d\.\d{4}) *$/imu);
    if(passport){
      const [,a,b,n,date]=passport;
      Object.assign(out,{documentType:'Паспорт',documentCountry:'Россия',documentNumber:a+b+' '+n,documentDate:toISO(date)});
      const name=t.slice(0,passport.index).trim().replace(/\s*\(фамилия\) \(имя\) \(отчество\)$/iu,'').split('\n').at(-1).trim();
      const parts=name.match(/^([А-ЯЁ-]{2,}) ([А-ЯЁ-]{2,})(?: ([А-ЯЁ-]{2,}))?$/iu);
      if(parts)[,out.surname,out.name,out.patronymic]=parts;
      out.address=t.match(/^Россия, [^\n]{4,150}, (?:ул\.|улица) [^\n]{2,110}/imu)?.[0].trim();
    }
  }
  if(back){
    const rows=[...t.matchAll(/^([\p{L}\d-]+) (.+?) ([A-Z\d-]+), ([А-ЯЁа-яё -]+) ([A-Z\d]{17}) (\d{3,5})[ _]*$/gimu)];
    if(rows.length>1)return {out:{},vins:rows.map(m=>m[5])};
    if(rows.length){
      const [,make,model,plate,registration,raw,engine]=rows[0];
      const vin=raw.toUpperCase().replace(/O/g,'0');
      if(/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)){
        Object.assign(out,{make,model,registration,vin,engine});
        out.plate=registration==='Грузия'?plate.replace(/^([A-Z]{2})([O0-9]{3})([A-Z]{2})$/,(_,a,n,b)=>a+n.replace(/O/g,'0')+b):plate;
        const cost=t.match(/^(\d\d\.\d\d\.\d{4}) (\d[\d ]*(?:[.,]\d{1,2})?) (USD|EUR|RUB) *$/mu);
        if(cost)Object.assign(out,{manufacture:cost[1],price:cost[2].replace(/ /g,'').replace(',','.'),currency:{USD:'Доллар США',EUR:'Евро',RUB:'Российский рубль'}[cost[3]]});
      }
    }
  }
  return {title:'Пассажирская таможенная декларация',out};
}
export function extract(text){
  const t=text.replace(/\s+/g,' '),out={};
  const match=(key,re)=>{const v=t.match(re)?.[1]?.trim();if(v)out[key]=dates.has(key)?toISO(v):v};
  const bank=/плат[её]жное поручение|подтверждение платежа|сумма платежа/iu.test(t);
  const expert=/заключение экспертизы|технических характеристик|максимальная масса/iu.test(t);
  const inn=/реестра налогоплательщиков|сведения об инн|^ИНН[ :]+[0-9]{12}/iu.test(t);
  const contract=/купли.продажи|договор\s*№|покупатель|invoice|цене:\s*[\d .]+(?:USD|EUR|RUB)/iu.test(t);
  if(bank){
    match('_order',/плат[её]жное поручение\s*№\s*([\d/-]+)/iu);
    match('_orderDate',/плат[её]жное поручение\s*№\s*[\d/-]+\s+от\s+(\d{4}-\d\d-\d\d|\d\d\.\d\d\.\d{4})/iu);
    match('_paid',/([\d ]+[,.]\d{2})\s*(?:₽|руб\.?)?\s*Сумма платежа/iu);
    if(out._paid)out._paid=out._paid.replaceAll(' ','').replace(',','.');
    if(!out._paid)match('_paid',/сумма платежа\s*[: ]+(\d[\d ]*[,.]\d{2})/iu);
    if(out._paid)out._paid=out._paid.replaceAll(' ','').replace(',','.');
    const util=/утилизационн[а-я]+ сбор|утильсбор/iu.test(t);
    const els=/пополнение (?:ЕЛС|единого лицевого сч[её]та)|авансовые платежи/iu.test(t);
    return {title:'Банковская справка',out,role:util===els?'':util?'util':'els'};
  }
  if(inn){
    readPersonalDetails(text,out);
    const identity=text.match(/^\s*\d+[. ]+\s*Фамилия,\s*имя,\s*отчество\s*\d?\s{2,}([А-ЯЁ-]{2,}) +([А-ЯЁ-]{2,}) +([А-ЯЁ-]{2,})\s*$/imu);
    if(identity)[,out.surname,out.name,out.patronymic]=identity;
    out._inn ||= uniqueMatch(t,/ИНН(?: физического лица| покупателя)?\s*[: ]+(\d{12})(?!\d)/giu);
    if(!out._inn)delete out._inn;
    return {title:'Выписка ИНН',out};
  }
  if(!expert){
    const type=contract?'invoice':/паспорт(?! транспортного)|passport|P<|адрес регистрации|место жительства|фамилия|surname|дата выдачи паспорта/iu.test(t)?'passport':'vehicle';
    const parsed=parseDocument(text,type);
    for(const c of parsed.candidates)if(labels[c.key]&&parsed.candidates.filter(x=>x.key===c.key).length===1)out[c.key]=c.value;
  }
  if(!contract||/покупатель\s*[:—-]/iu.test(t)){
    const personal=contract?text.split(/покупатель\s*[:—-]\s*/iu).at(-1).split(/продавец/iu)[0]:text;
    readPersonalDetails(contract?'Покупатель: '+personal:personal,out);
  }
  const vins=[...new Set(t.toUpperCase().match(/\b[A-HJ-NPR-Z0-9]{17}\b/g)||[])];
  if(vins.length>1)return {title:'Разные VIN на странице. Разделите документы',out:{},vins};
  if(vins.length)out.vin=vins[0];
  const post=t.match(/(?:таможенный пост|таможенный орган)\s*[: ]+«?([А-ЯЁа-яё -]{3,55}?)»?\s*[,№( ]+\s*(?:код\s*[: ]*)?(\d{8})(?!\d)/iu);
  if(post){out._post=post[1].trim();out._code=post[2]}
  match('_crossing',/дата пересечения (?:государственной )?границы(?: РФ)?\s*[: ]+(\d\d\.\d\d\.\d{4}|\d{4}-\d\d-\d\d)/iu);
  match('_pts',/(?:ЭПТС|электронный паспорт транспортного средства)\s*[:№ ]+(\d{15})(?!\d)/iu);
  match('_tpo',/(?:№ ТПО|ТПО №|номер ТПО)\s*[: ]*([\d/-]{6,45})/iu);
  match('_powerKw',/(?:мощность двигателя|мощность|power)\s*[: ]+(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:кВт|kW)/iu);
  if(out._powerKw)out._powerKw=out._powerKw.replace(',','.');
  if(expert){
    // PDF text layers may split a reference into multiple glyph runs.
    const ref=text.match(/^[ \t]*№[ \t]*(\d(?:[ \t]*[\d/-]){0,29})[ \t]+(?=\d{1,2}\s*\.\s*\d{1,2}\s*\.\s*\d{4})/mu);
    if(ref)out._expert=ref[1].replace(/[ \t]/g,'');
    else match('_expert',/№\s*(\d[\d/-]*)/);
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
    const brand=text.match(/(?:транспортное\s+средство|автомобиль)\s+марки\s*["«“]?\s*([A-Z]{2,15})\s+[^,\n]{1,60},\s*(?:19|20)\d{2}\s+года/iu);
    if(brand)out.make ||= brand[1];
    match('_contract',/договор\s*№\s*([\d/-]+)/iu);
    const price=t.match(/(?:по )?цене[: ]+([\d .,]+?)\s*(USD|EUR|RUB)\b/iu);
    if(price){
      const literal=price[1].replace(/\s/g,'').replace(/[.,](?=\d{3}$)/,'').replace(',','.');
      if(/^\d+(?:\.\d{1,2})?$/.test(literal)&&Number(literal)>0){
        out.price=literal;out.currency={USD:'Доллар США',EUR:'Евро',RUB:'Российский рубль'}[price[2].toUpperCase()];
      }
    }

  }
  return {title:expert?'Техническое заключение':contract?'Договор или инвойс':'Личный документ или сведения об авто',out};
}

const guideFields={
  inn:['_inn'],expert:['_expert','_mass','_powerKw'],
  bank:['_order','_paid','_utilOrder','_utilPaid']
};
export const kindNames={docx:'Документ Word',xlsx:'Таблица Excel',xls:'Таблица Excel',ptd:'Пассажирская таможенная декларация',passport:'Паспорт',vehicle:'Документ на авто',invoice:'Договор или инвойс',expert:'Заключение',inn:'Выписка ИНН',bank:'Платёжная справка'};
export function comparable(key,value){
  let s=String(value).normalize('NFC').trim().replace(/\s+/g,' ').toUpperCase();
  if(['documentNumber','vin','_inn'].includes(key))s=s.replace(/\s/g,'');
  if(['surname','name','patronymic','buyer'].includes(key))s=s.replace(/Ё/g,'Е');
  if(['documentDate','manufacture'].includes(key))s=toISO(s);
  if(['price','engine'].includes(key)&&/^\d+(?:[.,]\d+)?$/.test(s))s=s.replace(',','.').replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
  if(key==='buyer')s=s.split(' ').sort().join(' ');
  return s;
}
const pendingDocs=new Set();
export function refreshGuide(data){
  const progress=document.getElementById('guide-progress');
  if(!progress)return;
  const hints=pageHints(data);
  const remaining=document.getElementById('remaining-pages');
  if(remaining){
    const messages=Object.values(hints).flat();
    remaining.hidden=!messages.length;
    remaining.replaceChildren(...messages.map(text=>node('li',text)));
  }
  let done=0;
  for(const btn of document.querySelectorAll('#upload-guide [data-doc]')){
    const kind=btn.dataset.doc,keys=guideFields[kind];
    const main=Object.hasOwn(hints,kind);
    const imported=Object.keys(data).some(key=>{
      if(!data[key])return false;
      if(data['_guide_'+key]===kind)return true;
      const raw=data['_source_'+key];
      if(!raw)return false;
      try{return JSON.parse(raw)?.kind===kind}catch{return false}
    });
    const filled=main?!hints[kind].length:keys.every(key=>data[key]?.trim());
    const state=pendingDocs.has(kind)?'review':main&&!filled&&imported?'partial':imported?'done':filled?'filled':'add';
    if(main){
      const description=btn.parentElement.querySelector('.guide-description');
      description.dataset.initial??=description.textContent;
      const untouched=!imported&&!fields.some(f=>f.required&&data[f.key]?.trim());
      const message=state==='review'?'Проверьте найденные значения. После подтверждения покажем, чего не хватает.':
        filled?'Все основные поля заполнены.':untouched?description.dataset.initial:hints[kind].join(' ');
      if(description.textContent!==message)description.textContent=message;
      description.id='hint-'+kind;
      btn.setAttribute('aria-describedby',description.id);
    }
    const text={partial:'＋ Добавить страницу',review:'Сверить',done:'✓ Распознано',filled:'Данные введены',add:main?'＋ Загрузить':'＋ Добавить'}[state];
    if(main&&filled)done++;
    btn.hidden=false;btn.dataset.state=state;
    if(btn.textContent!==text)btn.textContent=text;
    const title=btn.closest('li').querySelector('strong')?.textContent||btn.parentElement.firstChild.textContent;
    btn.setAttribute('aria-label',title+' — '+text+(state==='done'||state==='filled'?'. Загрузить другой файл':''));
    btn.onclick=()=>{
      if(state!=='review'){document.getElementById('choose-kit').click();return}
      const host=document.getElementById('kit-import');host.open=true;
      const target=host.querySelector('[data-review="'+kind+'"]')||host;
      target.scrollIntoView({block:'center'});target.focus({preventScroll:true});
    };
  }
  const msg='Заполнено разделов — '+done+' из 3. Если данных не хватает, добавьте ещё одну страницу.';
  if(progress.textContent!==msg)progress.textContent=msg;
}

export function setupKitImport(getData,save,today,next,onReview=()=>{}){
  const host=document.querySelector('#kit-import'),input=host.querySelector('input'),status=node('p'),review=node('div');
  status.setAttribute('role','status');
  host.append(status,review);
  const choose=document.getElementById('choose-kit');
  choose.hidden=false;
  choose.disabled=false;
  choose.onclick=()=>{host.open=true;input.click()};
  input.onchange=async()=>{
    const files=[...input.files];
    if(!files.length)return;
    if(pendingDocs.size&&!confirm('Новая загрузка заменит данные, которые ещё не подтверждены. Продолжить?')){
      input.value='';return;
    }
    host.scrollIntoView({block:'start'});
    review.replaceChildren();
    pendingDocs.clear();onReview('');refreshGuide(getData());
    input.disabled=true;choose.disabled=true;
    const groups=new Map(),initial={...getData()};
    try{
      const {readDocument}=await import('./scan/read.js');
      const choices=node('div');
      const selected=new Map(),buyers=[],multipleVins=[];
      const report=node('section');report.className='document-differences';report.hidden=true;
      report.setAttribute('role','alert');review.append(report);
      function addPage(file,text){
        const {title,out,role:detected,vins}=extract(text);
        const kind=title==='Банковская справка'?'bank':title==='Выписка ИНН'?'inn':
          title==='Техническое заключение'?'expert':title==='Договор или инвойс'?'invoice':
          /паспорт(?! транспортного)|passport|P</iu.test(text)||out.documentNumber?'passport':
          out.vin||out.make||out.model?'vehicle':'';
        file={name:file.name,kind};
        if(vins)for(const value of vins)multipleVins.push({value,file});
        if(kind==='invoice'&&!out.surname){
          const buyer=text.match(/^(?:покупатель(?:\s*\(фио\))?|buyer(?:'s)?(?:\s+(?:full\s+)?name)?|მყიდველი)[ \t]*[:–-][ \t]*([^\r\n,;]{3,110})/imu);
          if(buyer)buyers.push({file,value:buyer[1].trim()});
        }
        if(kind==='passport'&&out.surname&&out.name)buyers.push({file,value:[out.surname,out.name,out.patronymic].filter(Boolean).join(' ')});
        if(kind&&Object.keys(out).length)pendingDocs.add(kind);
        review.append(node('p',file.name+' · '+title+' · найдено полей: '+Object.keys(out).length));
        if(title!=='Банковская справка'){collect(out,file);return}
        const role=node('select');
        role.dataset.review='bank';
        role.add(new Option('Укажите назначение платежа',''));
        role.add(new Option('Пополнение ЕЛС','els'));
        role.add(new Option('Утилизационный сбор','util'));
        role.setAttribute('aria-label','Назначение · '+file.name);
        review.append(role);
        function updateBank(){
          for(const [key,list] of groups)groups.set(key,list.filter(x=>x.file!==file));
          if(role.value==='els')collect(out,file);
          if(role.value==='util')collect({_utilOrder:out._order,_utilPaid:out._paid},file);
        }
        role.value=detected;
        updateBank();
        role.onchange=()=>{updateBank();draw()};
      }
      const {checkPhoto}=await import('./photo-quality.js');
      let skipped=0;
      for(const original of files){
        try{
          status.textContent='Проверяем файл «'+original.name+'»…';
          const file=await checkPhoto(original);
          if(!file){skipped++;continue}
          const pages=[];
          const text=await readDocument(file,{pages,progress:m=>status.textContent=file.name+' · '+m});
          if(pages.length>1){
            pages.forEach((page,index)=>addPage({name:file.name+' · стр. '+(index+1)},page));
          }else addPage(file,text);
        }catch(e){review.append(node('p',original.name+' · '+e.message))}
      }
      review.append(choices);
      function collect(out,file){
        for(const [key,value] of Object.entries(out)){
          if(!value)continue;
          if(!groups.has(key))groups.set(key,[]);
          groups.get(key).push({file,value});
        }
      }
      function draw(){
        choices.replaceChildren();
        const controls=new Map(),issues=[];
        const compare=(key,rows)=>{
          if(!rows.length)return;
          const values=[...rows];
          if(initial[key])values.unshift({file:{name:'Сохранённый черновик',kind:initial['_guide_'+key]},value:initial[key]});
          const unique=new Set(values.map(row=>comparable(key,row.value)));
          if(unique.size<2)return;
          const item=node('li'),title=key==='buyer'?'ФИО покупателя':labels[key];
          item.append(node('strong',title));
          for(const row of values){
            const source=[kindNames[row.file.kind],row.file.name].filter(Boolean).join(' · ');
            item.append(node('div',source+' — '+row.value));
          }
          if(controls.has(key))item.append(button('Сверить поле «'+title+'»',()=>controls.get(key).focus()));
          issues.push({key,item,between:new Set(rows.map(row=>comparable(key,row.value))).size>1});
        };
        for(const [key,list] of groups){
          if(!list.length)continue;
          const values=new Set(list.map(x=>comparable(key,x.value)));
          const label=node('label',labels[key]),select=node('select');
          select.dataset.review=list[0].file.kind;
          select.add(new Option(initial[key]?'Оставить в черновике · '+initial[key]:'Пропустить',''));
          for(const {file,value} of list)select.add(new Option(value+' · '+file.name,value));
          if(values.size===1&&!initial[key])select.selectedIndex=1;
          const previous=selected.get(key);
          if(previous){
            const index=list.findIndex(row=>row.file===previous.file&&row.value===previous.value);
            select.selectedIndex=index+1;
          }
          select.onchange=()=>selected.set(key,list[select.selectedIndex-1]||{});
          if(values.size>1||initial[key]&&!values.has(comparable(key,initial[key])))label.prepend(node('strong','Расхождение · '));
          controls.set(key,select);label.append(select);choices.append(label);
        }
        for(const key of ['vin','surname','name','patronymic','documentNumber','documentDate','_inn','make','model','manufacture','engine','price','currency']){
          const rows=groups.get(key)||[];
          compare(key,key==='vin'?rows.concat(multipleVins):rows);
        }
        if(buyers.some(row=>row.file.kind==='invoice')){
          const names=[...buyers];
          if(initial.surname&&initial.name)names.push({file:{name:'Сохранённый черновик'},value:[initial.surname,initial.name,initial.patronymic].filter(Boolean).join(' ')});
          compare('buyer',names);
        }
        report.replaceChildren();report.hidden=!issues.length;
        const blocked=issues.some(i=>i.key==='vin'&&(i.between||initial._guide_vin||initial._source_vin));
        const confirmReview=node('input');confirmReview.type='checkbox';
        const needsReview=issues.length>0;
        if(issues.length){
          const list=node('ul');list.append(...issues.map(i=>i.item));
          report.append(node('h3','Расхождения в данных — '+issues.length),list);
          if(blocked)report.append(node('p','VIN различаются. Загрузите документы одного автомобиля отдельно. Данные не перенесены.'));
          else if(needsReview){
            const label=node('label','Я сверил расхождения с оригиналами и проверил выбранные значения');
            label.className='kit-check';label.prepend(confirmReview);report.append(label);
            choices.onchange=()=>{confirmReview.checked=false};
          }
        }
        const task=blocked?'Проверить разные VIN':needsReview?'Сверить расхождения':controls.size?'Подтвердить данные документов':review.querySelector('select[data-review=bank]')?'Уточнить назначение платежа':'';
        onReview(task);
        if(!controls.size||blocked)return;
        const useToday=node('input');useToday.type='checkbox';useToday.checked=true;
        if(!initial.signedDate){
          const dateLabel=node('label','Дата заполнения — сегодня, '+today().split('-').reverse().join('.'));
          dateLabel.className='kit-check';dateLabel.prepend(useToday);choices.append(dateLabel);
        }
        if(groups.has('_order')&&initial._order&&groups.get('_order').some(row=>row.value!==initial._order)){
          choices.prepend(node('strong','Номер платежа ЕЛС отличается от указанного в черновике. Сверьте номер и дату.'));
        }
        choices.append(button('Подтвердить выбранные данные',()=>{
          if(needsReview&&!confirmReview.checked){
            status.textContent='Сначала сверьте расхождения с оригиналами.';confirmReview.focus();return;
          }
          const patch={};
          for(const [key,select] of controls){
            if(!select.value)continue;
            if(getData()[key]!==initial[key]){status.textContent='Черновик изменился. Повторите сверку.';return}
            patch[key]=select.value;
          }
          const vins=groups.get('vin')||[];
          const target=patch.vin||initial.vin;
          if(vins.some(x=>!target||comparable('vin',x.value)!==comparable('vin',target))){
            status.textContent='VIN различаются. Загрузите документы одного автомобиля отдельно.';return;
          }
          if(!Object.keys(patch).length){status.textContent='Выберите значения для переноса.';return}
          if(Boolean(patch.price)!==Boolean(patch.currency)&&groups.has('price')&&groups.has('currency')&&
              (patch.price&&!initial.currency||patch.currency&&!initial.price)){
            status.textContent='Подтвердите стоимость и валюту вместе.';return;
          }
          for(const keys of [['_post','_code'],['price','currency'],['_order','_orderDate','_paid'],['_utilOrder','_utilPaid']]){
            const chosen=keys.filter(k=>patch[k]);
            if(!chosen.length)continue;
            const source=groups.get(chosen[0])[controls.get(chosen[0]).selectedIndex-1].file;
            for(const k of keys){
              const value=groups.get(k)?.find(x=>x.file===source)?.value;
              if((value&&comparable(k,value)!==comparable(k,patch[k]||initial[k]))||(patch[k]&&!value)){
                status.textContent='Выберите связанные реквизиты из одного документа.';return;
              }
            }
          }
          if(!initial.signedDate&&!getData().signedDate&&useToday.checked)patch.signedDate=today();
          const countImported=Object.keys(patch).length;
          for(const [key,select] of controls){
            if(!select.value)continue;
            const kind=groups.get(key)[select.selectedIndex-1].file.kind;
            if(kind||initial['_guide_'+key])patch['_guide_'+key]=kind;
          }
          pendingDocs.clear();onReview('');
          save(patch);
          review.replaceChildren();
          const count=fields.filter(f=>f.required&&!getData()[f.key]?.trim()).length;
          status.textContent='Подтверждено полей: '+countImported+'.';
          const remaining=node('ul');remaining.id='remaining-pages';
          review.append(remaining);
          refreshGuide(getData());
          review.append(button(count?'Заполнить оставшиеся поля · '+count:'К проверке данных',next));
        }));
      }
      if(skipped===files.length){status.textContent='Снимки пропущены. Выберите другие файлы.';return}
      draw();refreshGuide(getData());
      if(review.querySelector('select')||!report.hidden){
        review.append(button('Отменить эту загрузку',()=>{
          pendingDocs.clear();review.replaceChildren();onReview('');refreshGuide(getData());
          status.textContent='Загрузка отменена. Данные в декларации сохранены без изменений.';
        }));
      }
      const message=report.hidden?'Сверьте значения с оригиналами. Проверьте назначение платежа, если загрузили справку.':'Проверьте расхождения перед переносом данных.';
      status.textContent=(skipped?'Пропущено снимков — '+skipped+'. ':'')+message;
    }catch(e){status.textContent=e.message}
    finally{input.disabled=false;choose.disabled=false;input.value=''}
  };
}
function download(bytes,name){
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
  const link=node('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export function kitPanel(getData,changed,upload){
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
  const headings={_post:'Пост и сведения о декларанте',_crossing:'Ввоз и характеристики автомобиля',_expert:'Документы и платежи'};
  for(const [key,text] of Object.entries(extra)){
    if(headings[key])grid.append(node('h4',headings[key]));
    const label=node('label',text),input=node('input');
    input.type=dates.has(key)?'date':'text';input.id='kit'+key;input.maxLength=160;
    input.value=getData()[key]||'';
    input.oninput=()=>{getData()[key]=input.value;if(getData()['_guide_'+key])getData()['_guide_'+key]='';changed();check()};
    label.append(input);grid.append(label);
  }
  if(upload){
    panel.querySelector('p').textContent='Реквизиты заполняются по документам. Если чего-то не хватает, добавьте документ с нужными сведениями.';
    for(const input of grid.querySelectorAll('input')){
      const value=node('span',input.value||'Нет в документах');
      if(!input.value)value.className='absent';
      input.replaceWith(value);
    }
    panel.append(button('Добавить подтверждающие документы',upload));
  }
  if(upload){
    const details=node('details');
    details.className='kit-records';
    const total=grid.querySelectorAll('label').length;
    const present=total-grid.querySelectorAll('.absent').length;
    details.append(node('summary','Реквизиты из документов · '+present+' из '+total),grid);
    panel.append(details);
  }else panel.append(grid);
  panel.append(node('h4','Какие копии приложите самостоятельно?'));
  const copies=node('div');copies.className='copy-list';panel.append(copies);
  for(const [key,text] of Object.entries({passport:'Паспорт',inn:'Выписка ИНН',contract:'Договор',expert:'Техническое заключение',bank:'Платёж на ЕЛС',util:'Платёж по утильсбору'})){
    const label=node('label',text),input=node('input'),field='_attach_'+key;
    label.className='kit-check';input.type='checkbox';input.checked=getData()[field]==='yes';
    input.onchange=()=>{getData()[field]=input.checked?'yes':'';changed()};
    label.prepend(input);copies.append(label);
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
    }catch(e){status.textContent=upload?e.message.replace('Заполните поле','В документах не найдено поле'):e.message}
  };
  const all=button('Сформировать все документы',()=>output(null));all.className='primary';
  const details=node('details');details.append(node('summary','Скачать по отдельности'));
  for(const [i,title] of ['Декларация · PDF','Расчёт утильсбора · Excel','Списание утильсбора · Word','Списание с ЕЛС · Word','Уведомление · Word','Опись · Word'].entries())actions.append(button(title,()=>output(i)));
  details.append(actions);panel.append(all,status,details);
  return panel;
}

// Extract proposals only. The caller must display their source and obtain confirmation.
const passportLabels = {
  surname: ['фамилия', 'surname', 'family name', 'last name', 'გვარი'],
  name: ['имя', 'given names?', 'first names?', 'სახელი'],
  patronymic: ['отчество', 'patronymic', 'მამის სახელი'],
  documentNumber: ['серия и номер паспорта', 'номер паспорта', 'паспорт №', 'passport (?:number|no\\.?|#)', 'document (?:number|no\\.?)', 'პასპორტის ნომერი'],
  documentDate: ['дата выдачи', 'date of issue', 'issue date', 'გაცემის თარიღი'],
  documentCountry: ['страна выдачи', 'country of issue', 'issuing (?:country|state)', 'გამცემი ქვეყანა'],
  address: ['постоянный адрес', 'адрес регистрации', 'адрес', 'permanent address', 'residential address', 'address', 'მუდმივი მისამართი', 'მისამართი'],
  temporaryAddress: ['адрес пребывания', 'temporary address', 'დროებითი მისამართი'],
};
const vehicleLabels = {
  make: ['марка', 'make', 'brand', 'მარკა'],
  model: ['модель', 'model', 'მოდელი'],
  vin: ['идентификационный номер(?: \\(vin\\))?', 'vin(?: (?:number|no\\.?))?', 'vehicle identification number', 'საიდენტიფიკაციო ნომერი'],
  plate: ['регистрационный (?:знак|номер)', 'госномер', 'гос\\. номер', 'licen[cs]e plate(?: number)?', 'registration (?:number|no\\.?)', 'სარეგისტრაციო ნომერი', 'სახელმწიფო ნომერი'],
  registration: ['страна регистрации', 'country of registration', 'registration country', 'რეგისტრაციის ქვეყანა'],
  engine: ['(?:рабочий )?объ[её]м двигателя', 'engine (?:capacity|displacement|size)', 'displacement', 'ძრავის (?:მუშა )?მოცულობა'],
  body: ['номер кузова', 'body (?:number|no\\.?)', 'ძარის ნომერი'],
  chassis: ['номер шасси', 'chassis (?:number|no\\.?)', 'შასის ნომერი'],
  manufacture: ['(?:дата|год) (?:изготовления|производства|выпуска)', '(?:date|year) of manufacture', '(?:manufacture|manufacturing|production) (?:date|year)', 'წარმოების (?:წელი|თარიღი)', 'გამოშვების (?:წელი|თარიღი)'],
};
const amountLabels = ['итого(?: к оплате)?', 'к оплате', 'цена автомобиля', 'стоимость автомобиля', 'цена', 'стоимость', 'grand total', 'invoice total', 'total(?: amount| price| due)?', 'purchase price', 'sale price', 'price', 'სულ გადასახდელი', 'ჯამი', 'ღირებულება', 'ფასი'];
const currencyLabels = ['валюта(?: платежа)?', 'currency', 'ვალუტა'];
const currencies = [
  ['Доллар США', /(?:\bUSD\b|US\$|доллар(?:а|ов|ы)? США)/iu],
  ['Евро', /(?:\bEUR\b|€|евро)/iu],
  ['Российский рубль', /(?:\bRUB\b|₽|российски[йех] рубл[ьяей]+)/iu],
  ['Армянский драм', /(?:\bAMD\b|֏)/u],
  ['Белорусский рубль', /\bBYN\b/u],
  ['Казахстанский тенге', /(?:\bKZT\b|₸)/u],
  ['Киргизский сом', /\bKGS\b/u],
];
const incompatibleCurrency = /(?:\b(?:GEL|GBP|JPY|CAD|AUD|CHF|TRY|AZN|CNY|AED|UAH)\b|₾|ლარი|лари|£|¥)/iu;
const countryNames = { RUS:'Россия', GEO:'Грузия', ARM:'Армения', BLR:'Беларусь', KAZ:'Казахстан', KGZ:'Кыргызстан', USA:'США' };
const vinPattern = /^[A-HJ-NPR-Z0-9]{17}$/u;
const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];

function parseDate(text) {
  let year, month, day;
  const iso = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/u.exec(text);
  const local = /^(\d{1,2})[-./](\d{1,2})[-./](\d{4})$/u.exec(text);
  const named = /^(\d{1,2})[ -]([A-Za-z]{3})[ -](\d{4})$/u.exec(text);
  if (iso) [,year,month,day] = iso;
  else if (local) {
    [,day,month,year] = local;
    // Both day-first and month-first conventions occur on imported documents.
    if (text.includes('/') && +day <= 12 && +month <= 12 && +day !== +month) return '';
  } else if (named) {
    [,day,,year] = named;
    month = String(months.indexOf(named[2].toUpperCase()) + 1);
  } else return '';
  const parsed = new Date(Date.UTC(+year, +month-1, +day));
  if (+year<1900 || parsed.getUTCFullYear()!==+year || parsed.getUTCMonth()!==+month-1 || parsed.getUTCDate()!==+day) return '';
  return [year, month.padStart(2,'0'), day.padStart(2,'0')].join('-');
}

function normalize(key, raw) {
  let value = raw.trim();
  if (!value || value.length > 200 || /[<>｜|]/u.test(value)) return '';
  // An unrecognized continuation of a caption (e.g. "Model year:") is not a value.
  if (value.includes(':') && !['address','temporaryAddress','engine'].includes(key)) return '';
  if (key === 'documentDate') return parseDate(value);
  if (key === 'manufacture') {
    if (/^(?:19|20)\d\d$/u.test(value)) return value;
    const date = parseDate(value);
    return date ? date.split('-').reverse().join('.') : '';
  }
  if (key === 'vin') {
    value = value.toUpperCase();
    return vinPattern.test(value) ? value : '';
  }
  if (key === 'engine') {
    const liters = /^(\d{1,2}(?:[.,]\d{1,3})?)\s*(?:л|l|литра?|litres?|liters?)\.?$/iu.exec(value);
    if (liters) return /^\d{1,2}[.,]\d{3}$/.test(liters[1]) ? String(Number(liters[1].replace(/[.,]/g,''))) : '';
    const cc = /^(?:\(\s*(?:см[³3]|cm[³3]|cc)\s*\)\s*:?\s*)?(\d{1,5}|\d{1,2}[ \u00a0\u202f]\d{3})\s*(?:см[³3]|cm[³3]|cc|куб\.\s*см\.?)?$/iu.exec(value);
    return cc ? String(Number(cc[1].replace(/\s/g,''))) : '';
  }
  if (key === 'documentNumber') return /^(?=.*\d)[\p{L}\d][\p{L}\d -]{3,19}$/u.test(value) ? value : '';
  if (key==='plate' && !/[\p{L}]/u.test(value)) return '';
  if (['plate','body','chassis'].includes(key)) return /^(?=.*\d)[\p{L}\d][\p{L}\d -]{1,23}$/u.test(value) ? value : '';
  if (['name','surname','patronymic','documentCountry','registration'].includes(key)) return /^[\p{L}\p{M}][\p{L}\p{M} ’'.-]{0,80}$/u.test(value) ? value : '';
  return value;
}

function compile(labels) {
  const expression = [...labels].sort((a,b)=>b.length-a.length).join('|');
  // Allow the same caption in two languages, as printed on Georgian documents.
  return new RegExp('^(?:'+expression+')(?:\\s*/\\s*(?:'+expression+'))?(?=$|[\\s:#№.\\-–])\\s*[:#№.\\-–]?\\s*(.*)$','iu');
}
const labeledFields = labels => Object.entries(labels).map(([key, aliases])=>[key, compile(aliases)]);
const passportFields = labeledFields(passportLabels);
const vehicleFields = labeledFields(vehicleLabels);
const moneyFields = labeledFields({amount:amountLabels, currency:currencyLabels});
const dateFields=labeledFields({
  manufacture:vehicleLabels.manufacture,
  registrationDate:['дата (?:первой |первичной )?регистрации','(?:first )?registration date','date of (?:first )?registration','(?:первичная|первая) регистрация','(?:პირველი )?რეგისტრაციის თარიღი'],
  documentDate:passportLabels.documentDate,
  expiry:['срок действия','действителен до','дата окончания срока действия','date of expiry','expir(?:y|ation) date','valid until','მოქმედების ვადა'],
  birth:['дата рождения','date of birth','birth date','დაბადების თარიღი'],
  contractDate:['дата договора','дата заключения договора','contract date','date of contract','ხელშეკრულების თარიღი'],
});
const allLabels = [...passportFields, ...vehicleFields, ...moneyFields,...dateFields].map(([,re])=>re);
function entries(lines, specs) {
  const found = [];
  for (let i=0;i<lines.length;i++) {
    const line=lines[i];
    for (const [key, re] of specs) {
      const match = re.exec(line);
      if (!match) continue;
      const next = lines[i+1] || '';
      const value = match[1] || (next && !allLabels.some(label=>label.test(next)) ? next : '');
      if (value) found.push({key,value,source:match[1]?line:line+' · '+next});
      break;
    }
  }
  return found;
}

function validDigit(input, digit) {
  const weights=[7,3,1];
  const checksum=Array.from(input).reduce((sum,ch,i)=>sum+(ch==='<'?0:parseInt(ch,36))*weights[i%3],0)%10;
  return String(checksum)===digit;
}
function readMrz(lines, add, notes) {
  const compact = lines.map(x=>x.replace(/\s/gu,'').toUpperCase());
  for (let i=0;i<compact.length;i++) {
    const first=compact[i], second=compact[i+1]||'';
    if (!/^P[A-Z<][A-Z]{3}[A-Z<]*<</u.test(first)) continue;
    const composite=second.slice(0,10)+second.slice(13,20)+second.slice(21,43);
    if (first.length!==44 || !/^[A-Z0-9<]{44}$/u.test(second) ||
        !validDigit(second.slice(0,9),second[9]) || !validDigit(second.slice(13,19),second[19]) ||
        !validDigit(second.slice(21,27),second[27]) ||
        !(validDigit(second.slice(28,42),second[42]) || /^<{15}$/u.test(second.slice(28,43))) ||
        !validDigit(composite,second[43])) {
      notes.add('Машиночитаемые строки паспорта распознаны не полностью или не прошли проверку контрольных цифр. Сверьте номер с оригиналом.');
      continue;
    }
    const [surname,names]=first.slice(5).replace(/<+$/u,'').split('<<');
    const source='Машиночитаемая зона паспорта';
    add('documentType','Паспорт',source);
    add('documentNumber',second.slice(0,9).replace(/<+$/u,''),source);
    if (countryNames[first.slice(2,5)]) add('documentCountry',countryNames[first.slice(2,5)],source);
    if (surname) add('surname',surname.replace(/</gu,' '),source);
    if (names) add('name',names.replace(/</gu,' '),source);
  }
}

function priceNumber(value,allowZero=false) {
  const tokens=value.match(/\d(?:[\d., '\u2019]*\d)?/gu)||[];
  if (tokens.length!==1) return '';
  let text=tokens[0].trim();
  if (!/^\d{1,3}(?:[ '\u2019]\d{3})+(?:[.,]\d{1,2})?$/u.test(text) && /[ '\u2019]/u.test(text)) return '';
  text=text.replace(/[ '\u2019]/gu,'');
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/u.test(text)) text=text.replace(/,/gu,'');
  else if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/u.test(text)) text=text.replace(/\./gu,'');
  text=text.replace(',','.');
  return /^\d{1,12}(?:\.\d{1,2})?$/u.test(text) && (allowZero||Number(text)>0) ? text : '';
}
// Read the purchase price only when all labelled totals agree on amount and GEL.
export function gelTotal(text) {
  const gel=/\bGEL\b|лари|ლარი|₾/iu;
  const items=entries(String(text).normalize('NFC').split(/[\n\r\f|]+/u).map(s=>s.trim().replace(/\s+/gu,' ')).filter(Boolean),moneyFields);
  const declarations=items.filter(x=>x.key==='currency');
  if(declarations.some(x=>!gel.test(x.value)||x.value.replace(gel,'').trim()))return '';
  const totals=items.filter(x=>x.key==='amount').map(x=>{
    if(!declarations.length&&!gel.test(x.value))return '';
    const raw=x.value.replace(gel,'').trim();
    return /^[\d., '\u2019]+$/u.test(raw)?priceNumber(raw):'';
  });
  return totals.length&&totals[0]&&totals.every(x=>x&&Number(x)===Number(totals[0]))?totals[0]:'';
}

function readMoney(lines,add,notes) {
  const items=entries(lines,moneyFields), totals=items.filter(x=>x.key==='amount');
  if (!totals.length) return;
  const declarations=items.filter(x=>x.key==='currency').map(x=>x.value);
  const proposals=[];
  for (const {value,source} of totals) {
    const context=[value,...declarations].join(' ');
    const supported=currencies.filter(([,re])=>re.test(context.toUpperCase()));
    if (incompatibleCurrency.test(context) || supported.length!==1 || /[-−]\s*\d|\(\s*\d/u.test(value)) break;
    if (declarations.some(label=>!supported[0][1].test(label.toUpperCase()))) break;
    // Reject extra text/currency symbols rather than pairing another amount with a known currency.
    let remaining=value.replace(supported[0][1],'').trim();
    if (/[^\d., '\u2019]/u.test(remaining)) break;
    const price=priceNumber(remaining);
    if (!price) break;
    proposals.push({price,currency:supported[0][0],source:[source,...declarations].join(' · ')});
  }
  if (proposals.length!==totals.length || proposals.some(x=>x.currency!==proposals[0].currency || Number(x.price)!==Number(proposals[0].price))) {
    notes.add('Проверьте итоговую стоимость и валюту по документу. Для лари и других валют вне списка сумму в валюте декларации нужно указать отдельно.');
    return;
  }
  add('price',proposals[0].price,proposals[0].source);
  add('currency',proposals[0].currency,proposals[0].source);
}

const paymentKinds=[
  ['fee',/^(?:стоимость доставки|доставка|транспортные расходы|дополнительные сборы|сервисный сбор|комиссия|shipping|delivery|transport(?:ation)? fee|service fee|additional charges?|freight|მიწოდება|ტრანსპორტირება)/iu],
  ['deposit',/^(?:внесено|оплачено|предоплата|аванс|задаток|deposit(?: paid)?|paid(?: amount)?|amount paid|down payment|ავანსი|გადახდილი)/iu],
  ['balance',/^(?:остаток(?: к оплате)?|осталось(?: оплатить)?|к доплате|balance(?: due)?|remaining(?: balance)?|ნაშთი)/iu],
  ['price',/^(?:цена(?: автомобиля)?|стоимость(?: автомобиля)?|итого|vehicle price|sale price|purchase price|price|grand total|invoice total|total(?: price| amount)?|ფასი|ღირებულება|ჯამი)/iu]
];
export function invoicePayments(text){
  const lines=String(text).normalize('NFC').split(/[\n\r\f|;]+/u).map(x=>x.trim().replace(/\s+/gu,' ')).filter(Boolean);
  const declarations=lines.filter(x=>/^(?:currency|валюта|ვალუტა)\s*[:：]/iu.test(x));
  const rows=[];
  for(const [i,source] of lines.entries()){
    const type=paymentKinds.find(([,re])=>re.test(source));if(!type)continue;
    let amount=source.replace(type[1],'').replace(/^[\s:：–—=]+/u,'').trim(),line=source;
    if(!amount&&lines[i+1]&&!paymentKinds.some(([,re])=>re.test(lines[i+1]))){amount=lines[i+1];line+=' · '+amount}
    const normalized=['Total: '+amount,...declarations],fields={};
    readMoney(normalized,(k,v)=>fields[k]=v,new Set());
    const gel=gelTotal(normalized.join('\n'));
    const audit=amountForAudit(amount,declarations,type[0]!=='price');
    rows.push({kind:type[0],source:line,amount,candidates:fields,gel,audit,
      currencySource:declarations.join(' · ')});
  }
  return rows.some(r=>r.kind!=='price')||rows.length>1?rows:[];
}
const auditCurrencies=[['USD',currencies[0][1]],['EUR',currencies[1][1]],['RUB',currencies[2][1]],['AMD',currencies[3][1]],['BYN',currencies[4][1]],['KZT',currencies[5][1]],['KGS',currencies[6][1]],['GEL',/\bGEL\b|лари|ლარი|₾/iu]];
function amountForAudit(amount,declarations,allowZero){
  const declared=declarations.map(s=>s.slice(s.search(/[:：]/u)+1).trim());
  const unit=auditCurrencies.filter(([,re])=>re.test([amount,...declared].join(' ').toUpperCase()));
  if(unit.length!==1)return null;
  const [currency,re]=unit[0];
  if(declared.some(s=>!re.test(s.toUpperCase())||s.toUpperCase().replace(re,'').trim()))return null;
  const digits=amount.toUpperCase().replace(re,'').trim();
  if(!/^[\d\s.,'’]+$/u.test(digits))return null;
  const number=priceNumber(digits,allowZero);
  return number?{number,currency}:null;
}

export function paymentAudit(rows){
  const manual=message=>({state:'manual',message});
  if(rows.some(r=>r.kind==='fee'))return manual('Есть отдельная доставка или сбор. Проверьте по договору, входит ли эта строка в общую цену.');
  const groups=['price','deposit','balance'].map(kind=>rows.filter(r=>r.kind===kind));
  if(groups.some(g=>g.length!==1))return manual('Для сверки нужны однозначные строки полной цены, внесённой суммы и остатка.');
  const amounts=groups.map(([r])=>r.audit);
  if(amounts.some(a=>!a))return manual('Сумму или валюту одной из строк не удалось прочитать однозначно.');
  if(new Set(amounts.map(a=>a.currency)).size!==1)return manual('Суммы указаны в разных валютах. Сверьте условия пересчёта по договору.');
  const minor=({number})=>{const [w,f='']=number.split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'))};
  const [price,paid,balance]=amounts.map(minor),delta=price-paid-balance;
  if(delta===0n)return {state:'match',message:'Внесённая сумма и остаток в сумме дают полную цену.'};
  const absolute=delta<0n?-delta:delta,fraction=absolute%100n;
  const display=(absolute/100n).toLocaleString('ru-RU')+(fraction?','+String(fraction).padStart(2,'0'):'');
  return {state:'difference',message:'Внесённая сумма и остаток '+(delta>0n?'меньше':'больше')+' полной цены на '+display+' '+amounts[0].currency+'. Проверьте строки договора.'};
}

function documentDates(lines,kind){
  return entries(lines,dateFields).map(({key:role,value:literal,source})=>{
    const key=role==='manufacture'&&['vehicle','invoice'].includes(kind)?'manufacture':
      role==='documentDate'&&kind==='passport'?'documentDate':null;
    const value=key?normalize(key,literal):'';
    return {role,literal,source,key,value};
  });
}
export function parseDocument(text, kind) {
  const notes=new Set(), candidates=[];
  function add(key,value,source) {
    if (value && !candidates.some(x=>x.key===key && x.value===value)) candidates.push({key,value,source});
  }
  const lines=String(text||'').normalize('NFC').split(/[\n\r\f|]+/u).map(x=>x.trim().replace(/\s+/gu,' ')).filter(Boolean);
  const dates=documentDates(lines,kind);
  const specs=kind==='passport'?passportFields:kind==='vehicle'||kind==='invoice'?vehicleFields:[];
  for (const {key,value,source} of entries(lines,specs)) {
    const parsed=normalize(key,value);
    if (parsed) add(key,parsed,source);
    else if (key==='vin') notes.add('Проверьте VIN в оригинале: нужны 17 латинских букв и цифр, без I, O и Q.');
    else if (key==='engine') notes.add('Сверьте точный рабочий объём в см³ по техпаспорту. Округление в литрах нельзя переносить как точное значение.');
    else if (key==='plate') notes.add('Сверьте регистрационный знак с оригиналом и укажите его вручную.');
    else if (key==='documentDate') notes.add('Проверьте дату выдачи в оригинале документа.');
  }
  if (kind==='passport') {
    if (lines.some(x=>/^(?:passport|паспорт|პასპორტი)(?:$|\s*[/№:—–-]|\s+(?:no\.?|number|российской федерации))/iu.test(x))) add('documentType','Паспорт','Заголовок документа');
    readMrz(lines,add,notes);
  }
  if (kind==='vehicle'||kind==='invoice') {
    for (const line of lines) if (vinPattern.test(line.toUpperCase())) add('vin',line.toUpperCase(),line);
  }
  if(kind==='invoice'){
    const payments=invoicePayments(text);
    if(payments.length)return {candidates,notes:[...notes],payments,dates};
    readMoney(lines,add,notes);
  }
  return {candidates,notes:[...notes],dates};
}


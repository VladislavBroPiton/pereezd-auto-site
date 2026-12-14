const captions={
  'გვარი':['surname','Фамилия'],'სახელი':['name','Имя'],'მამის სახელი':['patronymic','Отчество'],
  'პასპორტის ნომერი':['documentNumber','Номер паспорта'],'გაცემის თარიღი':['documentDate','Дата выдачи'],
  'გამცემი ქვეყანა':['documentCountry','Страна выдачи'],'მისამართი':['address','Адрес'],
  'მარკა':['make','Марка'],'მოდელი':['model','Модель'],'საიდენტიფიკაციო ნომერი':['vin','VIN'],
  'სარეგისტრაციო ნომერი':['plate','Регистрационный знак'],'სახელმწიფო ნომერი':['plate','Регистрационный знак'],
  'რეგისტრაციის ქვეყანა':['registration','Страна регистрации'],'ძრავის მოცულობა':['engine','Объём двигателя'],
  'ძრავის მუშა მოცულობა':['engine','Рабочий объём двигателя'],'ძარის ნომერი':['body','Номер кузова'],
  'შასის ნომერი':['chassis','Номер шасси'],'გამოშვების წელი':['manufacture','Год выпуска'],
  'წარმოების წელი':['manufacture','Год изготовления'],'ფასი':['price','Цена'],'ვალუტა':['currency','Валюта']
};
export function translatedLabel(text){
  const key=Object.keys(captions).sort((a,b)=>b.length-a.length).find(label=>text.includes(label));
  if(key){const [field,translation]=captions[key];return {field,translation,original:key}}
}
const normalized=text=>String(text).normalize('NFC').trim().toLocaleUpperCase().replace(/\s+/g,' ');
export function contractChecks(documents,draft){
  const checks=[];
  const sourceName=doc=>doc.file.name+(doc.page?' · стр. '+doc.page:'');
  const independent=(key,kind)=>{
    const raw=draft['_source_'+key];
    if(!raw)return true;
    try{return JSON.parse(raw).kind===kind}catch{return false}
  };
  for(const invoice of documents.filter(d=>d.kind==='invoice')){
    const passport=documents.filter(d=>d.kind==='passport'),vehicles=documents.filter(d=>d.kind==='vehicle');
    for(const key of ['vin','make','model','buyer']){
      const expected=[],actual=[];
      if(key==='buyer'){
        const buyer=/^(?:покупатель(?:\s*\(фио\))?|buyer(?:'s)?(?:\s+(?:full\s+)?name)?|მყიდველი)\s*[:–-]\s*(.+)$/imu.exec(invoice.text||'');
        if(invoice.reviewBuyer||buyer)actual.push(invoice.reviewBuyer?.value||buyer[1].trim());
        for(const doc of passport){const name=['surname','name','patronymic'].map(k=>doc.parsed?.candidates.find(c=>c.key===k)?.value).filter(Boolean).join(' ');if(name)expected.push([name,sourceName(doc)])}
        if(!expected.length&&draft.surname&&draft.name&&['surname','name'].every(k=>independent(k,'passport')))expected.push([[draft.surname,draft.name,draft.patronymic].filter(Boolean).join(' '),'Черновик']);
      }else{
        for(const c of invoice.parsed?.candidates||[])if(c.key===key)actual.push(c.value);
        for(const doc of vehicles)for(const c of doc.parsed?.candidates||[])if(c.key===key)expected.push([c.value,sourceName(doc)]);
        if(!expected.length&&draft[key]&&independent(key,'vehicle'))expected.push([draft[key],'Черновик']);
      }
      if(!actual.length||!expected.length){checks.push({key,incomplete:true,missing:!actual.length?'invoice':'reference',invoice,file:sourceName(invoice)});continue}
      for(const a of actual)for(const [e,name] of expected){
        const compare=s=>key==='buyer'?normalized(s).split(' ').sort().join(' '):normalized(s);
        checks.push({key,invoice,actual:a,expected:e,source:name,file:sourceName(invoice),matches:compare(a)===compare(e)});
      }
    }
  }
  return checks;
}

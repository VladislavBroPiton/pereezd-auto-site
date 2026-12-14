import {zipSync,unzipSync,strToU8,strFromU8} from './fflate.js';
import workbook from './recycling-template.js';
import {makePdf} from './form.js';
import {finalIssues} from './journey.js';
import {recyclingAmount} from './customs.js';

const escapeXml=value=>String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const localDate=value=>String(value||'').replace(/^(\d{4})-(\d\d)-(\d\d)$/,'$3.$2.$1');
function word(title,header,paragraphs,signature){
  const files={};
  files['[Content_Types].xml']=strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  files['_rels/.rels']=strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  function paragraph(text,align='left',bold=false){
    return '<w:p><w:pPr><w:jc w:val="'+align+'"/><w:spacing w:after="140"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="26"/>'+(bold?'<w:b/>':'')+'</w:rPr><w:t xml:space="preserve">'+escapeXml(text)+'</w:t></w:r></w:p>';
  }
  const body=header.map(line=>paragraph(line,'right')).join('')+paragraph(title,'center',true)+paragraphs.map(line=>paragraph(line)).join('')+paragraph(signature);
  files['word/document.xml']=strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:bottom="1134" w:left="1417" w:right="900" w:header="450" w:footer="450" w:gutter="0"/></w:sectPr></w:body></w:document>');
  return zipSync(files);
}
function spreadsheet(values){
  const files=unzipSync(Uint8Array.from(atob(workbook),c=>c.charCodeAt(0)));
  const sheet='xl/worksheets/sheet1.xml';
  const xml=strFromU8(files[sheet]).replace(/\{\{(\w+)\}\}/g,(_,key)=>escapeXml(values[key]));
  files[sheet]=strToU8(xml);
  return zipSync(files);
}
export const names=['01 Декларация.pdf','02 Расчёт утильсбора.xlsx','03 Списание утильсбора.docx','04 Списание с ЕЛС.docx','05 Уведомление.docx','06 Опись.docx'];
export function archive(files){return zipSync(Object.fromEntries(files.map((file,i)=>[names[i],file])))}
export async function buildFile(i,d){
  const issue=finalIssues(d)[0];
  if(issue)throw Error(issue[1]);
  if(i===0)return makePdf(d);
  function need(key,label){
    if(!d[key]?.trim())throw Error('Заполните поле «'+label+'».');
  }
  for(const [key,label] of Object.entries({surname:'Фамилия',name:'Имя',address:'Адрес',vin:'VIN',make:'Марка',model:'Модель',signedDate:'Дата заполнения',_post:'Таможенный пост'}))need(key,label);
  const name=[d.surname,d.name,d.patronymic].filter(Boolean).join(' ');
  const signed=localDate(d.signedDate);
  const car=d.make+' '+d.model+', VIN '+d.vin;
  const header=['Начальнику таможенного поста «'+d._post+'»','Заявитель: '+name,'Адрес: '+d.address];
  const signature=signed+'                  ____________________                  '+name;
  const attachments=['Пассажирская таможенная декларация','Расчёт утилизационного сбора','Заявление о списании утилизационного сбора','Заявление о списании средств с ЕЛС','Уведомление об утилизационном сборе'];
  const extras=[['passport','Копия паспорта'],['inn','Сведения об ИНН'],['contract','Договор купли-продажи'],['expert','Техническое заключение'],['bank','Подтверждение платежа на ЕЛС'],['util','Подтверждение платежа по утильсбору']];
  const selected=extras.filter(([key])=>d['_attach_'+key]==='yes').map(([key,title])=>{
    const ref={expert:d._expert,contract:d._contract,bank:d._order,util:d._utilOrder}[key];
    return title+(ref?' № '+ref:'');
  });
  const list=items=>items.map((item,n)=>(n+1)+'. '+item);
  if(i===5)return word('Опись документов',header,[car,...list([...attachments,...selected]),'Всего листов __________'],signature);
  if(i===4)return word('Уведомление',header,['Подтверждаю получение информации о необходимости уплаты утилизационного сбора за принадлежащий мне автомобиль '+car+'.','С положениями постановления Правительства РФ от 26 декабря 2013 г. № 1291 «Об утилизационном сборе в отношении колесных транспортных средств (шасси) и прицепов к ним и о внесении изменений в некоторые акты Правительства Российской Федерации» ознакомлен(а).'],signature);
  if(i===3){
    if(d._order&&d._order===d._utilOrder)throw Error('Сверьте номера двух платежей.');
    need('_order','Номер платёжного поручения ЕЛС');need('_orderDate','Дата платежа ЕЛС');need('manufacture','Дата изготовления');
    if(d._orderDate>d.signedDate)throw Error('Дата платежа ЕЛС позже даты заявления.');
    return word('Заявление',header,['Прошу зачесть денежные средства, внесённые на единый лицевой счёт по платёжному поручению № '+d._order+' от '+localDate(d._orderDate)+', в счёт уплаты таможенных платежей при оформлении автомобиля '+car+', дата выпуска по документу: '+localDate(d.manufacture)+'.'],signature);
  }
  if(i===2&&d._order&&d._order===d._utilOrder)throw Error('Сверьте совпадающие номера платежей ЕЛС и утильсбора.');
  if(i===2&&d._utilPaid){
    const amount=recyclingAmount(d,d.signedDate);
    if(amount&&Number(d._utilPaid.replace(',','.'))!==amount)throw Error('Сумма по справке отличается от расчёта утильсбора. Сверьте документы.');
  }
  if(i===2)return word('Заявление',header,['Прошу списать утилизационный сбор в отношении транспортного средства для личного пользования '+car+'.','Приложения:',...list([attachments[1],attachments[0],...selected]),'Копии на ______ листах.','Информацию о порядке списания утилизационного сбора получил(а) ____________'],signature);
  for(const [key,title] of Object.entries({_code:'Код поста',_mass:'Максимальная масса',_fuel:'Тип двигателя',_category:'Категория',_motorId:'Модель и номер двигателя',documentType:'Вид документа',documentNumber:'Номер документа',documentDate:'Дата выдачи',manufacture:'Дата изготовления',engine:'Объём двигателя'}))need(key,title);
  if(!/^\d{8}$/.test(d._code)||!(Number(d._mass)>0)||!Number.isInteger(Number(d.engine))||Number(d.engine)<=0)throw Error('Проверьте код поста (8 цифр), массу и объём двигателя.');
  if(d._inn&&!/^\d{12}$/.test(d._inn))throw Error('ИНН физического лица содержит 12 цифр.');
  if(!/^2026-/.test(d.signedDate))throw Error('Расчёт доступен для даты подачи в 2026 году. Проверьте раздел «Поездка».');
  if(!/^(?:бензин|дизел)/iu.test(d._fuel)||/гибрид/iu.test(d._fuel))throw Error('Проверьте тип двигателя. Поддерживаются бензиновые и дизельные автомобили без гибридной установки.');
  const sum=recyclingAmount(d,d.signedDate);
  if(!sum)throw Error('Для расчёта подтвердите условия личного ввоза и укажите мощность в кВт.');
  if(d._crossing>d.signedDate)throw Error('Проверьте дату пересечения границы.');
  return spreadsheet({vin:d.vin,make:d.make,model:d.model,engine:d.engine,post:d._post,code:d._code,signed,name,office:d._post+' '+d._code,
    made:localDate(d.manufacture),category:d._category,kw:d._powerKw,motorId:d._motorId,fuel:d._fuel,tons:String(Number(d._mass)/1000).replace('.',','),
    factor:(sum/20000).toFixed(2).replace('.',','),sum,pts:d._pts,inn:d._inn,passport:[d.documentType,d.documentCountry,d.documentNumber,localDate(d.documentDate),d._issuer].filter(Boolean).join(', '),
    address:d.address,foreign:d._foreign,crossing:localDate(d._crossing),personal:'Да',belarus:'Нет',tpo:d._tpo,evidence:selected.join(', ')});
}

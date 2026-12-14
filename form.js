const person = 'Декларант';
const car = 'Автомобиль';
const trip = 'Поездка';
function field(group, key, label, required = true, type = 'text', options) {
  return { group, key, label, required, type, ...(key === 'vin' ? {pattern:'[A-HJ-NPR-Za-hj-npr-z0-9]{17}',maxLength:17,placeholder:'17 букв и цифр'} : {}), ...(options ? { options } : {}) };
}

export const fields = [
  field(person, 'surname', 'Фамилия'),
  field(person, 'name', 'Имя'),
  field(person, 'patronymic', 'Отчество (при наличии)', false),
  field(person, 'documentType', 'Вид документа, удостоверяющего личность'),
  field(person, 'documentCountry', 'Страна выдачи документа'),
  field(person, 'documentNumber', 'Серия (при наличии) и номер документа'),
  field(person, 'documentDate', 'Дата выдачи', true, 'date'),
  field(person, 'address', 'Постоянный адрес со страной и регионом'),
  field(person, 'temporaryAddress', 'Адрес пребывания в ЕАЭС (для иностранного лица)', false),
  field(car, 'make', 'Марка'),
  field(car, 'model', 'Модель'),
  field(car, 'vin', 'Идентификационный номер (VIN)'),
  field(car, 'plate', 'Регистрационный номер (при наличии)', false),
  field(car, 'registration', 'Страна регистрации (при наличии)', false),
  field(car, 'engine', 'Объём двигателя, см³', true, 'number'),
  field(car, 'body', 'Номер кузова (при наличии)', false),
  field(car, 'chassis', 'Номер шасси (при наличии)', false),
  field(car, 'manufacture', 'Дата изготовления по документу'),
  field(car, 'price', 'Стоимость в валюте декларации', true, 'number'),
  field(car, 'currency', 'Валюта стоимости', true, 'select', ['Российский рубль', 'Доллар США', 'Евро', 'Армянский драм', 'Белорусский рубль', 'Казахстанский тенге', 'Киргизский сом']),
  field(trip, 'children', 'Детей до 16 лет с вами (при наличии)', false, 'number'),
  field(trip, 'signedDate', 'Дата заполнения декларации', true, 'date'),
];

function displayDate(value) {
  return /^(\d{4})-(\d{2})-(\d{2})$/.test(value) ? value.split('-').reverse().join('.') : value;
}

async function asset(name) {
  const result = await fetch(new URL(name, import.meta.url));
  if (!result.ok) throw new Error('Не удалось загрузить бланк или шрифт PDF. Проверьте соединение и повторите.');
  return result.arrayBuffer();
}

export async function makePdf(data) {
  for (const item of fields) {
    if (item.required && !String(data[item.key] ?? '').trim()) throw new Error('Заполните поле «' + item.label + '».');
  }
  if (!(Number(data.price) > 0) || !Number.isInteger(Number(data.engine)) || Number(data.engine) < 0 ||
      (data.children && (!Number.isInteger(Number(data.children)) || Number(data.children) < 0))) {
    throw new Error('Проверьте стоимость, объём двигателя и число детей.');
  }
  if (!fields.find(f => f.key === 'currency').options.includes(data.currency)) throw new Error('Выберите валюту стоимости.');
  const [{ PDFDocument }, { default: fontkit }, template, fontBytes] = await Promise.all([
    import('./pdf-lib.esm.min.js'), import('./fontkit.es.min.js'), asset('./blank.pdf'), asset('./NotoSans-Regular.ttf')
  ]);
  const pdf = await PDFDocument.load(template);
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontBytes, { subset: true });
  const supported = new Set(font.getCharacterSet());
  const georgian = Object.values(data).some(s=>/\p{Script=Georgian}/u.test(String(s)))
    ? await pdf.embedFont(await asset('./NotoSansGeorgian-Regular.ttf'), {subset:true}) : null;
  const georgianChars = new Set(georgian?.getCharacterSet());
  const pages = pdf.getPages();

  // Coordinates use PDF points measured from the top left of each original page.
  function write(pageNumber, x, baseline, width, value, options = {}) {
    const text = String(value ?? '').replace(/\s+/gu, ' ').trim();
    if (!text) return;
    const runs=[];
    for(const c of text){
      const code=c.codePointAt(0);
      const face=supported.has(code)?font:georgianChars.has(code)?georgian:null;
      if(!face)throw new Error('Шрифт бланка не поддерживает один из символов в поле «' + (options.label || text.slice(0,25)) + '».');
      if(runs.at(-1)?.face===face)runs.at(-1).text+=c;
      else runs.push({face,text:c});
    }
    const unitWidth=runs.reduce((w,r)=>w+r.face.widthOfTextAtSize(r.text,1),0);
    const size = Math.min(options.size || 10, width / unitWidth);
    if (size < 6) throw new Error('Текст не помещается в строке бланка. Проверьте поле «' + (options.label || text.slice(0, 25)) + '».');
    const page = pages[pageNumber];
    for(const run of runs){
      page.drawText(run.text,{x,y:page.getHeight()-baseline,size,font:run.face});
      x+=run.face.widthOfTextAtSize(run.text,size);
    }
  }
  write(0, 58, 290, 177, data.surname);
  write(0, 243, 290, 142, data.name);
  write(0, 393, 290, 172, data.patronymic);
  write(0, 58, 315, 508, [data.documentType, data.documentCountry, data.documentNumber, displayDate(data.documentDate)].join(', '), {label:'Документ'});
  write(0, 58, 340, 508, data.address, {label:'Постоянный адрес'});
  write(0, 58, 374, 508, data.temporaryAddress, {label:'Адрес пребывания'});
  write(0, 58, 402, 248, 'Грузия', {size:9});
  write(0, 319, 402, 245, 'Российская Федерация', {size:9});
  if (Number(data.children) > 0) write(0, 405, 428, 32, data.children);
  write(1, 145, 359, 10, 'x');
  write(1, 238, 417, 10, 'x');
  write(1, 58, 429, 99, [data.make, data.model].join(' '), {label:'Марка и модель'});
  write(1, 166, 429, 159, [data.plate, data.registration].filter(Boolean).join(', '));
  write(1, 334, 429, 111, data.vin);
  write(1, 454, 429, 110, data.engine);
  write(1, 60, 460, 138, data.body);
  write(1, 207, 460, 129, data.chassis);
  write(1, 343, 460, 90, data.manufacture);
  write(1, 441, 460, 123, data.price + ' ' + data.currency);
  const [year, month, day] = data.signedDate.split('-');
  write(1, 59, 611, 19, day);
  write(1, 87, 611, 18, month);
  write(1, 112, 611, 28, year);
  pdf.setTitle('Пассажирская таможенная декларация');
  return pdf.save();
}

export async function printForm(data) {
  const bytes = await makePdf(data);
  const url = URL.createObjectURL(new Blob([bytes], {type:'application/pdf'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Пассажирская декларация.pdf';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}


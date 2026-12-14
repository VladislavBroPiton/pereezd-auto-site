import {fields} from './form.js';

const guidance = {
  surname: 'Сверьте фамилию со страницей паспорта с фотографией.',
  name: 'Укажите имя так, как оно написано в паспорте.',
  documentType: 'Перенесите название документа с его первой страницы.',
  documentCountry: 'Найдите страну, выдавшую документ, на странице с личными данными.',
  documentNumber: 'Снимите строку с номером документа крупнее. Включите серию, если она есть.',
  documentDate: 'Найдите в паспорте строку «Дата выдачи» или Date of issue.',
  address: 'Введите постоянный адрес со страной и регионом. Можно добавить страницу документа с адресом.',
  make: 'Марка указана в регистрационном документе автомобиля, обычно в строке Make.',
  model: 'Найдите название модели в документе на автомобиль, обычно в строке Model.',
  vin: 'Снимите строку VIN крупнее и целиком. Проверьте все 17 букв и цифр.',
  plate: 'Если автомобиль зарегистрирован, сверьте знак с техпаспортом. Можно переснять строку крупнее.',
  engine: 'Проверьте объём двигателя в документе на авто и укажите его в кубических сантиметрах.',
  manufacture: 'Перенесите дату изготовления из документа на автомобиль.',
  price: 'Сверьте итоговую стоимость автомобиля с договором или инвойсом и проверьте валюту.',
  currency: 'Выберите валюту, в которой указана стоимость в декларации. Проверьте её вместе с суммой.',
  signedDate: 'Если заполняете декларацию сегодня, дату можно поставить одним нажатием.'
};

function action(label, callback) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', callback);
  return button;
}

export function setupGaps(getDraft, focusField, openBatch, setToday) {
  const host = document.getElementById('gap-help');
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  const list = document.createElement('ul');
  details.append(summary, list);
  host.replaceChildren(details);
  let signature;

  function refresh() {
    const data = getDraft();
    const empty = key => !String(data[key] ?? '').trim();
    const missing = fields.filter(f => f.required && empty(f.key));
    const hasCar = fields.some(f => f.group === 'Автомобиль' && !empty(f.key));
    const plate = hasCar && empty('plate');
    const pending = plate ? [...missing, fields.find(f => f.key === 'plate')] : missing;
    const show = fields.some(f => !empty(f.key)) && pending.length > 0;
    host.hidden = !show;
    if (!show) { signature = undefined; return; }
    const next = pending.map(f => f.key).join('|');
    if (signature === next) return;
    const refocus = list.contains(document.activeElement);
    // Keep an expanded list open as the user clears individual gaps.
    if (!details.open && pending.length <= 3) details.open = true;
    signature = next;
    summary.textContent = missing.length ? 'Что осталось заполнить · ' + missing.length : 'Проверить госномер при наличии';
    list.replaceChildren();
    for (const f of pending) {
      const item = document.createElement('li');
      item.dataset.gap = f.key;
      const title = document.createElement('strong');
      title.textContent = f.label;
      const hint = document.createElement('p');
      hint.textContent = guidance[f.key];
      const buttons = document.createElement('div');
      if (f.key === 'signedDate') buttons.append(action('Поставить сегодняшнюю дату', setToday));
      else buttons.append(action('Добавить документ', () => openBatch()));
      const edit = action(f.options ? 'Выбрать вручную' : 'Заполнить вручную', () => focusField(f.key));
      edit.setAttribute('aria-label', edit.textContent + ' — ' + f.label);
      buttons.append(edit);
      item.append(title, hint, buttons);
      list.append(item);
    }
    if (refocus) summary.focus();
  }
  refresh();
  return refresh;
}

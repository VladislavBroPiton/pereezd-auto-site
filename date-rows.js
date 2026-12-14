const roles={
  manufacture:'Изготовление автомобиля',
  registrationDate:'Регистрация автомобиля',
  documentDate:'Выдача документа',
  expiry:'Окончание срока действия',
  birth:'Рождение владельца',
  contractDate:'Заключение договора'
};
export function dateRows(dates,kind,choose){
  if(!dates?.length)return null;
  const section=document.createElement('details'),summary=document.createElement('summary');
  section.className='document-dates';section.open=dates.length>1;
  summary.textContent='Какую дату использовать';section.append(summary);
  const context=document.createElement('p');
  context.textContent=kind==='passport'?'Для поля «Дата выдачи» используйте дату выдачи паспорта.':'Для поля «Дата изготовления по документу» используйте дату или год изготовления автомобиля.';
  section.append(context);
  for(const date of dates){
    const row=document.createElement('p'),label=document.createElement('strong');
    label.textContent=roles[date.role];row.append(label,' — '+date.source);
    if(date.key&&date.value){
      const pick=document.createElement('button');pick.type='button';
      pick.textContent=(/^\d{4}$/.test(date.value)?'Взять только год ':'Использовать дату ')+date.value;
      pick.onclick=()=>choose({key:date.key,value:date.value,source:date.source});row.append(' ',pick);
    }else if(date.key)row.append(' · Уточните полную дату и её формат по оригиналу.');
    section.append(row);
  }
  return section;
}

const ticket=location.hash.slice(1);
const info=document.querySelector('#info'),form=document.querySelector('form'),select=document.querySelector('select');
async function init(){
  if(!ticket){
    const reason=new URLSearchParams(location.search).get('error');
    throw Error(({format:'Поддерживаются до 12 файлов JPG, PNG, WebP или PDF, каждый до 12 МБ.',storage:'На устройстве недостаточно места для передачи документов.'})[reason]||'Выберите фото или PDF и поделитесь ими с приложением.');
  }
  const files=await shareInbox.readFiles(ticket);
  info.textContent='Получено файлов: '+files.length+'. Выберите автомобиль для сверки.';
  const entries=[];
  for(let i=0;i<localStorage.length;i++){
    const name=localStorage.key(i);if(!/^ptd-car:[a-f0-9]{64}$/.test(name))continue;
    try{const item=JSON.parse(localStorage.getItem(name));if(item?.name)entries.push({...item,token:name.slice(8)})}catch{}
  }
  for(const entry of entries.sort((a,b)=>b.updated-a.updated))select.add(new Option(entry.name+(entry.vin?' · …'+entry.vin:''),entry.token));
  select.add(new Option('Новая декларация','new'));form.hidden=false;
  form.onsubmit=e=>{
    e.preventDefault();
    try{sessionStorage.setItem('ptd-share-incoming',JSON.stringify({ticket,target:select.value}));location.replace(select.value==='new'?'/pereezd-auto-site/?new=1':'/pereezd-auto-site/#'+select.value)}
    catch{info.textContent='Браузер запретил временное хранилище. Сохраните файл и выберите его в декларации.'}
  };
  document.querySelector('#cancel').onclick=async()=>{await shareInbox.discard(ticket);location.replace('/pereezd-auto-site/')};
}
init().catch(e=>{info.textContent=e.message;document.querySelector('#back-home').hidden=false});

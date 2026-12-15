import {pages} from './journey.js';

const steps=[
  ['Паспорт с фото','Снимите весь разворот с фотографией. Оставьте все четыре угла в кадре.','Загрузить паспорт'],
  ['Страница с пропиской','Покажите страницу паспорта со штампом о текущей регистрации.','Загрузить страницу'],
  ['Техпаспорт','Выберите сторону с VIN и данными автомобиля. Можно загрузить обе стороны.','Загрузить техпаспорт'],
  ['Договор или инвойс','Нужна страница с полной стоимостью автомобиля и валютой.','Загрузить договор'],
  ['Пора сверить данные','Сравните заполненные поля с оригиналами документов.','Проверить данные']
];
const drawings=[
  '<rect x="38" y="34" width="57" height="70" rx="6" fill="#cae7dd"/><circle cx="66" cy="56" r="11"/><path d="M47 93q1-29 19-24 18-5 20 24Z"/><path d="M124 44h44m-44 17h36m-36 17h43m-43 16h27" stroke="currentColor" stroke-width="5"/>',
  '<g transform="rotate(-7 110 70)" stroke="currentColor" fill="none" stroke-width="4"><rect x="51" y="37" width="118" height="66" rx="6"/><path d="M63 68l17-14 17 14m-29-3v20h24V65m14-4h52m-52 15h40"/></g>',
  '<path d="M49 73v-9l10-6 10-17h39l10 17 10 6v9Z"/><circle cx="65" cy="76" r="8"/><circle cx="112" cy="76" r="8"/><path fill="white" d="M68 57l6-11h29l7 11Z"/><text x="135" y="67" font-size="17" font-weight="700">VIN</text><path stroke="currentColor" stroke-width="4" d="M49 96h121"/>',
  '<path stroke="currentColor" stroke-width="5" d="M54 43h112M54 58h81M54 73h55"/><rect x="103" y="80" width="71" height="24" rx="4" fill="#d9f4ab"/><text x="115" y="97" font-weight="700" font-size="15">Итого</text>',
  '<circle cx="110" cy="68" r="39" fill="#d9f4ab"/><path d="M90 69l14 14 27-30" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>'
];

export function setupCoach({get,load,review,slot,first}){
  const help=document.createElement('button');
  help.type='button';help.id='coach-help';help.innerHTML=`<svg aria-hidden="true" focusable="false" width="19" height="19" viewBox="0 0 24 24" fill="none">
    <path d="M7 3.5h10a5 5 0 0 1 5 5v5a5 5 0 0 1-5 5h-6L5 22v-4a5 5 0 0 1-3-4.5v-5a5 5 0 0 1 5-5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M7.5 11h.01M12 11h.01M16.5 11h.01" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
  </svg>Помощник`;
  document.querySelector('header').append(help);
  const box=document.createElement('dialog');
  box.id='coach';box.setAttribute('aria-labelledby','coach-title');box.setAttribute('aria-describedby','coach-info');
  box.innerHTML=`<div class="coach-art" aria-hidden="true"><svg viewBox="0 0 220 140" fill="currentColor">
  <ellipse cx="110" cy="72" rx="101" ry="62" fill="#daf0e5"/>
  <rect x="26" y="26" width="172" height="95" rx="10" fill="#a5cebc" transform="rotate(-6 110 70)"/>
  <rect x="24" y="21" width="172" height="95" rx="10" fill="white" stroke="currentColor" stroke-width="2.5"/>
  <g></g><circle cx="189" cy="104" r="19" fill="#cff299"/><path d="M189 113V95m-7 7 7-7 7 7" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg></div>
  <div class="coach-dots" aria-hidden="true"></div><small></small>
  <h2 id="coach-title" tabindex="-1"></h2><p id="coach-info"></p>
  <div role="status"></div><button class="primary" type="button"></button>
  <button class="coach-camera" type="button">Сфотографировать</button>
  <button class="coach-exit" type="button">Пропустить</button>
  <input hidden type="file" multiple accept="image/jpeg,image/png,application/pdf">
  <input hidden type="file" accept="image/*" capture="environment">`;
  document.body.append(box);
  const find=s=>box.querySelector(s),go=find('.primary'),exit=find('.coach-exit'),camera=find('.coach-camera');
  const [files,photo]=box.querySelectorAll('input'),status=find('[role=status]');
  const seen='ptd-coach-seen-v1',resume=slot+':coach';
  const state=(key,value)=>{try{
    const store=key===seen?localStorage:sessionStorage;
    if(value===undefined)return store.getItem(key);
    if(value)store.setItem(key,'1');else store.removeItem(key);
  }catch{}};
  const missing=()=>pages.map(([,keys])=>keys.filter(k=>!String(get()[k]??'').trim()));
  let current,busy=false;
  function show(welcome=false){
    const gaps=missing(),next=gaps.findIndex(g=>g.length);
    current=welcome?-1:next<0?steps.length-1:next;
    const complete=current===steps.length-1;
    const [title,info,label]=welcome?['Заполним вместе?','Покажу, что сфотографировать, и заполню данные из документов.','Начать →']:steps[current];
    find('svg > circle').style.display=find('svg > path').style.display=complete?'none':'';
    find('svg g').innerHTML=drawings[Math.max(0,current)];
    find('.coach-dots').innerHTML=welcome?'':gaps.map((g,i)=>'<i class="'+(i===current?'now':g.length?'':'done')+'"></i>').join('');
    find('small').textContent=welcome?'Переезд авто':complete?'Документы загружены':'Шаг '+(current+1)+' из '+pages.length;
    find('h2').textContent=title;find('p').textContent=info;
    go.textContent=label;camera.hidden=welcome||complete;
    exit.textContent=welcome?'Пропустить':'Выйти из помощника';
    status.textContent='';
    if(!box.open)box.showModal();
    find('h2').focus({preventScroll:true});box.scrollTop=0;
  }
  function stop(){
    state(seen,true);state(resume,false);box.close();
    if(!busy)help.focus({preventScroll:true});
  }
  exit.onclick=stop;
  box.oncancel=e=>{e.preventDefault();stop()};
  help.onclick=()=>{if(!busy){state(resume,true);show()}};
  go.onclick=()=>{
    if(current===-1){state(seen,true);state(resume,true);show()}
    else if(current===steps.length-1){stop();review()}
    else files.click();
  };
  camera.onclick=()=>photo.click();
  const host=document.getElementById('kit-import');
  const progress=host.querySelector('[role=status]');
  const observer=new MutationObserver(()=>{if(busy)status.textContent=progress.textContent});
  for(const picker of [files,photo])picker.onchange=async()=>{
    const list=[...picker.files];picker.value='';
    if(!list.length||busy)return;
    const before=missing();
    busy=go.disabled=camera.disabled=help.disabled=true;
    status.textContent='Читаем документ…';observer.observe(progress,{childList:true,subtree:true,characterData:true});
    let ok=false;
    try{ok=await load(list)}finally{
      observer.disconnect();busy=go.disabled=camera.disabled=help.disabled=false;
    }
    if(!box.open)return;
    if(!ok){stop();host.scrollIntoView({block:'center'});return}
    const previous=current;
    show();
    const warning=host.querySelector('.auto-warning');
    if(warning)status.textContent=warning.textContent;
    else if(previous===current){
      const left=missing()[current];
      status.textContent=missing().some((g,i)=>i!==current&&g.length<before[i].length)?
        'Другие данные добавлены. Теперь загрузите эту страницу.':
        left.length<before[current].length?'Часть данных заполнена. Добавьте ещё одну страницу.':'Этой страницы пока не хватает. Выберите другой снимок.';
    }else status.textContent='✓ Данные добавлены';
  };
  const sync=()=>{
    if(!box.open||busy||current<0)return;
    const next=missing().findIndex(g=>g.length);
    if((next<0?pages.length:next)!==current)show();
  };
  if(state('ptd-share-incoming')||document.querySelector('dialog[open]'))return sync;
  if(state(resume))show();
  else if(first&&!state(seen))show(true);
  return sync;
}

import {setupCoach} from './coach.js';
import './action-help.js';
import {exampleDraft} from './example-draft.js';
const training=new URLSearchParams(location.search).get('sample')==='1'&&!location.hash;
const emptyTrial=training&&new URLSearchParams(location.search).get('empty')==='1';
const automatic=!training||emptyTrial;
const sampleSlot=emptyTrial?'ptd-upload-trial-v1':'ptd-training-v1';
import {setupAutomatic,valuesList,questionSource} from './automatic.js';
import {pageHints} from './journey.js';
let uploader;
import {setupKitImport,kitPanel,extra,refreshGuide} from './kit.js';
import {estimatePanel} from './customs.js';
﻿import {fields, printForm} from './form.js';
import {setupImport} from './import-ui.js';
import {captureField,photoField} from './field-photo.js';
import {setupActions,journal} from './draft-actions.js';
import {setupExchange} from './exchange-owner.js';
import {setupVisitOverview} from './visit-overview.js';
import {setupTrip} from './trip.js';
import {setupRoadReady} from './road-ready.js';
import {setupIntake} from './intake.js';
import {pdfValues,reviewExtras,metadataLabel} from './return-review.js';
import {setupBatch} from './batch.js';
import {setupGaps} from './gaps.js';
import {setupCars,trackCar,forgetCar,pageChecklist,finishPanel,finalIssues,declarationProgress} from './journey.js';
const el=id=>document.getElementById(id);
const groups=[...new Set(fields.map(f=>f.group)), 'Проверка и печать'];
const encoder=new TextEncoder(), decoder=new TextDecoder();
const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
const unpack=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
let secret,key,endpoint,version=0,data={},base={},page=0,dirty=false,ready=false,timer,queue=Promise.resolve(),blocked=false;
let refreshGaps=()=>{},captureStart=null,captureTarget=null;
let refreshActions=()=>{},localRevision=0,localQueue=Promise.resolve(),locallySaved=false;
let refreshOverview=()=>{},historyGeneration=0;
const syncNote=document.createElement('small');el('status').after(syncNote);
const localSlot=()=> 'ptd-offline:'+endpoint.split('/').pop();
function keepLocal(){
  if(training){
    try{
      sessionStorage.setItem(sampleSlot,JSON.stringify(data));
      locallySaved=true;
    }catch{locallySaved=false}
    return Promise.resolve();
  }
  const revision=++localRevision,snapshot={version,base:{...base},data:{...data},dirty,time:Date.now()};
  localQueue=localQueue.catch(()=>{}).then(async()=>{
    const blob=await encrypt(snapshot);
    if(revision!==localRevision)return;
    localStorage.setItem(localSlot(),blob);locallySaved=true;
    if(dirty)syncNote.textContent=' · Сохранено на этом устройстве';
  }).catch(()=>{locallySaved=false;syncNote.textContent=' · Локальная копия недоступна'});
  return localQueue;
}
async function localCopy(slot=localSlot()){
  const s=localStorage.getItem(slot);if(!s)return null;
  const bytes=unpack(s);return JSON.parse(decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},key,bytes.slice(12))));
}
async function clearLocal(token){
  const raw=Uint8Array.from(token.match(/../g),x=>parseInt(x,16));
  const id=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)));
  localStorage.removeItem('ptd-offline:'+id);localStorage.removeItem('ptd-visits:'+id);
  if(token===secret)historyGeneration++;
  if(token===secret){localRevision++;locallySaved=false}
  await (await import('./trip.js')).forgetOriginals(token);
}
let refreshCars=()=>{};
const ownerKeys=fields.filter(f=>f.group==='Декларант'&&f.key!=='temporaryAddress').concat(['_inn','_issuer','_post','_code'].map(key=>({key,label:extra[key]})));
function localDate(){
  const now=new Date();
  return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
}
function restart(){ if(localStorage.getItem('auto-draft')===secret)localStorage.removeItem('auto-draft');history.replaceState(null,'',location.pathname+'?new=1');location.reload() }
const status=s=>el('status').textContent=s;
const issue=s=>el('issue').textContent=s;
function serial(fn){queue=queue.then(fn).catch(e=>{status('Требуется внимание');issue(e.message)});return queue}
function modal(title,message,action,callback){
  el('dialogTitle').textContent=title;el('dialogBody').replaceChildren(message);el('confirm').textContent=action;
  el('confirm').onclick=callback;el('modal').showModal();
}
el('close').onclick=()=>el('modal').close();
function missingFields(){return fields.filter(f=>f.required&&!String(data[f.key]??'').trim())}
let stage=1,reviewPage=0;
const stageSlot=()=> 'ptd-wizard:'+(training?sampleSlot:endpoint.split('/').pop());
function displayStage(){
  const wizard=el('wizard');
  wizard.hidden=false;
  document.querySelector('main').dataset.stage=stage;
  for(const button of wizard.querySelectorAll('button')){
    if(+button.dataset.stage===stage)button.setAttribute('aria-current','step');
    else button.removeAttribute('aria-current');
  }
  el('manual-start').hidden=automatic&&!fields.some(f=>data[f.key]);
  el('manual-start').textContent=automatic||fields.some(f=>data[f.key])?'К проверке данных':'Заполнить вручную';
  try{sessionStorage.setItem(stageSlot(),JSON.stringify([stage,reviewPage]))}catch{}
}
function openStage(target){
  if(target>1&&el('kit-import').querySelector('input[type=file]').disabled){
    el('kit-import').open=true;el('kit-import').scrollIntoView({block:'center'});return;
  }
  if(target>1&&reviewTask){el('ready-next').click();return}
  stage=target;
  page=target>=3?groups.length-1:reviewPage;
  render();
  const anchor=target===1?el('upload-guide'):el('heading');
  anchor.tabIndex=-1;anchor.focus({preventScroll:true});
  el('wizard').scrollIntoView({block:'start'});
}
for(const button of el('wizard').querySelectorAll('button'))button.onclick=()=>openStage(+button.dataset.stage);
el('manual-start').onclick=()=>openStage(2);
let reviewTask='',lastProgress='';
function refreshReadiness(){
  const progress=declarationProgress(data,reviewTask);
  const {percent,valid,total}=progress;
  const actions=automatic?[...new Map(progress.actions.filter(item=>item.key!=='signedDate'||progress.actions.length===1).map(item=>{
    const text=item.key==='review'?item.text:questionSource(item.key);
    return [text,{key:item.key,text:item.key==='review'?text:item.key==='signedDate'?'Подставить сегодняшнюю дату':'Добавить документ · '+text}];
  })).values()]:progress.actions;
  const signature=JSON.stringify([stage,actions,percent,valid]);
  if(signature===lastProgress)return;
  lastProgress=signature;
  el('readiness').hidden=false;
  el('ready-percent').textContent=percent+'%';
  el('ready-bar').value=percent;
  el('ready-note').textContent=actions.length?'Обязательные поля без ошибок — '+valid+' из '+total:'Все обязательные поля заполнены. Сверьте декларацию перед скачиванием.';
  const visit=key=>{
    if(automatic&&key==='signedDate'&&!reviewTask){data.signedDate=localDate();changed();render();return}
    if(key!=='review'&&!reviewTask){if(automatic)uploader.pick();else focusField(key);return}
    openStage(1);
    const kit=el('kit-import');kit.open=true;
    const target=kit.querySelector('.document-differences:not([hidden]),[data-review]')||kit;
    if(target.tagName!=='SELECT')target.tabIndex=-1;
    target.scrollIntoView({block:'center'});target.focus({preventScroll:true});
  };
  const next=el('ready-next'),details=el('ready-details');
  const start=!valid&&!reviewTask&&!finalIssues(data).length;
  next.textContent=start?'Загрузить документы':actions.length?(reviewTask||'Продолжить заполнение'):stage===1?'Проверить декларацию':stage===2?'К расчёту платежей':'К документам';
  if(automatic&&actions.length&&!reviewTask)next.textContent=actions[0].key==='signedDate'?actions[0].text:start?'Загрузить документы':'Добавить страницы';
  next.hidden=stage===4&&!actions.length;
  next.onclick=()=>{
    if(start){openStage(1);el('choose-kit').click()}
    else if(actions.length)visit(actions[0].key);
    else openStage(stage===1?2:stage===2?3:4);
  };
  details.hidden=!actions.length;
  details.querySelector('summary').textContent='Осталось действий — '+actions.length;
  el('ready-actions').replaceChildren(...actions.map(({key,text})=>{
    const li=document.createElement('li'),button=document.createElement('button');
    button.type='button';button.textContent=text;button.dataset.task=key;
    button.onclick=()=>visit(key);li.append(button);return li;
  }));
}
let syncCoach;
function completion(){
  refreshReadiness();
  refreshOverview();
  refreshActions();
  const missing=missingFields().length,total=fields.filter(f=>f.required).length;
  el('completion').textContent='Обязательные поля: '+(total-missing)+' из '+total;
  el('missing').textContent=missing?(automatic?'Добавить страницы':'К незаполненному полю'):'К расчёту';
  el('reuse').disabled=!ownerKeys.some(f=>data[f.key]);
  refreshGaps();
  pageChecklist(el('page-list'),data);
  refreshGuide(data);
  syncCoach?.();
  let reminder=el('registration-reminder');
  if(!reminder){
    reminder=document.createElement('button');reminder.id='registration-reminder';reminder.type='button';
    reminder.textContent='Уточнить курс GEL на дату регистрации';el('gap-help').before(reminder);
    reminder.onclick=()=>{go(groups.length-1);document.querySelector('.return-review input[type=date]')?.focus()};
  }
  reminder.hidden=!data._gel||JSON.parse(data._gel).registered===true||page===groups.length-1;
}
function changed(){
  locallySaved=false;queueMicrotask(keepLocal);
  dirty=true;completion();status('Есть изменения');clearTimeout(timer);timer=setTimeout(()=>serial(save),450);
}
el('missing').onclick=()=>{
  if(automatic){if(missingFields().length)uploader.pick();else openStage(3);return}
  const f=missingFields()[0];if(!f){openStage(3);return}go(groups.indexOf(f.group));
  if(f)el('field-'+f.key).focus();
};
function paymentPanel(draft,onChange){
  const panel=document.createElement('section');
  panel.className='journey wide';
  panel.id='customs-payments';
  const heading=document.createElement('h3');
  heading.textContent='Таможенные платежи';
  const hint=document.createElement('p');
  hint.textContent='Сверьте суммы и назначение с документами таможни. В кабинете ФТС выберите доступный для вашего начисления способ оплаты.';
  const link=document.createElement('a');
  link.href='https://edata.customs.ru/';
  link.target='_blank';
  link.rel='noopener noreferrer';
  link.textContent='Перейти в личный кабинет ФТС ↗';
  const note=document.createElement('p');
  note.textContent='Личные отметки по квитанциям сохраняются в черновике. Сервис не проверяет зачисление денег.';
  panel.append(heading,estimatePanel(draft,onChange,automatic));
  if(automatic){
    const add=document.createElement('button');add.textContent='Добавить техническое заключение';add.onclick=uploader.pick;
    panel.append(add);
  }
  if(training){
    hint.textContent='Учебный расчёт. Реальные платежи в примере отключены. Можно потренироваться отмечать полученные квитанции.';
    panel.append(hint);
  }else panel.append(hint,link);
  const pay=document.createElement('a');
  pay.href='https://payservice.ippay.ru/SearchTPO.aspx';
  pay.target='_blank';
  pay.rel='noopener noreferrer';
  pay.textContent='Оплатить квитанцию через IPPAY ↗';
  const info=document.createElement('p');
  info.textContent='После оформления таможенного приходного ордера найдите квитанцию у оператора. Сверьте плательщика, сумму и ранее внесённые авансы. Данные из черновика не передаются.';
  const help=document.createElement('a');
  help.href='https://www.payhd.ru/private-individuals/servis-ippay';
  help.target='_blank';
  help.rel='noopener noreferrer';
  help.textContent='Инструкция оператора ↗';
  if(!training)panel.append(info,pay,' ',help,note);
  for(const [key,text] of [['_receiptDuty','Пошлины и налоги'],['_receiptFee','Таможенный сбор'],['_receiptRecycling','Утилизационный сбор']]){
    const label=document.createElement('label');
    const check=document.createElement('input');
    check.type='checkbox';
    check.checked=draft[key]==='yes';
    check.onchange=()=>{
      draft[key]=check.checked?'yes':'';
      onChange();
    };
    label.append(check,text+' · есть квитанция');
    panel.append(label);
  }
  return panel;
}
const modeSlot='ptd-full-form:'+(training?'sample':'draft');
let fullForm=false;
try{fullForm=sessionStorage.getItem(modeSlot)==='yes'}catch{}
function filterQuestions(reveal){
  const panel=el('question-mode');
  panel.hidden=page===groups.length-1;
  if(panel.hidden)return;
  const issues=new Map(finalIssues(data));
  let remaining=0;
  for(const row of el('inputs').children){
    const key=row.dataset.question;
    if(!key)continue;
    const input=el('field-'+key),message=issues.get(key)||'';
    const needed=!!message||input.required&&!input.value.trim()||!!input.value&&!input.validity.valid;
    if(needed)remaining++;
    row.hidden=!fullForm&&!needed&&key!==reveal&&!row.contains(document.activeElement);
    const error=row.querySelector('.question-error');
    error.hidden=!message;
    if(error.textContent!==message)error.textContent=message;
    if(message){input.setAttribute('aria-invalid','true');input.setAttribute('aria-describedby',error.id)}
    else{input.removeAttribute('aria-invalid');input.removeAttribute('aria-describedby')}
  }
  const summary=el('review-values');
  const filled=fields.filter(f=>f.group===groups[page]&&data[f.key]?.trim());
  summary.hidden=fullForm||!filled.length;
  const signature=JSON.stringify(filled.map(f=>[f.key,data[f.key]]));
  if(summary._signature!==signature){
    summary._signature=signature;
    const dl=summary.querySelector('dl');dl.replaceChildren();
    for(const f of filled){
      const dt=document.createElement('dt'),dd=document.createElement('dd'),edit=document.createElement('button');
      dt.textContent=f.label;edit.textContent=data[f.key];edit.type='button';
      edit.setAttribute('aria-label','Изменить поле «'+f.label+'» — '+data[f.key]);
      edit.onclick=()=>focusField(f.key);dd.append(edit);dl.append(dt,dd);
    }
  }
  const toggle=el('show-all-fields');
  toggle.textContent=fullForm?'Только оставшиеся вопросы':'Показать всю анкету';
  toggle.setAttribute('aria-pressed',String(fullForm));
  const text=remaining?'Осталось в разделе — '+remaining:'Все обязательные поля раздела заполнены';
  if(el('question-count').textContent!==text)el('question-count').textContent=text;
  el('question-help').textContent=fullForm?'Видны все поля. Обязательные отмечены звёздочкой.':'Для просмотра заполненных и необязательных полей откройте всю анкету.';
}
el('show-all-fields').onclick=()=>{
  fullForm=!fullForm;
  try{sessionStorage.setItem(modeSlot,fullForm?'yes':'no')}catch{}
  filterQuestions();
};
// Wait until a pointer click has landed before collapsing the previous row.
let pointing=false;
document.addEventListener('pointerdown',()=>{pointing=true},true);
for(const event of ['pointerup','pointercancel'])document.addEventListener(event,()=>{
  pointing=false;
  if(el('inputs').dataset.waiting){
    delete el('inputs').dataset.waiting;
    setTimeout(()=>filterQuestions(),0);
  }
},true);
el('inputs').addEventListener('focusout',event=>{
  if(!event.target.closest('[data-question]'))return;
  if(pointing)el('inputs').dataset.waiting='yes';
  else setTimeout(()=>filterQuestions(),0);
});
function render(){
  displayStage();
  completion();
  el('steps').replaceChildren(...groups.slice(0,-1).map((name,i)=>{
    const b=document.createElement('button');b.textContent=name;if(i===page)b.setAttribute('aria-current','step');
    b.onclick=()=>go(i);return b;
  }));
  el('counter').textContent='Раздел '+(page+1)+' из '+(groups.length-1);
  el('back').parentNode.append(el('next'));
  el('heading').textContent=groups[page];el('inputs').replaceChildren();
  const last=page===groups.length-1;
  el('question-mode').hidden=last;
  el('review-values').hidden=last;
  el('review-values').open=false;
  el('next').textContent=last?'Скачать PDF':'Далее';el('back').hidden=false;
  el('back').textContent=stage===4?'К расчёту':stage===3?'К данным':page===0?'К загрузке':'Назад';
  if(page===groups.length-2)el('next').textContent='Далее к расчёту';
  if(last){
    el('counter').textContent='Шаг '+stage+' из 4';
    el('heading').textContent=stage===3?'Расчёт платежей':'Получение документов';
  }
  if(automatic&&!last){
    el('question-mode').hidden=true;
    const block=document.createElement('div');block.className='wide automatic-data';
    const keys=fields.filter(f=>f.group===groups[page]).map(f=>f.key);
    if(page===0)keys.push('_issuer','_inn');
    if(page===1)keys.push('_powerKw','_fuel','_category','_mass','_motorId');
    if(page===2)keys.push('_crossing','_post','_code');
    block.append(valuesList(data,keys,uploader.retake));
    const hints=pageHints(data);
    for(const text of (page===0?hints.passport:page===1?[...hints.vehicle,...hints.invoice]:[])){
      const message=document.createElement('p');message.textContent=text;block.append(message);
    }
    if(page===2){
      const note=document.createElement('p');note.textContent='Дата заполнения ставится автоматически при первом распознавании. Дата пересечения границы берётся только из документа.';
      block.append(note);
    }
    const add=document.createElement('button');add.textContent='Добавить страницу документа';add.onclick=uploader.pick;block.append(add);
    if(page===0&&keys.some(k=>data['_guide_'+k]==='passport')){
      const retry=document.createElement('button');retry.textContent='Заменить паспорт по новому снимку';
      retry.onclick=uploader.replacePassport;block.append(retry);
    }
    el('inputs').append(block);
    return;
  }
  if(stage===3){
    el('next').textContent='К получению документов';
    el('inputs').append(paymentPanel(data,changed));
    return;
  }
  if(last){
    const dl=document.createElement('dl');
    for(const f of fields){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=f.label;dd.textContent=data[f.key]||'—';dl.append(dt,dd)}
    const panel=finishPanel(data,focusField);panel.querySelector('h3').after(el('next'));
    const all=document.createElement('details'),summary=document.createElement('summary');all.className='wide';summary.textContent='Все сведения декларации';all.append(summary,dl);
    if(automatic){
      for(const b of panel.querySelectorAll('button:not(#next)'))if(b.textContent.startsWith('Заполнить:'))b.textContent=b.textContent.replace('Заполнить:','Загрузить страницу для поля');
      el('inputs').append(panel,kitPanel(()=>data,changed,uploader.pick),all);
    }else el('inputs').append(panel,kitPanel(()=>data,changed),reviewExtras(data,(values,redraw)=>{Object.assign(data,values);changed();if(redraw)render()}),all);
    return;
  }
  for(const f of fields.filter(f=>f.group===groups[page])){
    const label=document.createElement('label'),input=document.createElement(f.options?'select':f.type==='textarea'?'textarea':'input');
    label.textContent=f.label+(f.required?' *':'');input.id='field-'+f.key;
    const hint={surname:'family-name',name:'given-name',patronymic:'additional-name'}[f.key];
    if(hint)input.autocomplete=hint;
    if(f.options){input.append(new Option('Выберите…',''));for(const o of f.options)input.append(new Option(o.label??o,o.value??o))}
    else if(input.tagName==='INPUT')input.type=f.type||'text';
    if(f.maxLength)input.maxLength=f.maxLength;else if(!f.options)input.maxLength=400;
    if(f.pattern)input.pattern=f.pattern;if(f.placeholder)input.placeholder=f.placeholder;
    if(input.type==='number'){input.min=f.key==='price'?'0.01':'0';input.step=f.key==='price'?'any':'1'}
    input.required=!!f.required;input.value=data[f.key]??'';
    input.oninput=()=>{data[f.key]=input.value;if(data['_guide_'+f.key])data['_guide_'+f.key]='';data._resume=f.key;data['_excerpt_'+f.key]='';if(data['_source_'+f.key])data['_source_'+f.key]='';if(data._gel&&['price','currency'].includes(f.key))data._gel='';changed()};
    label.append(input);el('inputs').append(label);
    if(!training&&photoField(f.key)){
      const button=document.createElement('button');button.type='button';button.className='field-photo-link';button.textContent='Доснять телефоном';
      button.setAttribute('aria-label','Доснять телефоном · '+f.label);button.onclick=()=>shareDraft(true,f);label.after(button);const wrap=document.createElement('div');label.before(wrap);wrap.append(label,button);
    }
    if(f.key==='signedDate'){
      const today=document.createElement('button');today.textContent='Указать сегодня';today.type='button';
      today.onclick=()=>{input.value=localDate();input.oninput();filterQuestions()};
      const wrapper=document.createElement('div');label.after(wrapper);wrapper.append(label,today);
    }
    const row=el('inputs').lastElementChild;
    row.dataset.question=f.key;
    const error=document.createElement('small');error.className='question-error';error.id='error-'+f.key;
    row.append(error);
    input.addEventListener('input',()=>filterQuestions(f.key));
  }
  filterQuestions();
}
function go(i){
  if(i===groups.length-1){openStage(4);return}
  stage=2;reviewPage=page=i;render();el('heading').scrollIntoView({block:'nearest'})}
function focusField(key){if(automatic){uploader.pick();return}const f=fields.find(field=>field.key===key);if(f){go(groups.indexOf(f.group));filterQuestions(key);el('field-'+key).focus()}}
el('back').onclick=()=>stage>2?openStage(stage-1):page?go(page-1):openStage(1);
el('next').onclick=async()=>{
  if(stage===3){openStage(4);return}
  if(page===groups.length-2){openStage(3);return}
  if(page<groups.length-1){go(page+1);return}
  for(const f of fields){
    const value=data[f.key]??'';
    if((f.required&&!value.trim())||(value&&f.pattern&&!new RegExp('^(?:'+f.pattern+')$').test(value))){
      if(automatic){uploader.pick();return}
      go(groups.indexOf(f.group));const input=el('field-'+f.key);input.focus();input.reportValidity();return
    }
  }
  const problems=finalIssues(data);
  if(problems.length){const [field,message]=problems[0];focusField(field);issue(message);return}
  const next=el('next');next.disabled=true;next.textContent='Создаём PDF…';issue('');
  try{
    const values=pdfValues(data);await printForm(values);
    data._lastPdf=JSON.stringify({values,at:new Date().toISOString()});changed();render();await serial(save);
  }catch(e){issue(e.message)}finally{next.disabled=false;next.textContent=page===groups.length-1?'Скачать PDF':'Далее'}
};
async function encrypt(obj,encryptionKey=key){
  const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},encryptionKey,encoder.encode(JSON.stringify(obj)));
  const bytes=new Uint8Array(12+cipher.byteLength);bytes.set(iv);bytes.set(new Uint8Array(cipher),12);
  return btoa(Array.from(bytes,x=>String.fromCharCode(x)).join(''));
}
function remember(){history.replaceState(null,'','#'+secret);localStorage.setItem('auto-draft',secret);trackCar(secret,base);refreshCars()}
let removing=false,activeDraftRequest;
async function draftRequest(url,options){
  const controller=new AbortController();
  const background=url===endpoint&&options.method!=='DELETE';
  if(background){
    if(removing)throw new TypeError('Удаление черновика');
    activeDraftRequest=controller;
  }
  const timer=setTimeout(()=>controller.abort(),options.method==='DELETE'?5000:9000);
  try{
    const response=await fetch(url,{...options,signal:controller.signal});
    if(response.status>=500)throw new TypeError('Сервер черновиков недоступен.');
    return response;
  }catch{
    throw new TypeError('Нет связи с сервером черновиков. Попробуйте позже.');
  }finally{clearTimeout(timer);if(activeDraftRequest===controller)activeDraftRequest=null}
}
async function read(){
  const r=await draftRequest(endpoint,{cache:'no-store'});if(!r.ok){if(r.status===404){
    try{await clearLocal(secret);await (await import('./checkpoint.js')).forgetCheckpoint(secret);forgetCar(secret)}catch{/* Keep the device entry so the user can retry local cleanup. */}
    refreshCars()
  }throw Error(r.status===404?'Черновик удалён, истёк или ссылка неверна.':'Не удалось загрузить черновик. Проверьте соединение.')}
  const obj=await r.json(),bytes=unpack(obj.blob);
  return {version:obj.version,data:JSON.parse(decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},key,bytes.slice(12))))};
}
async function mergeRemote(){
  const remote=await read();if(removing||remote.version===version)return;
  const keys=new Set([...Object.keys(base),...Object.keys(data),...Object.keys(remote.data)]);
  const syncLabel=k=>k==='_motor'?'Тип двигателя':k.startsWith('_guide_')?'Документ для автозаполнения':Object.hasOwn(extra,k)?extra[k]:k==='_powerKw'?'Мощность, кВт':metadataLabel(k);
  const synced=[...fields,...Array.from(keys).filter(k=>syncLabel(k)).map(key=>({key,label:syncLabel(key)}))];
  const clashes=synced.filter(f=>f.key!=='_resume'&&data[f.key]!==base[f.key]&&remote.data[f.key]!==base[f.key]&&data[f.key]!==remote.data[f.key]);
  const merged={...remote.data};for(const f of synced)if(data[f.key]!==base[f.key])merged[f.key]=data[f.key];
  if(clashes.length){
    blocked=true;status('Конфликт версий');
    const message=document.createElement('div');message.textContent='Изменены на двух устройствах: '+clashes.map(f=>f.label).join(', ')+'. Выберите значения для этих полей.';
    const other=document.createElement('button');other.textContent='Взять с другого устройства';
    const choices=new Map();
    for(const f of clashes.filter(f=>!f.key.startsWith('_'))){
      const label=document.createElement('label'),select=document.createElement('select');label.textContent=f.label;
      select.add(new Option('На этом устройстве · '+(data[f.key]||'пусто'),'local'));
      select.add(new Option('На другом · '+(remote.data[f.key]||'пусто'),'remote'));
      label.append(select);message.append(label);choices.set(f.key,select);
    }
    const resolve=local=>{for(const f of clashes)if(!local||choices.get(f.key)?.value==='remote')merged[f.key]=remote.data[f.key];
      for(const [k,s] of choices){const chosen=local&&s.value==='local'?data:remote.data;
        for(const prefix of ['_source_','_excerpt_'])merged[prefix+k]=chosen[prefix+k]||'';
        if(['price','currency'].includes(k))merged._gel=chosen._gel||'';
      }
      finish();blocked=false;el('modal').close();serial(save)};
    other.onclick=()=>resolve(false);message.append(document.createElement('br'),other);
    if(el('modal').open)el('modal').close();modal('Какую версию сохранить?',message,'Сохранить выбор',()=>resolve(true));return;
  }
  finish();
  function finish(){
    version=remote.version;base=remote.data;data=merged;dirty=JSON.stringify(data)!==JSON.stringify(base);trackCar(secret,base);refreshCars();render();
    keepLocal();
    if(captureStart!==null&&version>captureStart&&el('modal').open&&(!captureTarget||remote.data._fieldPhoto===captureTarget.id)){
      const target=captureTarget;
      el('modal').close();el('scan-feedback').textContent='Черновик обновлён с другого устройства. Проверьте полученные сведения.';
      if(automatic){reviewPage=0;openStage(2)}else if(target)focusField(target.field.key);
    }
  }
}
async function save(){
  if(removing||el('modal').dataset.deletion)return false;
  if(training){
    await keepLocal();
    dirty=!locallySaved;
    status(locallySaved?'Учебный черновик':'Изменения только на экране');
    return;
  }
  if(blocked)return;
  if(!dirty&&version)return;
  const snapshot={...data};status('Сохранение…');
  let r;
  try{r=await draftRequest(endpoint,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({version,blob:await encrypt(snapshot)})})}
  catch(error){
    if(removing)return false;
    if(!version)dirty=true;
    await keepLocal();if(!locallySaved)throw error;
    remember();status('Сохранено на устройстве');
    syncNote.textContent=' · Синхронизация недоступна';
    return false;
  }
  if(removing)return false;
  if(r.status===409){await mergeRemote();if(!blocked)return save();return}
  if(!r.ok)throw Error('Сохранение не удалось. Изменения остались на этом экране. Повторите после восстановления связи.');
  version=(await r.json()).version;base=snapshot;remember();dirty=JSON.stringify(data)!==JSON.stringify(base);issue('');status(dirty?'Есть изменения':'Сохранено');await keepLocal();if(dirty)return save();syncNote.textContent=' · Доступно на других устройствах';
}
function shareDraft(cameraMode,field){return serial(async()=>{
  const trigger=el(cameraMode?'photo-phone':'share');
  const label=trigger.textContent;
  trigger.disabled=true;trigger.textContent='Проверяем связь…';
  let saved;
  try{saved=await save()}finally{trigger.disabled=false;trigger.textContent=label}
  if(blocked)return;
  if(saved===false||dirty||!version){
    const message=document.createElement('p');
    message.textContent='Черновик сохранён в этом браузере. Для передачи на другое устройство нужна связь с сервером. Можно продолжить здесь.';
    modal('Не удалось создать ссылку',message,'Повторить',()=>{el('modal').close();shareDraft(cameraMode,field)});
    return;
  }
  const body=document.createElement('div'),input=document.createElement('input');input.readOnly=true;input.value=location.href;input.setAttribute('aria-label','Секретная ссылка');
  if(cameraMode){input.value+='/camera';captureStart=version}
  if(field){captureTarget={field,id:hex(crypto.getRandomValues(new Uint8Array(8)))};input.value+='/'+field.key+'/'+captureTarget.id}
  const guide=document.createElement('p');guide.textContent='Наведите камеру телефона на QR-код или скопируйте ссылку. Любой, у кого есть код или ссылка, сможет открыть и изменить черновик.';
  if(cameraMode)guide.textContent='Сканируйте код на телефоне. Нажмите «Сфотографировать страницу» и проверьте результат. Этот экран обновится автоматически. Код даёт доступ к черновику.';
  if(field)guide.textContent='Сканируйте своим телефоном. Откроется съёмка для поля «'+field.label+'». После подтверждения вы вернётесь к этому полю здесь. Ссылка даёт доступ к черновику.';
  body.append(guide,input);
  modal(cameraMode?'Добавить фото с телефона':'Продолжить на другом устройстве',body,'Копировать ссылку',async()=>{try{await navigator.clipboard.writeText(input.value);el('confirm').textContent='Скопировано'}catch{input.focus();input.select()}});
  try{
    const {default:createQr}=await import('./qr-generator.js');
    const qr=createQr(0,'M');qr.addData(input.value);qr.make();
    const image=document.createElement('img');image.className='draft-qr';image.alt='QR-код для открытия этого черновика';
    // Keep each module on a whole CSS pixel grid, including the quiet zone.
    image.style.setProperty('--qr-cells',String(qr.getModuleCount()+8));
    image.src=qr.createDataURL(6,24);input.before(image);
  }catch{guide.textContent='QR-код недоступен. Скопируйте ссылку и откройте её на другом устройстве. Любой, у кого есть ссылка, сможет изменить черновик.'}
})}
el('share').onclick=()=>shareDraft(false);
el('photo-phone').onclick=()=>shareDraft(true);
el('modal').addEventListener('close',()=>{captureStart=null;captureTarget=null;el('confirm').disabled=false});
el('reuse').onclick=()=>serial(async()=>{
  await save();if(blocked)return;
  const title='Новая декларация с моими данными',body=document.createElement('div');
  body.textContent='Выберите сведения для новой декларации. Исходный черновик останется доступен по прежней ссылке.';
  const selected=[];
  for(const field of ownerKeys.filter(f=>data[f.key])){
    const label=document.createElement('label'),check=document.createElement('input');
    check.type='checkbox';check.checked=!['_post','_code'].includes(field.key);label.className='owner-choice';
    const value=data[field.key];label.append(check,field.label+' — '+value);body.append(label);
    selected.push({check,key:field.key,value});
  }
  const error=document.createElement('p');error.setAttribute('role','alert');body.append(error);
  modal(title,body,'Создать декларацию',async()=>{
    const copy=Object.fromEntries(selected.filter(s=>s.check.checked).map(s=>[s.key,s.value]));
    if(!Object.keys(copy).length){error.textContent='Отметьте хотя бы одно поле.';return}
    el('confirm').disabled=el('close').disabled=true;
    const preventCancel=e=>e.preventDefault();el('modal').addEventListener('cancel',preventCancel);
    try{
      const raw=crypto.getRandomValues(new Uint8Array(32));
      const newKey=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);
      const id=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)));
      const r=await draftRequest('https://industries-partnerships-flower-bonus.trycloudflare.com/api/drafts/'+id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:0,blob:await encrypt(copy,newKey)})});
      if(!r.ok)throw Error();
      history.pushState(null,'','#'+hex(raw));location.reload();
    }catch{error.textContent='Не удалось создать декларацию. Проверьте соединение и повторите.'}
    finally{el('confirm').disabled=el('close').disabled=false;el('modal').removeEventListener('cancel',preventCancel)}
  });
});
el('remove').onclick=()=>{
  const dialog=el('modal'),confirm=el('confirm'),close=el('close');
  const message=document.createElement('p'),body=document.createElement('div');
  const local=document.createElement('button');
  const localOnly=!version;
  local.type='button';local.id='delete-local';local.textContent='Удалить только в этом браузере';
  local.hidden=true;message.setAttribute('role','status');body.append(message,local);
  message.textContent=localOnly?
    'Удалим черновик только из этого браузера. Если на сервере есть копия, она останется. Скачанные файлы сохранятся.':
    'Черновик будет удалён с сервера и из этого браузера. Старая ссылка перестанет работать. Скачанные файлы останутся.';
  dialog.dataset.deletion='yes';
  const prevent=e=>{if(removing)e.preventDefault()};
  dialog.addEventListener('cancel',prevent);
  dialog.addEventListener('close',()=>{
    delete dialog.dataset.deletion;
    dialog.removeEventListener('cancel',prevent);
    if(ready&&dirty&&!removing&&!blocked)serial(save);
  },{once:true});
  function run(onlyHere){
    if(removing)return;
    removing=true;
    clearTimeout(timer);
    confirm.disabled=close.disabled=local.disabled=true;
    confirm.textContent='Удаляем…';
    message.textContent=onlyHere?'Удаляем данные из браузера…':'Удаляем черновик с сервера…';
    activeDraftRequest?.abort();
    serial(async()=>{
      if(!onlyHere){
        try{
          const r=await draftRequest(endpoint,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({version})});
          if(r.status===409){
            removing=false;confirm.disabled=close.disabled=false;dialog.close();
            issue('Черновик изменился. Проверьте обновления перед удалением.');
            await mergeRemote();return;
          }
          if(!r.ok&&r.status!==404)throw Error();
        }catch{
          message.textContent='Сервер не подтвердил удаление. Повторите попытку или удалите только местную копию. На других устройствах черновик может остаться.';
          confirm.textContent='Повторить';local.hidden=false;
          removing=confirm.disabled=close.disabled=local.disabled=false;
          return;
        }
      }
      ready=false;dirty=false;
      try{
        await localQueue;
        await clearLocal(secret);
        await (await import('./checkpoint.js')).forgetCheckpoint(secret);
        forgetCar(secret);
        sessionStorage.removeItem(stageSlot());
        sessionStorage.removeItem(stageSlot()+':coach');
        restart();
      }catch{
        const panel=el('scenario');
        dialog.close();el('editor').hidden=true;panel.hidden=false;
        panel.textContent=(onlyHere?'':'На сервере черновика больше нет. ')+'Не удалось полностью очистить локальные данные. Проверьте разрешения браузера на хранение данных сайта.';
      }
    });
  }
  local.onclick=()=>run(true);
  modal(localOnly?'Удалить черновик из браузера?':'Удалить черновик?',body,'Удалить',()=>run(localOnly));
};
el('modal').addEventListener('close',()=>{if(blocked){blocked=false;serial(save)}});
async function sync(){if(ready&&!blocked&&!removing&&!el('modal').dataset.deletion){if(dirty)await save();else if(version){await mergeRemote();status('Сохранено');issue('')}}}
window.addEventListener('focus',()=>serial(sync));window.addEventListener('online',()=>serial(sync));
setInterval(()=>{if(!document.hidden)serial(sync)},10000);
window.addEventListener('beforeunload',e=>{if(dirty&&!locallySaved){e.preventDefault();e.returnValue=''}});
async function init(){
  if(!crypto.subtle)throw Error('Откройте сайт через HTTPS для защищённой работы.');
  const explicitNew=training||new URLSearchParams(location.search).get('new')==='1'&&!location.hash;
  if(training){
    data=emptyTrial?{_training:'yes'}:{...exampleDraft};
    try{
      const cached=JSON.parse(sessionStorage.getItem(sampleSlot));
      if(cached?._training==='yes')data=cached;
    }catch{}
    el('sample-info').hidden=false;
    el('examples').hidden=true;
    el('reset-example').onclick=()=>{
      sessionStorage.removeItem(sampleSlot);if(emptyTrial)sessionStorage.removeItem(stageSlot());
      location.reload();
    };
  }
  if(explicitNew&&!training){history.replaceState(null,'',location.pathname);sessionStorage.removeItem('ptd-route:new')}
  const switchTo=target=>serial(async()=>{
    if(dirty)await save();if(blocked)return;
    if(target){history.pushState(null,'','#'+target);location.reload()}
    else location.assign(location.pathname+'?new=1');
  });
  el('home-link').onclick=event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();switchTo(null);
  };
  refreshCars=setupCars(()=>secret,switchTo,()=>switchTo(null),token=>{
    const body=document.createElement('p');body.textContent='Список и незаконченная сверка на этом устройстве будут очищены для выбранного авто. Сохраните ссылку, если хотите открыть декларацию позже.';
    modal('Убрать этот автомобиль с устройства?',body,'Убрать',async()=>{
      try{await clearLocal(token);await (await import('./checkpoint.js')).forgetCheckpoint(token);forgetCar(token);if(localStorage.getItem('auto-draft')===token)localStorage.removeItem('auto-draft');refreshCars();el('modal').close()}
      catch{body.textContent='Локальную копию удалить не удалось. Попробуйте ещё раз.'}
    });
  });refreshCars();
  const fragment=location.hash.slice(1),targetRoute=/^[a-f0-9]{64}\/camera\/([a-zA-Z]+)\/([a-f0-9]{16})$/.exec(fragment);
  const targetField=targetRoute&&photoField(targetRoute[1]);
  const cameraMode=Boolean(targetField)||/^[a-f0-9]{64}\/camera$/.test(fragment),reuseMode=/^[a-f0-9]{64}\/reuse$/.test(fragment);
  secret=(cameraMode||reuseMode?fragment.slice(0,64):fragment)||(!explicitNew&&localStorage.getItem('auto-draft'));
  const fresh=!secret;
  if(fresh)secret=hex(crypto.getRandomValues(new Uint8Array(32)));
  if(!/^[a-f0-9]{64}$/.test(secret))throw Error('Некорректная ссылка на черновик.');
  const raw=Uint8Array.from(secret.match(/../g),x=>parseInt(x,16));
  key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
  endpoint='https://industries-partnerships-flower-bonus.trycloudflare.com/api/drafts/'+hex(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)));
  if(!fresh){
    const cached=await localCopy().catch(()=>null);
    if(cached?.dirty){version=cached.version;base=cached.base;data=cached.data;dirty=true;locallySaved=true}
    else{
      let remote;
      try{remote=await read()}catch(e){if(!cached||!(e instanceof TypeError))throw e;remote=cached;syncNote.textContent=' · Копия на этом устройстве'}
      version=remote.version;data=remote.data;base={...data};keepLocal();
    }
  }
  if(!cameraMode&&!reuseMode){
    try{
      const [saved,index]=JSON.parse(sessionStorage.getItem(stageSlot())||'[]');
      if([1,2,3,4].includes(saved)&&Number.isInteger(index)&&index>=0&&index<groups.length-1){
        stage=saved;reviewPage=index;page=stage>=3?groups.length-1:index;
      }else if(!fresh&&!training){stage=2}
    }catch{}
  }
  el('editor').hidden=false;
  if(!fresh)remember();
  const applyValues=(values,persist=false)=>{
    if(values._fieldPhoto){const f=fields.find(f=>Object.hasOwn(values,f.key));if(f)values['_photoEvent_'+f.key]=values._fieldPhoto}
    for(const key of Object.keys(values))if(data['_guide_'+key])values['_guide_'+key]='';
    journal(data,values);values._resume=fields.find(f=>Object.hasOwn(values,f.key))?.key||'';
    Object.assign(data,values);changed();const field=fields.find(f=>Object.hasOwn(values,f.key));go(groups.indexOf(field.group));
    issue('');el('scan-feedback').textContent='Добавлено полей: '+fields.filter(f=>Object.hasOwn(values,f.key)).length+'. Можно выбрать следующий документ.';
    if(persist)return serial(save).then(()=>{if(!version||dirty||blocked)throw Error('Сохранение не подтверждено. Проверьте соединение и повторите.')});
  };
  if(automatic){
    document.body.classList.add('auto-only');
    el('editor').querySelector('.import-panel').hidden=true;
    el('review-tools').hidden=true;
    el('manual-start').textContent='К проверке данных';
    el('choose-kit').textContent='Выбрать все документы';
    el('choose-kit').title='Сервис распознает страницы, заполнит черновик и покажет результат.';
    document.querySelector('.upload-box p').textContent='Выберите сразу все фото, PDF, DOCX, XLS, XLSX или ZIP одного автомобиля. Мы распределим страницы и подскажем, чего не хватает.';
    el('photo-phone').textContent='Загрузить с телефона по QR-коду';
    el('manual-start').before(el('photo-phone'));
    if(emptyTrial){
      const samples=document.createElement('section');samples.className='journey training-files';
      const title=document.createElement('h2');title.textContent='Попробуйте на учебных документах';samples.append(title);
      const note=document.createElement('p');note.textContent='Начните с паспорта. Нажмите на образец, чтобы распознать его так же, как загруженный файл.';samples.append(note);
      const group=document.createElement('div');samples.append(group);
      for(const [name,title] of [['passport-ru.png','1. Паспорт'],['vehicle-ge-en.png','2. Техпаспорт'],['invoice-usd.pdf','3. Инвойс']]){
        const btn=document.createElement('button');btn.textContent=title;
        btn.onclick=async()=>{
          if(el('choose-kit').disabled)return;
          for(const b of group.children)b.disabled=true;
          try{
            const r=await fetch('./training/'+name);
            if(!r.ok)throw Error();
            await uploader.load([new File([await r.blob()],name,{type:name.endsWith('pdf')?'application/pdf':'image/png'})]);
          }catch{note.textContent='Образец не загрузился. Повторите попытку.'}
          finally{for(const b of group.children)b.disabled=false}
        };
        group.append(btn);
      }
      el('upload-guide').before(samples);
      el('sample-info').querySelector('h2').textContent='Проверка автозаполнения';
      el('sample-info').querySelector('p').textContent='Используйте только вымышленные данные. Результат хранится в этой вкладке.';
      el('reset-example').textContent='Очистить пример';
    }
    uploader=setupAutomatic(()=>data,patch=>{
      Object.assign(data,patch);changed();render();
    },localDate,()=>openStage(1),()=>{reviewPage=0;openStage(2)},task=>{reviewTask=task;refreshReadiness()});
  }else setupKitImport(()=>data,patch=>{
    if(data._gel&&['price','currency'].some(k=>patch[k]&&patch[k]!==data[k]))patch._gel='';
    journal(data,patch);
    for(const key of Object.keys(patch)){
      for(const prefix of ['_source_','_excerpt_','_photoEvent_'])if(data[prefix+key])data[prefix+key]='';
    }
    Object.assign(data,patch);
    changed();render();
  },localDate,()=>{const f=missingFields()[0];if(f)focusField(f.key);else openStage(2)},task=>{reviewTask=task;refreshReadiness()});
  setupImport(()=>data,applyValues,()=>ready&&!blocked&&(!dirty||(locallySaved&&location.hash==="#"+secret))&&
    !document.querySelector('dialog[open], #kit-import input[type=file]:disabled, video[src]')&&
    !document.activeElement?.matches('input,textarea,select,[contenteditable=true]'));
  refreshActions=setupActions(()=>data,values=>{Object.assign(data,values);changed();render()},focusField);
  const openBatch=setupBatch(()=>data,applyValues,{getSecret:()=>secret,ensureDraft:async()=>{
    await serial(save);if(!version||blocked||dirty)throw Error('Сначала сохраните черновик и повторите.');return secret;
  }});
  setupTrip(()=>data,()=>secret,snapshot=>{data._lastPdf=JSON.stringify({values:snapshot,at:new Date().toISOString()});changed();render()});
  setupRoadReady(()=>data,()=>secret,async()=>{
    if(!version)dirty=true;
    await keepLocal();const copy=await localCopy();
    if(!locallySaved||!copy||JSON.stringify(copy.data)!==JSON.stringify(data))throw Error('Копия устарела.');
    remember();
  },focusField);
  const exchangePanel=setupExchange({getData:()=>data,getSecret:()=>secret,ensureDraftId:async()=>{
    await serial(save);if(!version||dirty||blocked)throw Error('Сначала сохраните черновик и повторите.');
    return endpoint.slice(endpoint.lastIndexOf('/')+1);
  },saveEntry:async(k,v)=>{
    data[k]=v;changed();await serial(save);if(!version||dirty||blocked)throw Error('Сначала сохраните черновик и повторите.')
  },focusField});
  const visitSlot='ptd-visits:'+endpoint.split('/').pop(),generation=historyGeneration;
  refreshOverview=setupVisitOverview({getData:()=>data,focusField,showPrint:()=>go(groups.length-1),
    showDifference:key=>{go(groups.length-1);el('pdf-change-'+key)?.focus()},
    openRecord:(id,inspect)=>exchangePanel.openRecord(id,inspect),history:{
      load:()=>localCopy(visitSlot),save:async text=>{
        const record=JSON.parse(text),blob=await encrypt(record);
        if(generation===historyGeneration)localStorage.setItem(visitSlot,blob);
      }
    }});
  refreshGaps=setupGaps(()=>data,focusField,()=>openBatch(),()=>{data.signedDate=localDate();changed();render()});
  el('add-batch').disabled=el('photo-phone').disabled=false;
  el('add-batch').onclick=()=>openBatch();
  setupIntake(automatic?(_,files)=>uploader.load([...files]):openBatch,secret,explicitNew);
  ready=true;el('missing').disabled=el('share').disabled=el('remove').disabled=el('next').disabled=false;render();status(fresh?'Новый черновик':'Сохранено');
  if(training){
    status('Учебный черновик');
    for(const id of ['cars','share','photo-phone','remove','reuse','exchange-tools'])el(id).hidden=true;
  }
  if(automatic&&!cameraMode&&!reuseMode&&!targetField){
    syncCoach=setupCoach({get:()=>data,load:uploader.load,slot:stageSlot(),first:!training&&!fragment&&stage<=2,
      review:()=>{reviewPage=0;openStage(2)}});
  }
  if(automatic&&cameraMode){openStage(1);el('upload-guide').scrollIntoView();return}
  if(targetField&&!el('editor').hidden)captureField(targetField,()=>data,applyValues,targetRoute[2]);
  else if(cameraMode&&!el('editor').hidden)openBatch(true);
  if(reuseMode&&!el('editor').hidden)el('reuse').click();
  if(dirty){status('Ожидает синхронизации');if(navigator.onLine)serial(save)}
}
window.addEventListener('hashchange',()=>{if(location.hash.slice(1)!==secret)location.reload()});
init().catch(e=>{const panel=el('scenario');panel.hidden=false;panel.replaceChildren();const h=document.createElement('h2');h.textContent='Черновик недоступен';const message=document.createElement('p');message.textContent=e.message;const a=document.createElement('button');a.textContent='Создать новый черновик';a.onclick=restart;panel.append(h,message,a);el('editor').hidden=true});

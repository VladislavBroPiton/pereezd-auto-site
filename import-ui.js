import {fields} from './form.js';
import {evidenceControl,lineAssignmentControl,vinQuestions,vinQuestionControl} from './evidence.js';
import {gelAssistant} from './rates.js';
import {paymentRows,selectedMoney} from './payment-rows.js';
import {dateRows} from './date-rows.js';
import {attachSources} from './return-review.js';
import {liveCapture} from './live-camera.js';


const byId=id=>document.getElementById(id);
const titles={passport:'Паспорт',vehicle:'Документ на авто',invoice:'Договор или инвойс'};
const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});

function watchUpdates(canReload){
  const sw=navigator.serviceWorker;
  const version=document.querySelector('meta[name=ptd-release]')?.content;
  let checking=false,pending='',lastInput=0,retry,reloading=false;
  const activity=()=>{lastInput=Date.now()};
  for(const type of ['pointerdown','keydown','input'])window.addEventListener(type,activity,true);
  const target=new URL(location.href);
  const attempted=target.searchParams.get('_release');
  if(attempted){
    target.searchParams.delete('_release');
    history.replaceState(history.state,'',target);
  }
  function refresh(){
    if(!pending||reloading||document.hidden||!navigator.onLine)return;
    if(Date.now()-lastInput<5000||!canReload()){
      clearTimeout(retry);
      retry=setTimeout(refresh,1500);
      return;
    }
    const url=new URL(location.href);
    url.searchParams.set('_release',pending);
    reloading=true;
    location.replace(url);
  }
  let registration;
  async function check(){
    if(checking||document.hidden||!navigator.onLine||reloading)return;
    checking=true;
    try{
      if(registration&&!registration.installing)registration.update().catch(()=>{});
      const nonce=Date.now();
      const manifest=await fetch('./offline-assets.js?check='+nonce,{cache:'no-store'});
      if(!manifest.ok)return;
      const next=(await manifest.text()).match(/offlineVersion='ptd-shell-([a-f0-9]{14})'/)?.[1];
      if(!next||!version||next===version||next===attempted){pending='';return}
      // A CDN can serve the new manifest before the HTML is deployed.
      const page=await fetch('./index.html?check='+nonce,{cache:'no-store'});
      if(!page.ok||!(await page.text()).includes('name="ptd-release" content="'+next+'"'))return;
      pending=next;
      refresh();
    }catch{}finally{checking=false}
  }
  document.addEventListener('visibilitychange',check);
  window.addEventListener('online',check);
  window.addEventListener('pageshow',e=>{if(e.persisted)check()});
  sw?.addEventListener('controllerchange',check);
  setInterval(check,60000);
  check();
  return sw?.register('/pereezd-auto-site/scan-cache.js',{updateViaCache:'none'}).then(reg=>{registration=reg});
}

export function setupImport(getDraft,applyValues,canReload){
  const update=watchUpdates(canReload);
  if(update){
    update.then(async()=>{
      const registration=await navigator.serviceWorker.ready,editor=byId('editor');
      const prepare=()=>{if(!editor.hidden){observer.disconnect();registration.active?.postMessage('prepare-draft-assets')}};
      const observer=new MutationObserver(prepare);observer.observe(editor,{attributes:true,attributeFilter:['hidden']});prepare();
    }).catch(()=>{});
  }
  const dialog=byId('scan-dialog'),status=byId('scan-status'),results=byId('scan-results'),apply=byId('apply-scan');
  let kind,controller,previewUrl,review=[],original={},evidenceDoc=null,acceptedQuote=null;
  function clearReview(){
    review=[];acceptedQuote=null;results.replaceChildren();apply.hidden=true;status.textContent='';
  }
  function discardSource(){
    controller?.abort();controller=null;evidenceDoc=null;
    byId('scan-source').replaceChildren();if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;
    byId('scan-file').value=byId('scan-camera').value=byId('scan-text').value='';
    byId('paste-box').open=false;clearReview();
  }
  function updateButton(){
    const count=review.filter(r=>r.checkbox.checked).length;
    apply.disabled=!count;apply.textContent=count?'Применить выбранное ('+count+')':'Выберите поля';
  }
  function show(candidates,notes){
    clearReview();original={...getDraft()};
    const byKey=new Map();
    for(const c of candidates){
      const values=byKey.get(c.key)||[];
      if(!values.some(v=>v.value===c.value))values.push(c);
      byKey.set(c.key,values);
    }
    status.textContent=byKey.size?'Проверьте найденные поля и нажмите «Применить выбранное».':'Не удалось уверенно определить поля. Проверьте вид документа, попробуйте другой снимок или заполните поля вручную.';
    for(const note of notes)results.append(node('p',note));
    for(const field of fields){
      const values=byKey.get(field.key);if(!values?.length)continue;
      const row=document.createElement('div');row.className='scan-row';
      const label=document.createElement('label'),checkbox=document.createElement('input');checkbox.type='checkbox';
      checkbox.dataset.check=field.key;label.append(checkbox,document.createTextNode(field.label));row.append(label);
      const editor=document.createElement(field.options?'select':'input');editor.dataset.value=field.key;editor.setAttribute('aria-label',field.label+' из документа');
      if(field.options){for(const v of field.options)editor.append(new Option(v,v))}
      else{editor.type=field.type||'text';editor.maxLength=field.maxLength||400;if(field.pattern)editor.pattern=field.pattern;if(field.type==='number'){editor.min=field.key==='price'?'0.01':'0';editor.step=field.key==='price'?'any':'1'}}
      editor.required=true;editor.value=values[0].value;
      const previous=original[field.key]||'';
      checkbox.checked=values.length===1&&(!previous||previous===editor.value);
      if(values.length>1){
        const select=document.createElement('select');select.setAttribute('aria-label','Варианты для поля '+field.label);
        select.append(new Option('Уточните вариант',''));for(const c of values)select.append(new Option(c.value,c.value));
        editor.value='';select.onchange=()=>{editor.value=select.value};row.append(select);
      }
      if(previous&&previous!==editor.value){
        const from=original['_source_'+field.key],source=from&&JSON.parse(from);
        row.append(node('small',(titles[source?.kind]||'В черновике')+(source?.name?' · '+source.name:'')+': '+previous+'. Выберите поле, если хотите заменить.'));
      }
      row.append(editor,node('small','В документе: '+values.map(c=>c.source).join(' / ').slice(0,480)));
      if(evidenceDoc)for(const candidate of values)row.append(evidenceControl(evidenceDoc,candidate.source,candidate.value));
      results.append(row);review.push({key:field.key,checkbox,editor,options:values});checkbox.onchange=()=>{
        if(['price','currency'].includes(field.key))for(const r of review.filter(r=>['price','currency'].includes(r.key)))r.checkbox.checked=checkbox.checked;
        updateButton();
      };
    }
    const money=review.filter(r=>['price','currency'].includes(r.key));
    if(money.some(r=>!r.checkbox.checked)||money.length!==2)for(const r of money){r.checkbox.checked=false;if(money.length!==2)r.checkbox.disabled=true}
    apply.hidden=!review.length;updateButton();
  }
  async function parse(text,job){
    const {parseDocument}=await import('./scan/parse.js');
    if(job.signal.aborted)return;
    const {candidates,notes,payments,dates}=parseDocument(text,kind);show(candidates,notes);
    const sourcePanel=byId('scan-source');sourcePanel.querySelector('.document-dates')?.remove();
    const datePanel=dateRows(dates,kind,c=>{
      const row=review.find(r=>r.key===c.key);if(!row)return;
      const variant=row.editor.closest('.scan-row')?.querySelector('select');
      if(variant)variant.value=c.value;
      row.editor.value=c.value;row.checkbox.checked=true;row.editor.focus();updateButton();
    });
    if(datePanel)sourcePanel.append(datePanel);
    let paymentsBox;
    function choosePayment(index,q){
      if(job.signal.aborted)return;
      const keep=review.filter(r=>!['price','currency'].includes(r.key)).map(r=>[r.key,r.editor.value,r.checkbox.checked]),baseline=original;
      for(let i=candidates.length-1;i>=0;i--)if(['price','currency'].includes(candidates[i].key))candidates.splice(i,1);
      candidates.push(...selectedMoney(payments[index],q));show(candidates,notes);original=baseline;
      for(const [k,value,checked] of keep){const r=review.find(r=>r.key===k);if(r){r.editor.value=value;r.checkbox.checked=checked}}
      acceptedQuote=q;paymentsBox=paymentRows(payments,index,choosePayment,q);results.prepend(paymentsBox);updateButton();
    }
    if(payments?.length){paymentsBox=paymentRows(payments,null,choosePayment);results.prepend(paymentsBox)}
    if(evidenceDoc){
      evidenceDoc.parsed={candidates};
      const source=byId('scan-source');source.querySelector('[data-line-assignment]')?.remove();
      const correct=candidate=>{
        const keep=new Map(review.map(r=>[r.key,[r.editor.value,r.checkbox.checked]])),base=original;
        const gel=results.querySelector('.gel-helper'),priorQuote=acceptedQuote;
        const currentMoney=review.filter(r=>['price','currency'].includes(r.key)&&!candidates.some(c=>c.key===r.key)&&r.editor.value)
          .map(r=>({key:r.key,value:r.editor.value,source:'Подтверждённый пересчёт'}));
        for(let i=candidates.length-1;i>=0;i--)if(candidates[i].key===candidate.key)candidates.splice(i,1);
        candidates.push(candidate);show([...candidates,...currentMoney.filter(c=>c.key!==candidate.key)],notes);
        original=base;
        for(const row of review)if(row.key!==candidate.key&&keep.has(row.key)){
          const [value,checked]=keep.get(row.key);row.editor.value=value;row.checkbox.checked=checked&&!row.checkbox.disabled;
        }
        if(['price','currency'].includes(candidate.key)){
          const pair=review.filter(r=>['price','currency'].includes(r.key));
          if(pair.length!==2||pair.some(r=>!r.checkbox.checked))for(const r of pair)r.checkbox.checked=false;
        }
        if(paymentsBox)results.prepend(paymentsBox);else if(gel)results.prepend(gel);acceptedQuote=priorQuote;updateButton();
      };
      source.querySelector('[data-vin-questions]')?.remove();
      const prompts=document.createElement('div');prompts.dataset.vinQuestions='';
      function redrawVin(){
        prompts.replaceChildren(...vinQuestions(evidenceDoc,[getDraft().vin]).map(q=>vinQuestionControl(evidenceDoc,q,ch=>{
          (evidenceDoc.checkedVin||={})[q.index]=ch;
          correct({...q.c,value:q.vin.slice(0,q.index)+ch+q.vin.slice(q.index+1)});redrawVin();
        })));
      }
      redrawVin();source.append(prompts);
      const control=lineAssignmentControl(evidenceDoc,c=>{correct(c);redrawVin()});
      if(control){control.dataset.lineAssignment='';source.append(control)}
    }
    if(kind==='invoice'&&!payments?.length&&!candidates.some(c=>c.key==='price')){
      function mount(accepted){
        const panel=gelAssistant(text,q=>{
          if(job.signal.aborted)return;
          const keep=new Map(review.filter(r=>!['price','currency'].includes(r.key)).map(r=>[r.key,[r.editor.value,r.checkbox.checked]]));
          const extra=q?['price','currency'].map(key=>({key,value:q[key],source:q.source})):[];
          show([...candidates,...extra],notes.filter(n=>!n.includes('Для лари')));
          for(const row of review)if(keep.has(row.key)){
            const [value,checked]=keep.get(row.key);row.editor.value=value;row.checkbox.checked=checked;
          }
          acceptedQuote=q;updateButton();mount(q);
        },accepted);
        if(panel)results.prepend(panel);
      }
      mount(null);
    }
    status.scrollIntoView({block:'nearest'});
  }
  async function read(file){
    if(!file)return;
    discardSource();const job=controller=new AbortController();
    const src=byId('scan-source');
    if(file.size<=12*1024*1024&&/^image\/(png|jpeg|webp)$/.test(file.type)){
      const img=document.createElement('img');previewUrl=URL.createObjectURL(file);img.src=previewUrl;img.alt='Снимок для сверки';src.append(img);
    }
    status.textContent='Открываем файл…';
    try{
      const {photoWarnings}=await import('./photo-quality.js');
      const warnings=await photoWarnings(file);
      if(job.signal.aborted)return;
      if(warnings.length){
        status.textContent=warnings.join(' ');
        const proceed=node('button','Распознать этот снимок');
        src.append(proceed);
        const accepted=await new Promise(resolve=>{
          const stop=()=>resolve(false);
          job.signal.addEventListener('abort',stop,{once:true});
          proceed.onclick=()=>{job.signal.removeEventListener('abort',stop);resolve(true)};
        });
        proceed.remove();if(!accepted)return;
      }
      const {readDocument}=await import('./scan/read.js');if(job.signal.aborted)return;
      const lines=[];
      const text=await readDocument(file,{progress:msg=>{if(!job.signal.aborted)status.textContent=msg},signal:job.signal,lines});
      if(job.signal.aborted)return;
      evidenceDoc={file,lines};
      if(!previewUrl&&file.type==='application/pdf')previewUrl=URL.createObjectURL(new Blob([file],{type:'application/pdf'}));
      if(previewUrl){
        const link=node('a','Открыть оригинал для сверки');link.href=previewUrl;link.target='_blank';link.rel='noopener noreferrer';src.append(link);
      }
      byId('scan-text').value=text;await parse(text,job);
    }catch(e){if(!job.signal.aborted)status.textContent=e.message||'Не удалось прочитать файл.'}
  }
  byId('choose').onclick=()=>byId('scan-file').click();
  byId('camera').onclick=()=>liveCapture(read,()=>byId('scan-camera').click());
  for(const id of ['scan-file','scan-camera'])byId(id).onchange=e=>read(e.target.files[0]);
  byId('scan-text').addEventListener('input',()=>{
    byId('scan-source').querySelector('.document-dates')?.remove();
    controller?.abort();evidenceDoc=null;clearReview();status.textContent='Нажмите «Найти поля», чтобы проверить обновлённый текст.';
  });
  byId('parse-text').onclick=async()=>{
    controller?.abort();const job=controller=new AbortController();const text=byId('scan-text').value;
    if(!text.trim()){clearReview();status.textContent='Вставьте текст документа.';return}
    try{await parse(text,job)}catch(e){clearReview();status.textContent=e.message}
  };
  apply.onclick=()=>{
    const chosen=review.filter(r=>r.checkbox.checked),values={};
    for(const r of chosen){
      if(!r.editor.reportValidity()||!r.editor.value.trim())return;
      const current=getDraft()[r.key]||'';
      if(current!==(original[r.key]||'')){
        status.textContent='Черновик изменился на другом устройстве. Текущее значение: '+current+'. Проверьте и подтвердите выбор ещё раз.';
        original[r.key]=current;r.editor.focus();return;
      }
      values[r.key]=r.editor.value.trim();
    }
    if(chosen.length){
      const documents=Object.fromEntries(chosen.map(r=>[r.key,{kind,file:evidenceDoc?.file}]));
      for(const row of chosen){
        const selected=row.options.find(c=>c.value===row.editor.value)||row.options[0];
        values['_excerpt_'+row.key]=String(selected?.source||'').slice(0,200);
      }
      applyValues(attachSources(values,documents,acceptedQuote));dialog.close()
    }
  };
  byId('scan-close').onclick=()=>dialog.close();dialog.addEventListener('close',discardSource);
  for(const btn of document.querySelectorAll('[data-kind]')){
    btn.disabled=false;btn.onclick=()=>{kind=btn.dataset.kind;discardSource();byId('scan-title').textContent=titles[kind];dialog.showModal();
    };
  }
}

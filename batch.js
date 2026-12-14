import {fields} from './form.js';
import {parseDocument} from './scan/parse.js';
import {contractChecks} from './scan/assist.js';
import {attachSources} from './return-review.js';
import {liveCapture} from './live-camera.js';
import {setupReviewMemory} from './review-memory.js';
import {evidenceControl,lineAssignmentControl,vinQuestions,vinQuestionControl} from './evidence.js';
import {gelAssistant} from './rates.js';
import {paymentRows,selectedMoney} from './payment-rows.js';
import {dateRows} from './date-rows.js';
import {pageChecklist,neededPages} from './journey.js';
import {pageMatches,pagePreview,pageLabel,renderQuestions,controlQuestion} from './review-queue.js';
import {reopenOriginal} from './originals.js';
import {nextCapture,documentVin,vehicleChoices,belongsToVehicle,fingerprint} from './capture-plan.js';

const kinds={passport:'Паспорт',vehicle:'Документ на авто',invoice:'Договор или инвойс'};
const moneyKeys=['price','currency'];
function element(tag,text){
  const el=document.createElement(tag);if(text)el.textContent=text;return el;
}
function button(text,action){
  const el=element('button',text);el.type='button';el.onclick=action;return el;
}
function classify(text){
  const passport=parseDocument(text,'passport').candidates;
  const invoice=parseDocument(text,'invoice');
  const keys=new Set(invoice.candidates.map(c=>c.key));
  const person=passport.some(c=>['documentNumber','documentType'].includes(c.key))||
    passport.some(c=>c.key==='surname')&&passport.some(c=>c.key==='name');
  const sale=keys.has('price')||invoice.payments?.length||invoice.notes.some(n=>n.includes('валют'))||
    /\binvoice\b|договор\s+купли|инвойс|ნასყიდობის|ინვოისი/iu.test(text);
  const car=keys.has('vin')&&keys.size>=2||keys.has('model')&&keys.has('make')||
    /vehicle registration|свидетельство о регистрации|регистрационный знак|სარეგისტრაციო მოწმობა/iu.test(text);
  if(person&&(sale||car))return '';
  return sale?'invoice':person?'passport':car?'vehicle':'';
}
function proposals(docs){
  const groups=new Map();
  function add(key,values,doc,source){
    if(!groups.has(key))groups.set(key,new Map());
    const id=key==='price'?JSON.stringify([Number(values.price),values.currency]):values[key];
    const options=groups.get(key);
    if(!options.has(id))options.set(id,{values,sources:[]});
    options.get(id).sources.push({doc,source});
  }
  for(const doc of docs){
    if(!doc.parsed)continue;
    const candidates=doc.parsed.candidates;
    for(const c of candidates)if(!moneyKeys.includes(c.key))add(c.key,{[c.key]:c.value},doc,c.source);
    const price=candidates.find(c=>c.key==='price'),currency=candidates.find(c=>c.key==='currency');
    if(price&&currency)add('price',{price:price.value,currency:currency.value},doc,price.source);
    if(doc.kind==='invoice'&&doc.gelQuote){
      const q=doc.gelQuote;add('price',{price:q.price,currency:q.currency},doc,q.source);
    }
  }
  return groups;
}
const describe=values=>Object.values(values).join(' ');

export function setupBatch(getDraft,applyValues,memoryOptions){
  const dialog=element('dialog');dialog.id='batch-dialog';dialog.setAttribute('aria-labelledby','batch-title');
  // Static markup; document text and names always use textContent.
  dialog.innerHTML=`<div class="scan-head"><h2 id="batch-title">Добавить документы</h2><button id="batch-close">Закрыть</button></div>
    <p id="batch-intro"></p><div class="scan-tools"><button class="primary" id="batch-choose">Выбрать файлы</button><button id="batch-shoot">Сфотографировать</button><button id="batch-skip" hidden>Пропустить шаг</button></div>
    <input id="batch-files" hidden multiple type="file" accept=".jpg,.jpeg,.png,.webp,.pdf"><input id="batch-camera" hidden type="file" capture="environment" accept="image/*">
    <section class="review-memory"><label><input id="keep-review" type="checkbox">Запомнить сверку на этом устройстве</label><small>Оригиналы, найденные поля и ваш выбор сохранятся в зашифрованном виде до подтверждения или удаления.</small><p id="review-save-status" role="status"></p><button id="forget-review" hidden>Удалить локальную копию</button></section>
    <section id="batch-questions" hidden></section><details class="batch-plan"><summary>Какие страницы ещё нужны</summary><div id="batch-pages"></div></details><p id="batch-status" role="status"></p><div id="batch-vehicles"></div><div id="batch-docs"></div><section id="batch-review" tabindex="-1"></section>
    <p id="batch-error" role="alert"></p><button id="batch-apply" class="primary" hidden>Подтвердить и заполнить</button>`;
  document.body.append(dialog);
  const find=id=>dialog.querySelector('#'+id);
  const fileInput=find('batch-files'),camera=find('batch-camera'),apply=find('batch-apply');
  let docs=[],controller,working=false,choices=new Map(),base={},drawn=new Map(),retake=null;
  let guided=false,skipped=new Set(),targetVin='',backOf=null,opening,replyContext=null;
  const problem=text=>{find('batch-error').textContent=text};
  const cards=new Map();
  let updateQuestions=()=>{};
  const checkedOriginals=new Set();let checkingOriginals=false;
  const memory=setupReviewMemory(dialog,memoryOptions,()=>({
    base:{...base},choices:[...choices],targetVin,skipped:[...skipped],docs:docs.map(({url,...doc})=>({...doc,state:doc.state==='reading'?'pending':doc.state}))
  }),async(state,signal)=>{
    for(const doc of state.docs){
      if(doc.state!=='ready')continue;
      const bytes=new Uint8Array(await doc.file.slice(0,5).arrayBuffer());if(signal.aborted)return;
      const type=bytes[0]===37?'application/pdf':bytes[0]===255?'image/jpeg':bytes[0]===137?'image/png':'image/webp';
      doc.url=URL.createObjectURL(new Blob([doc.file],{type}));
    }
    if(signal.aborted)return;
    docs=state.docs;base=state.base;choices=new Map(state.choices);targetVin=state.targetVin||'';skipped=new Set(state.skipped||[]);render();
  });
  function cleanup(){
    replyContext=null;
    checkedOriginals.clear();checkingOriginals=false;
    controller?.abort();controller=null;working=false;retake=null;backOf=null;targetVin='';skipped.clear();
    for(const doc of docs)if(doc.url)URL.revokeObjectURL(doc.url);
    docs=[];choices.clear();drawn.clear();cards.clear();updateQuestions=()=>{};delete find('batch-questions').dataset.current;fileInput.value=camera.value='';
    find('batch-docs').replaceChildren();find('batch-review').replaceChildren();
    find('batch-status').textContent='';apply.hidden=true;problem('');
  }
  function viewOriginal(doc){
    if(!doc.url)return null;
    const link=element('a','Оригинал');link.href=doc.url+(doc.page?'#page='+doc.page:'');link.target='_blank';link.rel='noopener noreferrer';return link;
  }
  function remove(doc){
    if(!docs.includes(doc))return;
    docs.splice(docs.indexOf(doc),1);if(doc.url)URL.revokeObjectURL(doc.url);
    render();
  }
  function analyze(doc,kind){
    if(doc.kind!==kind){doc.gelQuote=null;delete doc.paymentIndex;delete doc.reviewBuyer}
    doc.kind=kind;doc.parsed=kind?parseDocument(doc.text,kind):null;doc.state='ready';
  }
  function symbolButtons(doc){
    const refs=[getDraft().vin,...docs.filter(d=>d!==doc).map(documentVin)].filter(Boolean);
    return vinQuestions(doc,refs).map(q=>vinQuestionControl(doc,q,ch=>{
      if(!docs.includes(doc)||q.c.value!==q.vin)return;
      q.c.value=q.vin.slice(0,q.index)+ch+q.vin.slice(q.index+1);
      (doc.checkedVin||={})[q.index]=ch;render();
    }));
  }
  function showDocs(){
    const list=find('batch-docs');list.replaceChildren();
    cards.clear();
    const groups=new Map();
    for(const [index,doc] of docs.entries()){
      const card=element('div');card.className='batch-doc';cards.set(doc,card);
      card.append(element('strong',(doc.file.name||'Снимок '+(index+1))+(doc.page?' · страница '+doc.page:'')));
      if(doc.state==='ready'){
        const label=element('label','Тип документа');label.dataset.batchKind='';
        const select=element('select');select.append(new Option('Уточните тип',''));
        for(const [kind,title] of Object.entries(kinds))select.append(new Option(title,kind));
        select.value=doc.kind;select.onchange=()=>{analyze(doc,select.value);render()};label.append(select);card.append(label);
        const vins=vehicleChoices(getDraft(),docs);
        if(vins.length>1&&doc.kind!=='passport'){
          const own=documentVin(doc);
          if(own)card.append(element('small','Автомобиль · '+own));
          else{
            const label=element('label','К какому авто относится эта страница?'),car=element('select');car.dataset.assignCar='';
            car.append(new Option('Выберите автомобиль',''),...vins.map(v=>new Option(v,v)),new Option('Пропустить страницу','skip'));
            car.value=doc.assignedVin||'';car.onchange=()=>{doc.assignedVin=car.value;render()};label.append(car);card.append(label);
          }
        }
        if(doc.kind){
          card.append(button('Добавить оборот или страницу',()=>{retake=null;backOf=doc;fileInput.click()}));
          const alternatives=docs.filter(other=>other!==doc&&other.state==='ready'&&other.kind===doc.kind&&
            !(other.group&&other.group===doc.group)&&!(documentVin(doc)&&documentVin(other)&&documentVin(doc)!==documentVin(other)));
          if(alternatives.length){
            const details=element('details'),label=element('label','К какому файлу относится эта страница?'),link=element('select');
            details.append(element('summary','Объединить уже добавленные страницы'));
            link.append(new Option('Выберите файл',''),...alternatives.map(other=>new Option(other.file.name,String(docs.indexOf(other)))));
            link.onchange=()=>{
              if(!link.value)return;
              const parent=docs[Number(link.value)];if(!parent)return;
              parent.group||=crypto.randomUUID();doc.group=parent.group;render();
            };
            label.append(link);details.append(label);card.append(details);
          }
        }
        const datePanel=dateRows(doc.parsed?.dates,doc.kind,c=>{
          doc.parsed.candidates=doc.parsed.candidates.filter(x=>x.key!==c.key).concat(c);render();
        });
        if(datePanel)card.append(datePanel);
        for(const note of doc.parsed?.notes||[])card.append(element('small',note));
        if(doc.kind==='invoice'){
          const box=paymentRows(doc.parsed?.payments,doc.paymentIndex,(index,q)=>{
            doc.paymentIndex=index;doc.gelQuote=q;
            doc.parsed.candidates=doc.parsed.candidates.filter(c=>!moneyKeys.includes(c.key)).concat(selectedMoney(doc.parsed.payments[index],q));render();
          },doc.gelQuote)||gelAssistant(doc.text,q=>{doc.gelQuote=q;render()},doc.gelQuote);
          if(box)card.append(box);
        }
        if(doc.parsed){
          const correction=lineAssignmentControl(doc,candidate=>{
            doc.parsed.candidates=doc.parsed.candidates.filter(c=>c.key!==candidate.key).concat(candidate);
            render();
          });
          if(correction)card.append(correction);for(const b of symbolButtons(doc)){b.dataset.vinQuestion='';card.append(b)}
        }
        if(doc.parsed&&!doc.parsed.candidates.length)card.append(element('small','Поля не найдены. Проверьте тип или добавьте более чёткий снимок.'));
      }else if(doc.state==='quality'){
        card.append(element('p',doc.warning.join(' ')));
        const use=button('Всё равно распознать',()=>{doc.checked=true;doc.state='pending';processQueue()});use.dataset.qualityContinue='';
        const again=button('Переснять',()=>{retake=doc;camera.click()});
        const crop=button('Обрезать',async()=>{
          crop.disabled=true;
          try{
            const {cropPhoto}=await import('./crop.js'),file=await cropPhoto(doc.file);
            if(file&&docs.includes(doc)){doc.file=file;doc.state='pending';processQueue()}
          }catch(e){problem(e.message)}finally{crop.disabled=false}
        });
        card.append(use,again,crop);
      }else card.append(element('small',doc.message||'В очереди'));
      if(doc.url)card.append(viewOriginal(doc));
      if(doc.state!=='reading')card.append(button('Убрать',()=>remove(doc)));
      if(doc.group&&docs.filter(d=>d.group===doc.group).length>1){
        if(!groups.has(doc.group)){
          const wrap=element('fieldset');wrap.className='batch-sides';
          wrap.append(element('legend',(kinds[doc.kind]||'Документ')+' · страницы вместе'));list.append(wrap);groups.set(doc.group,wrap);
        }
        groups.get(doc.group).append(card);
        card.append(button('Отделить страницу',()=>{delete doc.group;render()}));
      }else list.append(card);
    }
  }
  function evidence(options){
    const wrap=element('details');wrap.append(element('summary','Сверить с документами'));
    for(const option of options.values())for(const {doc,source} of option.sources){
      const line=element('p',doc.file.name+' · '+source);
      line.append(' ',evidenceControl(doc,source,Object.values(option.values)[0]));
      if(doc.url)line.append(' ',viewOriginal(doc));wrap.append(line);
    }
    return wrap;
  }
  function syncButton(){
    const pending=docs.some(d=>['pending','reading','quality'].includes(d.state)||d.state==='ready'&&!d.kind);
    const selects=[...find('batch-review').querySelectorAll('select')];
    apply.hidden=!drawn.size;
    const vins=vehicleChoices(getDraft(),docs);
    const unresolved=vins.length>1&&(!vins.includes(targetVin)||docs.some(d=>d.state==='ready'&&d.kind!=='passport'&&!documentVin(d)&&!d.assignedVin&&!vins.some(v=>belongsToVehicle(d,v,vins,docs))));
    apply.disabled=pending||unresolved||selects.some(s=>!s.value)||!selects.some(s=>s.value!=='__skip'&&s.value);
  }
  function captureStage(){
    const data=getDraft(),vins=vehicleChoices(data,docs);
    return nextCapture(data,docs.filter(d=>belongsToVehicle(d,targetVin,vins,docs)),skipped);
  }
  const identity=doc=>(doc.digest||doc.file.name)+'/'+(doc.page||1);
  function savedSources(){
    const sources=new Map(),data=getDraft();
    for(const f of fields){
      const raw=data['_source_'+f.key];if(!data[f.key]||!raw)continue;
      const ref=JSON.parse(raw);if(ref.id&&ref.name&&!checkedOriginals.has(ref.id))sources.set(ref.id,ref);
    }
    return [...sources.values()];
  }
  async function searchSaved(){
    if(checkingOriginals||!controller)return;
    const signal=controller.signal;checkingOriginals=true;
    let restored=0,unavailable=0;find('batch-status').textContent='Ищем ранее добавленные оригиналы на этом устройстве…';
    try{
      if(opening)await opening;
      if(signal.aborted)return;
      retake=null;backOf=null;
      for(const source of savedSources()){
        if(docs.length>=12){problem('В наборе уже 12 файлов и страниц. Подтвердите его и продолжите поиск в следующей сверке.');break}
        const file=await reopenOriginal(memoryOptions.getSecret(),source).catch(()=>null);
        if(signal.aborted)return;
        if(!file){unavailable++;checkedOriginals.add(source.id);continue}
        const digest=await fingerprint(file);if(signal.aborted)return;
        checkedOriginals.add(source.id);
        if(!docs.some(d=>d.digest===digest||d.file===file)){addFiles([file]);restored++}
      }
      if(!restored)find('batch-status').textContent=unavailable?'Оригинал отсутствует в этом браузере. Откройте черновик на устройстве загрузки или добавьте нужную страницу.':'Доступные оригиналы уже в этом наборе.';
    }catch{if(!signal.aborted)problem('Открыть сохранённый оригинал не удалось. Повторите поиск или добавьте страницу.')}
    finally{if(!signal.aborted){checkingOriginals=false;render()}}
  }
  function addOrFindPage(label){
    if(memoryOptions?.getSecret&&savedSources().length)return button('Поискать в ранее добавленных документах',searchSaved);
    return button(label,()=>{retake=null;backOf=null;fileInput.click()});
  }
  function useMatch(match){
    const {doc,kind,candidate}=match;if(!docs.includes(doc))return;
    if(!doc.kind)analyze(doc,kind);
    const key=candidate.key;
    choices.set('source:'+key,{doc:identity(doc),value:candidate.value});
    const vins=vehicleChoices(getDraft(),docs);
    const options=proposals(docs.filter(d=>belongsToVehicle(d,targetVin,vins,docs))).get(key);
    if(options?.has(candidate.value))choices.set(key,{signature:JSON.stringify([[...options.keys()],getDraft()[key]||'']),id:candidate.value});
    render();
  }
  function matchesControl(matches,title){
    return button(title,()=>{
      if(matches.length===1){pagePreview(matches[0],useMatch);return}
      const picker=element('dialog'),heading=element('h2','Выберите найденную строку'),close=button('Закрыть',()=>picker.close());
      picker.setAttribute('aria-label',heading.textContent);picker.append(close,heading);
      for(const match of matches)picker.append(button(pageLabel(match.doc)+' · '+match.candidate.source,()=>{picker.close();pagePreview(match,useMatch)}));
      picker.addEventListener('close',()=>picker.remove(),{once:true});document.body.append(picker);picker.showModal();
    });
  }
  function questions(included,vins,checks,matches,available){
    const result=[],keys=new Set(),draft=getDraft(),selected=vins.length<2||vins.includes(targetVin);
    const add=q=>{if(!keys.has(q.id)){result.push(q);keys.add(q.id)}};
    if(!selected)add(controlQuestion('vehicle','Какой автомобиль оформляем?',find('batch-vehicle-choice')));
    const relevant=selected?included:docs;
    for(const doc of docs){
      const card=cards.get(doc),id=identity(doc),name=pageLabel(doc);
      if(doc.state==='quality')add(controlQuestion('quality:'+id,'Проверить качество снимка',card.querySelector('[data-quality-continue]'),name+' · '+doc.warning.join(' ')));
      if(doc.state!=='ready')continue;
      const assign=card.querySelector('[data-assign-car]');
      if(assign&&!doc.assignedVin&&!vins.some(v=>belongsToVehicle(doc,v,vins,docs)))add(controlQuestion('assign:'+id,'К какой машине относится страница?',assign,name));
      if(!doc.kind){
        const found=matches.filter(m=>m.doc===doc);
        add({id:'type:'+id,title:'Какая это страница?',detail:name,mount(host){
          if(found.length)host.append(matchesControl(found,'Взять со страницы '+(doc.page||1)+' · '+found[0].field.label));
          controlQuestion('', 'Тип документа',card.querySelector('[data-batch-kind] select')).mount(host);
        }});
      }
    }
    for(const doc of relevant){
      for(const ctl of cards.get(doc).querySelectorAll('[data-vin-question]')){
        // A disagreement about one glyph appears on both originals. Let the user choose which original to inspect.
        const at=Number(ctl.textContent.match(/\d+$/)?.[0]),vin=documentVin(doc),id='glyph:'+at+':'+vin.slice(0,at-1)+vin.slice(at);
        const existing=result.find(q=>q.id===id);
        if(existing){existing.controls.push([doc,ctl]);continue}
        const controls=[[doc,ctl]];
        add({id,controls,title:'Сверьте символ VIN № '+at,mount(host){
          for(const [d,c] of controls)host.append(button('Проверить на оригинале · '+pageLabel(d),()=>c.click()));
        }});
      }
    }
    for(const check of checks){
      if(check.matches||!relevant.includes(check.invoice))continue;
      if(check.key==='vin'&&result.some(q=>q.id.startsWith('glyph:')))continue;
      const key='check:'+identity(check.invoice)+':'+check.key+':'+JSON.stringify([check.missing,check.actual,check.expected]);
      if(choices.has(key))continue;
      const title=({buyer:'Имя покупателя',vin:'VIN',make:'Марка',model:'Модель'})[check.key];
      add({id:key,title:'Сверьте поле «'+title+'»',detail:check.file,mount(host){
        const doc=check.invoice;
        if(check.missing==='reference'){
          const hints=matches.filter(m=>check.key==='buyer'?m.kind==='passport'&&['surname','name'].includes(m.field.key):m.kind==='vehicle'&&m.field.key===check.key);
          if(hints.length)host.append(matchesControl(hints,'Взять из загруженных страниц'));
          else host.append(addOrFindPage('Добавить страницу для сравнения'));
        }else{
          const field=fields.find(f=>f.key===check.key)||{key:'buyer',label:title};
          const control=lineAssignmentControl(doc,c=>{
            if(c.key==='buyer')doc.reviewBuyer=c;
            else doc.parsed.candidates=doc.parsed.candidates.filter(x=>x.key!==c.key).concat(c);
            render();
          },field);
          if(control)host.append(control);
          if(check.expected)host.append(element('p','В договоре: '+check.actual+' · '+check.source+': '+check.expected));
        }
        host.append(button('Отложить этот вопрос',()=>{choices.set(key,{deferred:true});render()}));
      }});
    }
    for(const row of find('batch-review').querySelectorAll('[data-batch-key]')){
      const ctl=row.querySelector('select'),key=row.dataset.batchKey;
      if(!ctl.value)add(controlQuestion('field:'+key,'Выберите значение · '+fields.find(f=>f.key===key).label,ctl));
    }
    for(const doc of relevant){
      if(!doc.parsed?.payments?.length||doc.parsed.candidates.some(c=>c.key==='price'))continue;
      const block=cards.get(doc).querySelector('.payment-rows');if(!block)continue;
      const id='payment:'+identity(doc);if(choices.has(id))continue;
      add({id,title:'Подтвердите полную цену автомобиля',detail:pageLabel(doc),mount(host){
        for(const row of block.children)if(row.tagName==='P'){
          const ctl=row.querySelector('button'),text=row.cloneNode(true);text.querySelector('button')?.remove();host.append(text);
          if(ctl&&!ctl.disabled)host.append(button('Выбрать эту цену',()=>ctl.click()));
        }
        if(block.querySelector('.gel-helper'))host.append(button('Уточнить курс GEL',()=>{block.scrollIntoView({block:'center'});block.querySelector('input')?.focus()}));
        host.append(button('Отложить цену',()=>{choices.set(id,{deferred:true});render()}));
      }});
    }
    for(const page of neededPages(available)){
      const id='missing:'+page.label;
      if(choices.has(id)||page.missing.some(label=>matches.some(m=>m.field.label===label)))continue;
      if(page.missing.includes(fields.find(f=>f.key==='price').label)&&result.some(q=>q.id.startsWith('payment:')))continue;
      add({id,title:'Нужна страница · '+page.label,detail:page.missing.join(', '),mount(host){
        host.append(addOrFindPage('Добавить страницу'),button('Заполнить позднее',()=>{choices.set(id,{deferred:true});render()}));
      }});
    }
    return result;
  }
  function render(){
    showDocs();
    const vins=vehicleChoices(getDraft(),docs),picker=find('batch-vehicles');picker.replaceChildren();
    if(vins.length>1){
      const label=element('label','Обнаружены разные VIN. Какой автомобиль оформляем?'),select=element('select');select.id='batch-vehicle-choice';
      select.append(new Option('Выберите VIN',''),...vins.map(v=>new Option(v,v)));
      const currentVin=getDraft().vin?.trim().toUpperCase();
      if(currentVin){
        for(const option of select.options)if(option.value&&option.value!==currentVin)option.disabled=true;
        label.append(element('small','В этом черновике указан VIN '+currentVin+'. Для другого автомобиля откройте отдельный черновик.'));
        targetVin=currentVin;
      }
      select.value=vins.includes(targetVin)?targetVin:'';select.onchange=()=>{targetVin=select.value;render()};label.append(select);
      picker.append(label,element('small','В черновик попадут паспорт и страницы выбранного автомобиля.'));
    }
    const included=docs.filter(d=>belongsToVehicle(d,targetVin,vins,docs));
    const stage=captureStage(),shoot=find('batch-shoot');
    shoot.textContent=guided?(stage?.label||'Перейти к общей сверке'):'Сфотографировать';
    shoot.classList.toggle('primary',guided);find('batch-choose').classList.toggle('primary',!guided);
    shoot.disabled=guided&&working;
    find('batch-skip').hidden=!guided||!stage&&!skipped.size;
    find('batch-skip').textContent=stage?'Пропустить шаг':'Вернуться к пропущенным страницам';
    const review=find('batch-review');review.replaceChildren();drawn=proposals(included);
    const checks=contractChecks(vins.length>1&&vins.includes(targetVin)?included:docs,getDraft());
    const matches=pageMatches(included,getDraft());
    let verdict=find('batch-verdict');
    if(!verdict){verdict=element('section');verdict.id='batch-verdict';find('batch-status').after(verdict)}
    verdict.replaceChildren();verdict.hidden=!docs.some(d=>d.state==='ready');
    if(!verdict.hidden){
      const missing=checks.filter(c=>c.incomplete),mismatches=checks.filter(c=>!c.matches&&!c.incomplete);
      verdict.append(element('h3','Итог сверки'),element('p',checks.length?'Совпало: '+checks.filter(c=>c.matches).length+' · Расхождений: '+mismatches.length+' · Не хватает данных: '+missing.length:'Для сверки добавьте договор и документы владельца и автомобиля.'));
      const next=mismatches[0]||missing[0];
      if(next){
        const names={vin:'VIN',make:'Марка',model:'Модель',buyer:'Имя покупателя'},doc=next.invoice;
        verdict.append(element('p',names[next.key]+(next.missing==='invoice'?' — значение не найдено в договоре.':next.missing==='reference'?' — отсутствует второе значение для сравнения.':' — значения отличаются.')));
        const action=next.key==='vin'&&!next.incomplete&&symbolButtons(doc)[0];
        if(action)verdict.append(action);
        else if(next.missing==='reference'){
          const label=next.key==='buyer'?'паспорт покупателя':'техпаспорт';
          const hints=matches.filter(m=>next.key==='buyer'?m.kind==='passport'&&['surname','name'].includes(m.field.key):m.kind==='vehicle'&&m.field.key===next.key);
          verdict.append(hints.length?matchesControl(hints,'Взять из загруженных страниц'):addOrFindPage('Добавить '+label));
        }else{
          const control=lineAssignmentControl(doc,c=>{
            if(c.key==='buyer')doc.reviewBuyer=c;
            else doc.parsed.candidates=doc.parsed.candidates.filter(x=>x.key!==c.key).concat(c);
            render();
          },fields.find(f=>f.key===next.key)||{key:'buyer',label:names.buyer});
          if(control){control.textContent='Указать строку в договоре · '+names[next.key];verdict.append(control)}
        }
      }else if(!checks.length)verdict.append(button('Добавить документ для сверки',()=>fileInput.click()));
    }
    if(checks.length){
      const panel=element('details'),differences=checks.filter(c=>!c.matches&&!c.incomplete);
      panel.append(element('summary','Проверка проекта договора · расхождений: '+differences.length));panel.open=!!differences.length;
      const names={vin:'VIN',make:'Марка',model:'Модель',buyer:'Имя покупателя'};
      for(const check of checks){
        const row=element('p',names[check.key]+' · '+check.file+' — ');
        if(check.incomplete)row.append('не хватает данных для сопоставления');
        else if(check.matches)row.append('совпадает с '+check.source);
        else{
          row.append('договор: ');const value=element('span');
          for(let i=0;i<check.actual.length;i++){
            if(check.actual[i].toUpperCase()===check.expected[i]?.toUpperCase())value.append(check.actual[i]);else value.append(element('mark',check.actual[i]));
          }
          row.append(value,' / '+check.source+': '+check.expected);
        }
        panel.append(row);
      }
      review.append(panel);
    }
    const current=getDraft(),normal=element('details');normal.className='batch-agreed';
    const conflicts=[],agreed=[];
    for(const field of fields){
      const key=field.key,options=drawn.get(key);if(!options)continue;
      const keys=key==='price'?moneyKeys:[key],prior=keys.map(k=>current[k]||'').join(' ').trim();
      const mismatch=[...options.values()].some(opt=>keys.some(k=>current[k]&&current[k]!==opt.values[k]));
      const uncertainMoney=key==='price'&&included.some(d=>d.kind==='invoice'&&!d.gelQuote&&d.parsed?.notes.some(note=>note.includes('валют')));
      const conflict=options.size>1||mismatch||uncertainMoney;
      const row=element('div');row.className='batch-field';row.dataset.batchKey=key;
      const label=element('label',key==='price'?'Стоимость и валюта':field.label),select=element('select');
      if(conflict)select.append(new Option('Выберите значение',''));
      for(const [id,opt] of options)select.append(new Option(describe(opt.values),id));
      select.append(new Option(prior?'Оставить в черновике: '+prior:'Пропустить поле','__skip'));
      const signature=JSON.stringify([[...options.keys()],prior]),old=choices.get(key);
      select.value=old?.signature===signature?old.id:conflict?'':options.keys().next().value;
      select.onchange=()=>{choices.set(key,{signature,id:select.value});syncButton();updateQuestions();memory.changed()};
      label.append(select);row.append(label);
      if(conflict){
        const details=evidence(options);details.open=true;row.append(details);conflicts.push(row);
      }else{row.append(evidence(options));agreed.push(row)}
    }
    if(conflicts.length){review.append(element('h3','Уточните значения ('+conflicts.length+')'),...conflicts)}
    if(agreed.length){
      normal.append(element('summary','Готово к заполнению: '+agreed.length),...agreed);
      review.append(normal);
    }
    const available={...current};
    for(const options of drawn.values())for(const k of Object.keys(options.values().next().value.values))available[k]='найдено';
    pageChecklist(find('batch-pages'),available);
    let prior=find('batch-prior');
    if(!prior){prior=button('Найти сведения в ранее добавленных оригиналах',searchSaved);prior.id='batch-prior';find('batch-questions').before(prior)}
    prior.hidden=!memoryOptions?.getSecret||!savedSources().length;prior.disabled=checkingOriginals||working;
    const found=matches.filter(m=>(!m.doc.kind||m.doc.page>1)&&!choices.has('source:'+m.field.key));
    if(found.length){
      const list=element('div');list.className='batch-page-matches';list.append(element('h4','Уже найдено на загруженных страницах'));
      for(const m of found)list.append(matchesControl([m],'Взять со страницы '+(m.doc.page||1)+' · '+m.field.label));
      find('batch-pages').prepend(list);
    }
    updateQuestions=()=>renderQuestions(find('batch-questions'),questions(included,vins,checks,matches,available),docs.some(d=>['quality','ready'].includes(d.state)));
    updateQuestions();
    syncButton();memory.changed();
  }
  async function processQueue(){
    if(working||!controller)return;working=true;const signal=controller.signal;
    try{
      let doc;
      while(!signal.aborted&&(doc=docs.find(d=>d.state==='pending'))){
        doc.state='reading';doc.message='Проверяем файл…';render();
        try{
          if(doc.file.size<=12*1024*1024){
            doc.digest=await fingerprint(doc.file);if(signal.aborted)return;
            if(docs.some(other=>other!==doc&&other.digest===doc.digest&&other.state!=='duplicate')){
              doc.state='duplicate';doc.message='Этот файл уже добавлен. Повтор пропущен.';continue;
            }
          }
          if(!doc.checked&&doc.file.size<=12*1024*1024&&(/image\//i.test(doc.file.type)||/\.(jpe?g|png|webp)$/i.test(doc.file.name))){
            const {photoWarnings}=await import('./photo-quality.js');
            doc.warning=await photoWarnings(doc.file);
            if(signal.aborted)return;
            if(doc.warning.length){doc.state='quality';continue}
          }
          const {readDocument}=await import('./scan/read.js');
          const cached=replyContext?.scan?.file===doc.file?replyContext.scan:null,pages=cached?.pages||[];
          doc.lines=cached?.lines||[];doc.text=cached?.text||await readDocument(doc.file,{signal,lines:doc.lines,pages,progress:msg=>{if(!signal.aborted)find('batch-status').textContent=doc.file.name+' · '+msg}});
          if(signal.aborted)return;
          // A validated file gets a fixed safe MIME type for opening its original.
          const bytes=new Uint8Array(await doc.file.slice(0,5).arrayBuffer());
          if(signal.aborted)return;
          const type=bytes[0]===37?'application/pdf':bytes[0]===255?'image/jpeg':bytes[0]===137?'image/png':'image/webp';
          if(pages.length>1){
            if(docs.length-1+pages.length>12)throw Error('После разделения PDF в пакете больше 12 страниц и файлов. Добавьте этот PDF отдельно.');
            const parts=pages.map((text,index)=>{
              const part={file:doc.file,page:index+1,text,lines:doc.lines.filter(l=>l.page===index+1),digest:doc.digest,
                url:URL.createObjectURL(new Blob([doc.file],{type})),group:doc.group};
              analyze(part,classify(text)||doc.hint||'');return part;
            });
            docs.splice(docs.indexOf(doc),1,...parts);continue;
          }
          doc.url=URL.createObjectURL(new Blob([doc.file],{type}));analyze(doc,classify(doc.text)||doc.hint||'');
          const vin=documentVin(doc),identityKey=doc.kind==='vehicle'?'vin':doc.kind==='passport'?'documentNumber':'';
          const identity=page=>page.parsed?.candidates.find(c=>c.key===identityKey)?.value;
          const same=identityKey&&identity(doc)&&docs.find(other=>other!==doc&&other.state==='ready'&&other.kind===doc.kind&&identity(other)===identity(doc));
          if(doc.group&&vin&&docs.some(other=>other.group===doc.group&&documentVin(other)&&documentVin(other)!==vin))delete doc.group;
          if(!doc.group&&same){same.group||=crypto.randomUUID();doc.group=same.group}
        }catch(e){if(signal.aborted)return;doc.message=e.message;doc.state='error'}
      }
    }finally{
      if(!signal.aborted){
        working=false;const repeated=docs.filter(d=>d.state==='duplicate').length;
        find('batch-status').textContent='Обработано документов: '+docs.filter(d=>d.state==='ready').length+' из '+(docs.length-repeated)+(repeated?'. Пропущено повторов: '+repeated:'');
        render();
      }
    }
  }
  function addFiles(files,hint=''){
    const added=Array.from(files||[]);if(!added.length)return false;
    if(retake){hint=retake.hint||'';remove(retake);retake=null}
    if(docs.length+added.length>12){problem('Можно добавить до 12 файлов за раз.');return false}
    const parent=backOf;backOf=null;
    if(parent){parent.group||=crypto.randomUUID();hint=parent.kind}
    problem('');for(const file of added)docs.push({file,state:'pending',kind:'',hint,group:parent?.group});
    render();processQueue();return true;
  }
  fileInput.onchange=()=>{addFiles(fileInput.files);fileInput.value=''};
  fileInput.oncancel=()=>{backOf=null};
  camera.oncancel=()=>{retake=null};
  camera.onchange=()=>{addFiles(camera.files,guided?captureStage()?.kind:'');camera.value=''};
  find('batch-choose').onclick=()=>{retake=null;backOf=null;fileInput.click()};
  find('batch-shoot').onclick=()=>{retake=null;backOf=null;if(guided&&!captureStage()){find('batch-review').focus();return}liveCapture(file=>addFiles([file],guided?captureStage()?.kind:''),()=>camera.click())};
  find('batch-skip').onclick=()=>{const stage=captureStage();if(stage)skipped.add(stage.kind);else skipped.clear();render()};
  apply.onclick=async()=>{
    const draft=getDraft(),values={},documents={};let quote;
    for(const row of find('batch-review').querySelectorAll('[data-batch-key]')){
      const key=row.dataset.batchKey,id=row.querySelector('select').value;
      if(!id)return;if(id==='__skip')continue;
      const proposal=drawn.get(key)?.get(id)?.values;if(!proposal)return;
      if(Object.keys(proposal).some(k=>(draft[k]||'')!==(base[k]||''))){
        base={...draft};choices.clear();render();problem('Черновик изменился. Сверьте обновлённые значения и подтвердите ещё раз.');return;
      }
      Object.assign(values,proposal);
      const sources=drawn.get(key).get(id).sources,preferred=choices.get('source:'+key);
      const chosen=sources.find(s=>identity(s.doc)===preferred?.doc&&proposal[key]===preferred.value)||sources[0];
      const source=chosen.doc;
      for(const field of Object.keys(proposal)){
        documents[field]=source;values['_excerpt_'+field]=((source.page?'Стр. '+source.page+' · ':'')+String(chosen.source||'')).slice(0,200);
      }
      if(key==='price')quote=source.gelQuote;
    }
    if(Object.keys(values).length){
      apply.disabled=true;
      try{
        const reply=replyContext,completed=reply?.accept(values,documents);
        const transfer=attachSources(values,documents,quote);
        if(completed)Object.assign(transfer,completed);
        await applyValues(transfer,true);await memory.applied();dialog.close();
        if(completed)await reply.finish();
      }catch(e){problem(e.message||'Не удалось завершить сохранение. Повторите подтверждение.');syncButton()}
    }
  };
  dialog.addEventListener('close',()=>{if(!dialog.open){memory.close();cleanup()}});find('batch-close').onclick=()=>dialog.close();
  return async function openBatch(cameraMode=false,incomingFiles=[],reply=null){
    if(dialog.open){
      const active=controller;
      if(opening)await opening;
      if(active!==controller||!dialog.open)return false;
      if(incomingFiles.length){backOf=null;retake=null;if(reply)replyContext=reply;return addFiles(incomingFiles)}
      return true;
    }
    cleanup();replyContext=reply;controller=new AbortController();base={...getDraft()};pageChecklist(find('batch-pages'),base);
    guided=cameraMode||matchMedia('(pointer:coarse)').matches;
    find('batch-title').textContent=cameraMode?'Съёмка документов':'Добавить документы';
    find('batch-intro').textContent=cameraMode?'Сфотографируйте документы по очереди. Подтверждённые поля появятся и на компьютере.':'Добавьте паспорт, техпаспорт и проект договора для сверки покупателя и автомобиля. Подойдут фотографии и общий PDF до 6 страниц. Проверьте тип каждой страницы перед заполнением.';
    const signal=controller.signal;
    render();find('batch-choose').disabled=find('batch-shoot').disabled=true;
    dialog.showModal();opening=memory.open(signal);await opening;
    if(signal.aborted||!dialog.open)return false;
    opening=null;
    find('batch-choose').disabled=find('batch-shoot').disabled=false;
    if(cameraMode)find('batch-shoot').focus();if(docs.some(d=>d.state==='pending'))processQueue();
    return incomingFiles.length?addFiles(incomingFiles):true;
  };
}


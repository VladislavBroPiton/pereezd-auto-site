import {fields} from './form.js';
import {finalIssues} from './journey.js';
import {exchange} from './exchange-common.js';

const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const button=(text,action)=>Object.assign(node('button',text),{type:'button',onclick:action});
const records=data=>Object.entries(data).filter(([k,v])=>k.startsWith('_exchange_')&&v).map(([,v])=>JSON.parse(v)).filter(r=>r.kind==='review');
const recordName=()=> 'Проверка выбранных полей';

export function setupVisitOverview({getData,history,openRecord,focusField,showPrint,showDifference}){
  const root=node('section');root.className='journey visit-overview';root.id='visit-overview';
  const summary=node('details'),summaryTitle=node('summary','С прошлого посещения'),news=node('div');
  const tasks=node('details'),tasksTitle=node('summary','Что осталось от меня?'),body=node('div');
  const notice=node('small');notice.setAttribute('role','status');
  summary.append(summaryTitle,news);tasks.append(tasksTitle,body);root.append(summary,tasks,notice);
  document.querySelector('#gap-help').before(root);
  const remote=new Map(),pending=new Set();
  let ledger,available=true,hasHistory=false,timer,write=Promise.resolve(),lastSignature='';
  function persist(){
    const snapshot=JSON.stringify(ledger);
    write=write.catch(()=>{}).then(()=>history.save(snapshot)).catch(()=>{
      available=false;notice.textContent='Браузер не смог сохранить отметки просмотра на этом устройстве.';
    });
  }
  function item(host,title,text,action){
    const li=node('li');li.append(document.createTextNode(title+' '),button(text,action));host.append(li);
  }
  function seen(ids){
    ledger.seen=[...new Set([...ledger.seen,...ids])].slice(-160);persist();draw();
  }
  async function check(rec){
    if(pending.has(rec.id))return;pending.add(rec.id);
    try{
      const state=await (await exchange(rec,'owner')).json();remote.set(rec.id,{state:state.ready?'ready':'waiting',time:Date.now()});
    }catch(e){remote.set(rec.id,{state:e.status===404?'closed':'unknown',time:Date.now()})}
    finally{pending.delete(rec.id);draw()}
  }
  function poll(force=false){
    for(const rec of records(getData()))if(!rec.completed&&rec.expires*1000>Date.now()){
      const cached=remote.get(rec.id);
      if(!cached||force||Date.now()-cached.time>45000)check(rec);
    }
  }
  function events(data,recs){
    const result=[];
    for(const r of recs)if(remote.get(r.id)?.state==='ready'&&r.expires*1000>Date.now()&&!r.completed){
      result.push({id:'reply:'+r.id,title:'Получен ответ проверяющего',action:'Открыть ответ',run:()=>openRecord(r.id,true)});
    }
    for(const f of fields){
      const token=data['_photoEvent_'+f.key];
      if(token)result.push({id:'photo:'+token,title:'На телефоне подтверждено поле «'+f.label+'»',action:'Открыть поле',run:()=>focusField(f.key)});
    }
    if(data._lastPdf){
      const pdf=JSON.parse(data._lastPdf);
      for(const f of fields)if((data[f.key]||'')!==(pdf.values[f.key]||'')){
        result.push({id:JSON.stringify(['pdf',pdf.at,f.key,data[f.key]||'']),title:'После скачивания PDF изменилось поле «'+f.label+'»',action:'Сравнить с PDF',run:()=>showDifference(f.key)});
      }
    }
    return result;
  }
  function draw(){
    if(!ledger)return;
    const data=getData(),recs=records(data),changes=events(data,recs),unread=changes.filter(e=>!ledger.seen.includes(e.id));
    if(!hasHistory&&(recs.length||fields.some(f=>data[f.key]))){hasHistory=true;persist()}
    summary.hidden=!unread.length;summaryTitle.textContent='С прошлого посещения · '+unread.length;
    news.replaceChildren();if(unread.length){
      const list=node('ul');for(const e of unread)item(list,e.title,e.action,async()=>{if(await e.run()!==false)seen([e.id])});
      news.append(list,button('Отметить просмотренным',()=>seen(unread.map(e=>e.id))));
    }
    if(!tasks.open)return;
    const now=node('ul'),wait=node('ul'),network=node('ul');
    for(const rec of recs){
      const name=recordName(rec),state=remote.get(rec.id)?.state;
      if(rec.completed)continue;
      if(rec.expires*1000<=Date.now()||state==='closed'){
        item(now,'Ссылка закрыта или истекла · '+name,'Открыть запрос',()=>openRecord(rec.id,false));continue;
      }
      if(!state||state==='unknown'){
        item(network,name+(state?' · статус недоступен':' · проверяем статус'),'Открыть запрос',()=>openRecord(rec.id,false));continue;
      }

      if(state==='waiting'){item(wait,name,'Открыть отправленный запрос',()=>openRecord(rec.id,false));continue}
      const flags=ledger.reviews[rec.id];
      if(rec.kind==='review'&&flags&&flags.every(k=>rec.resolutions?.[k]?.value===data[k]))continue;
      item(now,'Проверяющий прислал ответ','Проверить ответ',()=>openRecord(rec.id,true));
    }
    const handled=new Set();
    for(const [key,text] of finalIssues(data)){item(now,text,'Исправить',()=>focusField(key));handled.add(key)}
    for(const group of new Set(fields.map(f=>f.group))){
      const missing=fields.filter(f=>f.group===group&&f.required&&!String(data[f.key]||'').trim()&&!handled.has(f.key));
      if(missing.length)item(now,group+' · осталось заполнить: '+missing.length,'Заполнить: '+missing[0].label,()=>focusField(missing[0].key));
    }
    if(data._gel&&!JSON.parse(data._gel).registered)item(now,'Курс GEL предварительный','Уточнить курс',()=>document.querySelector('#registration-reminder').click());
    if(!now.children.length&&!wait.children.length&&!network.children.length)item(now,'Обязательные сведения заполнены.','Перейти к проверке и печати',showPrint);
    body.replaceChildren(node('h3','Можно сделать сейчас'),now.children.length?now:node('p','Сейчас обязательных действий нет.'),node('h3','Ждём ответ'),wait.children.length?wait:node('p','Отправленных запросов в ожидании нет.'));
    if(network.children.length)body.append(node('h3','Статус запроса'),network);
  }
  function refresh(){
    clearTimeout(timer);
    timer=setTimeout(()=>{
      draw();const signature=records(getData()).map(r=>r.id).join('.');
      if(signature!==lastSignature){lastSignature=signature;poll()}
    },70);
  }
  window.addEventListener('ptd-review-inspected',e=>{
    if(!ledger)return;const {id,flags}=e.detail;ledger.reviews[id]=flags;
    seen(['reply:'+id]);
  });
  tasks.ontoggle=()=>{if(tasks.open){draw();poll(true)}};
  const update=()=>{if(!document.hidden){draw();poll(true)}};
  window.addEventListener('focus',update);window.addEventListener('online',update);
  window.addEventListener('offline',()=>{for(const r of records(getData()))remote.set(r.id,{state:'unknown',time:Date.now()});draw()});
  setInterval(()=>{if(!document.hidden){draw();poll()}},45000);
  (async()=>{
    let restored;try{restored=await history.load()}catch{available=false}
    hasHistory=Array.isArray(restored?.seen)&&!!restored?.reviews;
    ledger=hasHistory?restored:{seen:events(getData(),[]).map(e=>e.id),reviews:{}};
    if(!available)notice.textContent='История просмотра недоступна на этом устройстве.';
    draw();poll();
  })();
  return refresh;
}

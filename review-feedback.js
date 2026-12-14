import {readOriginal} from './originals.js';
import {savedLineFragment} from './evidence.js';
import {node} from './exchange-common.js';

export function sourceSnapshot(data,key){
  return {source:data['_source_'+key]||'',excerpt:data['_excerpt_'+key]||''};
}

export function openFeedback({field,comment,rec,getData,getSecret,focusField,mark,again,findFollowup,showLink}){
  const record=()=>JSON.parse(getData()['_exchange_'+rec.id]||'null');
  document.querySelector('#review-feedback')?.remove();
  focusField(field.key);
  const input=document.getElementById('field-'+field.key);
  if(!input)return;
  const box=node('section'),title=node('h3','Замечание к полю «'+field.label+'»');
  box.id='review-feedback';box.className='wide review-feedback';box.setAttribute('aria-label',title.textContent);
  input.closest('label').after(box);
  const basis=rec.sources?.[field.key]||sourceSnapshot(getData(),field.key);
  const original=basis.source?JSON.parse(basis.source):null,excerpt=basis.excerpt;
  const notice=node('p',''),fragment=node('div',''),links=node('div',''),fixed=node('button','Исправлено'),repeat=node('button','Отправить только это поле на повторную проверку');
  fixed.type=repeat.type='button';notice.setAttribute('role','status');
  box.append(title,node('p','При проверке: '+(field.value||'пусто')));
  if(comment)box.append(node('p','Комментарий: '+comment.slice(0,800)));
  if(excerpt||original?.name)box.append(node('p','Источник: '+[original?.name,excerpt].filter(Boolean).join(' · ')));
  else box.append(node('p','Для этого поля строка документа не сохранена.'));
  box.append(fragment,fixed,repeat,notice,links);
  const controller=new AbortController(),observer=new MutationObserver(()=>{
    if(!box.isConnected){controller.abort();observer.disconnect()}
  });
  observer.observe(document.querySelector('#inputs'),{childList:true,subtree:true});
  async function renderOriginal(){
    if(!original?.id)return;
    try{
      const file=await readOriginal(getSecret(),original);
      if(controller.signal.aborted)return;
      if(!file){fragment.textContent='Оригинал доступен на устройстве загрузки, если там сохранена копия.';return}
      fragment.textContent='Открываем строку оригинала…';
      const crop=await savedLineFragment(file,excerpt,field.value,controller.signal);
      if(!controller.signal.aborted)fragment.replaceChildren(crop||'Точную строку оригинала выделить не удалось.');
    }catch{if(!controller.signal.aborted)fragment.textContent='Не удалось показать фрагмент оригинала.'}
  }
  function draw(){
    const state=record(),done=state?.resolutions?.[field.key]?.value===input.value,existing=done&&findFollowup(input.value);
    fixed.disabled=!state||done;repeat.hidden=!done;repeat.textContent=existing?'Показать ссылку для повторной проверки':'Отправить только это поле на повторную проверку';
    notice.textContent=done?'Отмечено как исправленное.':'Исправьте или сверьте значение в поле выше.';
    links.replaceChildren();
  }
  input.addEventListener('input',draw,{signal:controller.signal});
  fixed.onclick=async()=>{
    if(!input.reportValidity()||!record())return;
    fixed.disabled=true;
    try{await mark(input.value,basis);draw()}
    catch(e){notice.textContent=e.message;fixed.disabled=false}
  };
  repeat.onclick=async()=>{
    const value=input.value,state=record();
    if(!state||state.resolutions?.[field.key]?.value!==value){draw();return}
    repeat.disabled=true;
    try{
      const child=findFollowup(value)||await again(value,basis,repeat);
      if(child){draw();links.replaceChildren(...showLink(child));notice.textContent='Передайте новую ссылку проверяющему. Откроется только поле «'+field.label+'».'}
      else notice.textContent='Ссылка не создана. Проверьте соединение и список запросов.';
    }catch(e){notice.textContent=e.message}finally{repeat.disabled=false}
  };
  draw();renderOriginal();
}

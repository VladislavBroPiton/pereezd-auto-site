import {openCheckpoint} from './checkpoint.js';

export function setupReviewMemory(dialog,options,snapshot,restore){
  const consent=dialog.querySelector('#keep-review'),note=dialog.querySelector('#review-save-status');
  const forget=dialog.querySelector('#forget-review');
  if(!options?.getSecret||!options?.ensureDraft){
    consent.closest('section').hidden=true;
    return {changed(){},async open(){},async applied(){},close(){}};
  }
  let epoch=0,store,enabled=false,queue=Promise.resolve(),pending=0;
  const trigger=document.getElementById('add-batch');
  const label=present=>{if(trigger)trigger.textContent=present?'Продолжить сверку документов':'Добавить документы'};
  const enqueue=fn=>{const task=queue.then(fn);queue=task.catch(()=>{});return task};
  const fail=e=>{
    note.textContent=e.name==='QuotaExceededError'?'Память устройства заполнена. Последние изменения не сохранены. Освободите место или завершите сверку сейчас.':'Не удалось сохранить сверку на этом устройстве. Проверьте доступность хранилища и закройте другие окна сверки.';
  };
  function changed(){
    if(!enabled||!store)return;
    const state=snapshot(),handle=store,generation=epoch,seq=++pending;
    note.textContent='Сохраняем сверку на устройстве…';
    enqueue(async()=>{
      if(seq!==pending)return;
      try{
        await handle.save(state);label(true);
        if(generation===epoch){forget.hidden=false;note.textContent='Сверка сохранена на этом устройстве.'}
      }catch(e){if(generation===epoch)fail(e)}
    });
  }
  async function erase(){
    const handle=store;enabled=false;pending++;
    consent.disabled=true;forget.disabled=true;
    try{
      if(handle)await enqueue(()=>handle.remove());
      label(false);consent.checked=false;forget.hidden=true;note.textContent='Локальная копия удалена.';
    }catch(e){fail(e);throw e}
    finally{consent.disabled=false;forget.disabled=false}
  }
  forget.onclick=()=>erase().catch(()=>{});
  consent.onchange=async()=>{
    if(!consent.checked){await erase().catch(()=>{});return}
    const generation=epoch;consent.disabled=true;
    try{
      const secret=await options.ensureDraft();
      if(!secret)throw Error();
      const next=store||await openCheckpoint(secret);
      if(generation!==epoch)return;
      store=next;enabled=true;changed();
    }catch(e){if(generation===epoch){consent.checked=false;fail(e)}}
    finally{if(generation===epoch)consent.disabled=false}
  };
  Promise.resolve().then(()=>openCheckpoint(options.getSecret())).then(s=>{if(!epoch)label(s.exists)}).catch(()=>{});
  return {
    changed,
    async open(signal){
      const generation=++epoch;
      store=null;enabled=false;consent.checked=false;consent.disabled=true;forget.hidden=true;note.textContent='';
      try{
        await queue;
        const handle=await openCheckpoint(options.getSecret());
        if(signal.aborted||generation!==epoch)return;
        store=handle;
        if(handle.exists){
          forget.hidden=false;
          const state=await handle.load();
          if(signal.aborted||generation!==epoch)return;
          await restore(state,signal);
          if(signal.aborted||generation!==epoch)return;
          consent.checked=enabled=true;note.textContent='Сверка восстановлена на этом устройстве.';label(true);
        }
      }catch{if(generation===epoch)note.textContent='Локальное сохранение недоступно. Можно продолжить в открытой вкладке.'}
      finally{if(generation===epoch)consent.disabled=false}
    },
    async applied(){if(enabled||!forget.hidden)await erase()},
    close(){epoch++;enabled=false;store=null;consent.checked=false}
  };
}

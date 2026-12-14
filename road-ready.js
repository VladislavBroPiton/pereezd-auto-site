import {fields,makePdf} from './form.js';
import {finalIssues} from './journey.js';
import {pdfValues} from './return-review.js';
import {readOriginal,rememberOriginal} from './originals.js';
import {usedSources} from './trip.js';

const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
async function prepareAssets(){
  if(!navigator.serviceWorker)throw Error('Для автономной работы откройте сервис в браузере с поддержкой офлайн-хранилища.');
  const channel=new MessageChannel();
  let timer;
  try{
    await Promise.race([
      (async()=>{
        const reg=await navigator.serviceWorker.ready;
        if(!navigator.serviceWorker.controller){
          await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
        }
        const result=new Promise((resolve,reject)=>{
          channel.port1.onmessage=({data})=>data?.ready?resolve():reject(Error('Нужны интернет и свободное место для загрузки файлов.'));
        });
        (navigator.serviceWorker.controller||reg.active).postMessage('prepare-draft-assets',[channel.port2]);
        await result;
      })(),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Подготовка ещё не подтверждена. Проверьте соединение и повторите.')),120000)})
    ]);
  }finally{clearTimeout(timer);channel.port1.close()}
}
export function setupRoadReady(getData,getSecret,verifyCopy,focusField){
  const launcher=node('button','Подготовить к дороге');launcher.id='road-ready';launcher.type='button';
  launcher.hidden=true;
  document.querySelector('#page-plan').after(launcher);
  launcher.onclick=async()=>{
    const dlg=document.createElement('dialog'),title=node('h2','Подготовка к дороге'),close=node('button','Закрыть');
    dlg.id='road-dialog';dlg.setAttribute('aria-label',title.textContent);close.onclick=()=>dlg.close();
    const result=node('p','Проверяем файлы на этом устройстве…'),list=node('ul',''),retry=node('button','Проверить ещё раз');
    result.setAttribute('role','status');retry.hidden=true;dlg.append(close,title,result,list,retry);document.body.append(dlg);
    dlg.onclose=()=>dlg.remove();dlg.showModal();
    const run=async()=>{
      retry.hidden=true;list.replaceChildren();result.textContent='Проверяем файлы на этом устройстве…';
      const add=text=>{const li=node('li',text);list.append(li);return li};
      const originalData={...getData()},snapshot=pdfValues(originalData),sources=usedSources(originalData);
      let ok=true;
      try{await verifyCopy();add('Черновик сохранён и прочитан с этого устройства.')}
      catch{ok=false;add('Черновик ещё не сохранён на устройстве. Проверьте доступ к локальному хранилищу.')}
      try{await prepareAssets();add('Файлы для открытия, редактирования и печати загружены.')}
      catch(e){ok=false;add(e.message)}
      if(!dlg.open)return;
      const missing=fields.find(f=>f.required&&!snapshot[f.key]),invalid=finalIssues(snapshot)[0];
      if(missing||invalid){
        ok=false;const item=add(missing?'Для PDF заполните поле «'+missing.label+'».':invalid[1]),fix=node('button','Перейти к полю');
        fix.onclick=()=>{dlg.close();focusField(missing?.key||invalid[0])};item.append(' ',fix);
      }else{
        try{await makePdf(snapshot);add('Проверочный PDF сформирован с текущими значениями.')}
        catch(e){ok=false;add('PDF пока недоступен. '+e.message)}
      }
      if(!sources.length)add('У этого черновика нет прикреплённых оригиналов.');
      for(const src of sources){
        try{
          if(await readOriginal(getSecret(),src,true)){add(src.name+' — оригинал сохранён на устройстве.');continue}
          ok=false;const file=await readOriginal(getSecret(),src);
          const item=add(src.name+(file?' — доступен только в этой вкладке.':' — отсутствует на этом устройстве. Откройте черновик в браузере загрузки.'));
          if(file){const store=node('button','Сохранить оригинал на устройстве');item.append(' ',store);
            store.onclick=async()=>{store.disabled=true;try{await rememberOriginal(getSecret(),src.id,file,true);await run()}catch{item.append(' Не удалось сохранить файл.');store.disabled=false}};
          }
        }catch{ok=false;add(src.name+' — не удалось проверить локальный файл.')}
      }
      if(JSON.stringify(getData())!==JSON.stringify(originalData)){ok=false;add('Черновик изменился во время проверки. Повторите проверку.')}
      result.textContent=ok?'Можно открыть, исправить и скачать PDF без сети.':'Подготовка завершена частично. Проверьте отмеченные пункты.';
      retry.hidden=false;
    };
    retry.onclick=run;await run();
  };
}

export function setupIntake(openBatch,secret,explicitNew){
  const editor=document.querySelector('#editor'),feedback=document.querySelector('#scan-feedback');
  const help=document.createElement('p');help.textContent='Можно перетащить файлы сюда или вставить скопированный снимок. В поддерживаемых приложениях телефона выберите «Поделиться» → «Переезд авто» после установки сервиса.';
  document.querySelector('.import-buttons').after(help);
  const canReceive=()=>!editor.hidden&&!document.querySelector('dialog[open]:not(#batch-dialog)');
  async function accept(files){
    try{shareInbox.validate(files);return await openBatch(false,files)!==false}
    catch(e){feedback.textContent=e.message;return false}
  }
  window.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()});
  window.addEventListener('drop',e=>{
    if(!e.dataTransfer?.files.length)return;
    e.preventDefault();if(canReceive())accept([...e.dataTransfer.files]);
  });
  window.addEventListener('paste',e=>{
    if(!canReceive()||!e.clipboardData?.files.length)return;
    e.preventDefault();accept([...e.clipboardData.files]);
  });
  shareInbox.prune().catch(()=>{});
  const pendingKey='ptd-share-incoming';
  let pending;try{pending=JSON.parse(sessionStorage.getItem(pendingKey))}catch{}
  if(!pending)return;
  if(pending.target==='new'&&explicitNew){
    pending.target=secret;sessionStorage.setItem(pendingKey,JSON.stringify(pending));
  }
  if(pending.target!==secret)return;
  const ticket=pending.ticket;
  async function deliver(){
    if(editor.hidden)return;
    observer.disconnect();
    try{
      const files=await shareInbox.readFiles(ticket);
      if(!await accept(files)){
        const retry=document.createElement('button');retry.type='button';retry.textContent='Повторить добавление переданных файлов';
        retry.onclick=()=>{retry.remove();deliver()};feedback.replaceChildren(retry);return;
      }
      await shareInbox.discard(ticket);
    }catch(e){feedback.textContent=e.message}
    sessionStorage.removeItem(pendingKey);
  }
  const observer=new MutationObserver(deliver);observer.observe(editor,{attributes:true,attributeFilter:['hidden']});deliver();
}

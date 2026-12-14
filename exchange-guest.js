import {node,detailsFor,sendReply,ttlText} from './exchange-common.js';
const title=document.querySelector('#title'),content=document.querySelector('#content'),feedback=document.querySelector('#feedback');
async function init(){
  const hash=location.hash.slice(1);
  if(!/^[a-f0-9]{32}\.[a-f0-9]{64}\.[a-f0-9]{64}$/.test(hash))throw Error('Откройте полную ссылку от владельца.');
  const [id,guest,secret]=hash.split('.'),rec={id,guest,secret};
  const {kind,details,ready,expires}=await detailsFor(rec,'guest');
  if(kind!=='review')throw Error('Ссылка больше не действует.');
  title.textContent='Проверить поля декларации';
  content.append(node('p','Действует до '+ttlText(expires)));
  if(ready){feedback.textContent='Проверка отправлена.';return}
  const form=node('form'),submit=node('button','Отправить результат проверки');submit.className='primary';
  let submitReply;
  {
    form.append(node('p','Отметьте поля, которые владельцу стоит перепроверить.'));
    const choices=[];
    for(const f of details.fields){
      const label=node('label'),check=node('input');check.type='checkbox';choices.push([f.key,check]);
      label.append(check,f.label+' — '+f.value);form.append(label);
    }
    const comment=node('textarea'),label=node('label','Комментарий для владельца');comment.maxLength=800;label.append(comment);form.append(label);
    submitReply=()=>sendReply(rec,{flags:choices.filter(([,c])=>c.checked).map(([k])=>k),comment:comment.value});
  }
  form.append(submit);content.append(form);form.onsubmit=async e=>{
    e.preventDefault();submit.disabled=true;
    try{await submitReply();form.remove();feedback.textContent='Проверка отправлена.'}
    catch(e){feedback.textContent=e.message;submit.disabled=false}
  };
}
window.addEventListener('hashchange',()=>location.reload());
init().catch(e=>{title.textContent='Запрос недоступен';feedback.textContent=e.message});

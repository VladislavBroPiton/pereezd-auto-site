import {fields} from './form.js';
import {node,createExchange,exchange,guestUrl,detailsFor,readReply,ttlText} from './exchange-common.js';
import {openFeedback,sourceSnapshot} from './review-feedback.js';

const button=(text,action)=>{
  const b=node('button',text);b.type='button';b.onclick=action;return b;
};
const active=(data)=>Object.entries(data).filter(([k,v])=>k.startsWith('_exchange_')&&v).map(([k,v])=>[k,JSON.parse(v)]).filter(([,rec])=>rec.kind==='review');

export function setupExchange({getData,getSecret,saveEntry,focusField,ensureDraftId}){
  const css=document.createElement('link');css.rel='stylesheet';css.href='/pereezd-auto-site/exchange.css';document.head.append(css);
  const panel=node('details');panel.id='exchange-tools';panel.className='journey exchange-panel';
  const summary=node('summary','Проверка выбранных полей'),tools=node('div'),form=node('div'),list=node('div'),status=node('p');
  status.setAttribute('role','status');panel.append(summary,tools,form,list,status);document.querySelector('#gap-help').before(panel);
  function showGuestLink(rec){
    const text=guestUrl(rec);
    const label=node('label','Ссылка для проверяющего'),value=node('textarea');
    value.rows=3;value.readOnly=true;value.value=text;label.append(value);
    const copy=button('Копировать',async()=>{try{await navigator.clipboard.writeText(text);status.textContent='Скопировано.'}catch{value.focus();value.select()}});
    return [label,copy];
  }
  async function create(kind,details,extra,submit){
    if(active(getData()).filter(([,r])=>r.expires*1000>Date.now()).length>=8){status.textContent='Отзовите одну из восьми действующих ссылок.';return}
    submit.disabled=true;
    try{
      const rec={...await createExchange(kind,details,await ensureDraftId()),...extra};
      try{await saveEntry('_exchange_'+rec.id,JSON.stringify(rec))}
      catch(e){await exchange(rec,'owner','',{method:'DELETE'}).catch(()=>{});throw e}
      form.replaceChildren();draw();status.textContent='Ссылка создана. Передайте её получателю.';return rec;
    }catch(e){status.textContent=e.message}finally{submit.disabled=false}
  }
  function review(){
    form.replaceChildren();status.textContent='';
    const choices=[];
    for(const group of new Set(fields.map(f=>f.group))){
      const box=node('fieldset');box.append(node('legend',group));
      for(const field of fields.filter(f=>f.group===group&&getData()[f.key])){
        const label=node('label'),check=node('input');check.type='checkbox';check.checked=group==='Автомобиль';
        choices.push([field,check]);label.append(check,field.label+' — '+getData()[field.key]);box.append(label);
      }
      if(box.children.length>1)form.append(box);
    }
    if(!choices.length){status.textContent='Сначала заполните хотя бы одно поле.';return}
    form.prepend(node('h3','Что показать проверяющему?'),node('p','Ссылка на 48 часов откроет копию только отмеченных значений. Получатель сможет оставить замечания.'));
    const submit=button('Создать ссылку для проверки',()=>{
      const selected=choices.filter(([,c])=>c.checked).map(([f])=>({key:f.key,label:f.label,value:getData()[f.key]||''}));
      if(!selected.length){status.textContent='Выберите хотя бы одно поле.';return}
      const sources=Object.fromEntries(selected.map(f=>[f.key,sourceSnapshot(getData(),f.key)]));
      create('review',{fields:selected},{sources},submit);
    });form.append(submit);
  }
  async function inspect(rec,output){
    output.replaceChildren();const state=await detailsFor(rec,'owner');
    if(!state.ready){output.textContent='Ответ пока не поступил.';return}
      const reply=await readReply(rec),flags=new Set(Array.isArray(reply.flags)?reply.flags:[]),permitted=state.details.fields.filter(f=>flags.has(f.key));
      output.append(node('p',permitted.length?'Проверяющий отметил поля:':'Проверка завершена. Отмеченных полей нет.'));
      window.dispatchEvent(new CustomEvent('ptd-review-inspected',{detail:{id:rec.id,flags:permitted.map(f=>f.key)}}));
      for(const f of permitted)output.append(button(f.label+' — '+f.value,()=>openFeedback({
        field:f,comment:typeof reply.comment==='string'?reply.comment:'',rec,getData,getSecret,focusField,
        mark:async(value,basis)=>{
          const key='_exchange_'+rec.id,current=JSON.parse(getData()[key]||'null');
          if(!current)throw Error('Запрос уже закрыт.');
          if(getData()[f.key]!==value)throw Error('Значение поля изменилось. Сверьте его повторно.');
          await saveEntry(key,JSON.stringify({...current,sources:{...current.sources,[f.key]:basis},
            resolutions:{...current.resolutions,[f.key]:{value,at:Date.now()}}}));
        },
        findFollowup:value=>active(getData()).map(([,child])=>child).find(child=>
          child.reviewOf===rec.id&&child.reviewField===f.key&&child.reviewValue===value&&child.expires*1000>Date.now()),
        again:(value,basis,submit)=>create('review',{fields:[{key:f.key,label:f.label,value}]},
          {reviewOf:rec.id,reviewField:f.key,reviewValue:value,sources:{[f.key]:basis}},submit),
        showLink:showGuestLink
      })));
      if(typeof reply.comment==='string'&&reply.comment.trim())output.append(node('p','Комментарий: '+reply.comment.slice(0,800)));
  }
  const visible=new Map();
  function draw(){
    visible.clear();
    list.replaceChildren();for(const [key,rec] of active(getData()).reverse()){
      const row=node('section');row.className='exchange-row';
      row.append(node('h3',rec.reviewField?'Повторная проверка · '+(fields.find(f=>f.key===rec.reviewField)?.label||'поле'):'Проверка полей'),node('small','Действует до '+ttlText(rec.expires)));
      const output=node('div'),expired=rec.expires*1000<=Date.now();
      visible.set(rec.id,{row,rec,output});
      if(!expired&&!rec.completed){
        const link=node('details');link.append(node('summary','Показать ссылку'),...showGuestLink(rec));row.append(link);
        const inspectBtn=button('Проверить ответ',async()=>{inspectBtn.disabled=true;try{await inspect(rec,output)}catch(e){output.textContent=e.message}finally{inspectBtn.disabled=false}});row.append(inspectBtn);
      }
      const revoke=button(rec.completed?'Завершить закрытие запроса':expired?'Убрать истёкшую ссылку':'Отозвать ссылку',async()=>{
        revoke.disabled=true;try{
          try{await exchange(rec,'owner','',{method:'DELETE'})}catch(e){if(e.status!==404)throw e}
          await saveEntry(key,'');draw();status.textContent='Ссылка закрыта.';
        }catch(e){status.textContent=e.message;revoke.disabled=false}
      });row.append(revoke,output);list.append(row);
    }
  }
  tools.append(button('Отправить поля на проверку',review));
  let opening=false;
  panel.ontoggle=()=>{if(panel.open&&!opening)draw();opening=false};
  async function openRecord(id,inspectReply=false){
    if(!panel.open){opening=true;panel.open=true}
    draw();const item=visible.get(id);
    if(!item){status.textContent='Запрос уже закрыт.';return false}
    item.row.scrollIntoView({block:'nearest'});
    if(inspectReply){
      try{await inspect(item.rec,item.output)}catch(e){item.output.textContent=e.message;return false}
    }else{
      const link=item.row.querySelector('details');if(link)link.open=true;
    }
    return true;
  }
  return {openRecord};
}

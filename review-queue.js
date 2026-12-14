import {fields} from './form.js';
import {parseDocument} from './scan/parse.js';
import {evidenceControl} from './evidence.js';

const byKey=new Map(fields.map(f=>[f.key,f]));
const readings=new WeakMap();
const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
export const pageLabel=doc=>doc.file.name+(doc.page?' · стр. '+doc.page:'');

// Unknown pages can still carry a precisely labelled field, for example the engine size on a reverse side.
export function pageMatches(docs,draft){
  const found=[];
  for(const doc of docs){
    if(doc.state!=='ready')continue;
    let groups;
    if(doc.parsed){groups=[[doc.kind,doc.parsed.candidates]]}
    else{
      let existing=readings.get(doc);
      if(!existing||existing.text!==doc.text){
        existing={text:doc.text,groups:['passport','vehicle'].map(kind=>[kind,parseDocument(doc.text,kind).candidates])};
        readings.set(doc,existing);
      }
      groups=existing.groups;
    }
    for(const [kind,candidates] of groups)for(const candidate of candidates){
      const field=byKey.get(candidate.key);
      if(!field||draft[field.key]||['price','currency'].includes(field.key))continue;
      found.push({doc,kind,candidate,field});
    }
  }
  return found;
}

export function pagePreview(match,confirm){
  const {doc,candidate,field,kind}=match,dialog=node('dialog'),title=node('h2','Строка для поля «'+field.label+'»');
  dialog.setAttribute('aria-label',title.textContent);
  const close=node('button','Закрыть'),use=node('button','Взять со страницы '+(doc.page||1));
  close.onclick=()=>dialog.close();use.onclick=()=>{confirm(match);dialog.close()};
  dialog.append(close,title,node('p',pageLabel(doc)),node('blockquote',candidate.source),node('p',field.label+' — '+candidate.value),
    evidenceControl(doc,candidate.source,candidate.value));
  if(!doc.kind)dialog.append(node('p','Страница будет отмечена как '+(kind==='vehicle'?'документ на автомобиль':'паспорт')+'.'));
  dialog.append(use);document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
}

export function renderQuestions(host,questions,show){
  const hadFocus=host.contains(document.activeElement);
  host.replaceChildren();host.hidden=!show;if(!show)return;
  const heading=node('h3','Очередь вопросов'),count=node('p','Осталось вопросов: '+questions.length);
  count.setAttribute('role','status');host.append(heading,count);
  if(!questions.length){host.append(node('p','Можно перейти к общей сверке.'));return}
  const index=Math.max(0,questions.findIndex(q=>q.id===host.dataset.current)),current=questions[index];
  if(questions.length>1){
    const label=node('label','Перейти к вопросу'),select=node('select');
    for(const [i,q] of questions.entries())select.add(new Option((i+1)+'. '+q.title,q.id));
    select.value=current.id;select.onchange=()=>{host.dataset.current=select.value;renderQuestions(host,questions,show)};
    label.append(select);host.append(label);
  }
  host.append(node('h4',current.title));
  if(current.detail)host.append(node('p',current.detail));
  current.mount(host);
  if(hadFocus){
    const heading=host.querySelector('h4');heading.tabIndex=-1;heading.focus({preventScroll:true});
  }
}

export function controlQuestion(id,title,control,detail){
  return {id,title,detail,mount(host){
    if(control.tagName==='SELECT'){
      const select=control.cloneNode(true);select.removeAttribute('id');select.value=control.value;select.setAttribute('aria-label',title);
      select.onchange=()=>{control.value=select.value;control.dispatchEvent(new Event('change',{bubbles:true}))};host.append(select);
    }else{
      const button=node('button',control.textContent);button.type='button';button.onclick=()=>control.click();host.append(button);
    }
  }};
}

import {fields} from './form.js';
import {parseDocument} from './scan/parse.js';
import {attachSources} from './return-review.js';
const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
export const photoField=key=>fields.find(f=>f.key===key&&f.group!=='Поездка');
export function captureField(field,getDraft,applyValues,requestId){
  const dialog=node('dialog'),title=node('h2','Доснять поле «'+field.label+'»'),guide=node('p','Снимите страницу целиком так, чтобы строка «'+field.label+'» была хорошо видна.');
  dialog.id='field-photo';dialog.setAttribute('aria-label',title.textContent);
  const kind=field.group==='Декларант'?'passport':['price','currency'].includes(field.key)?'invoice':'vehicle';
  const choose=node('input');choose.type='file';choose.accept='.pdf,.jpg,.jpeg,.png,.webp';choose.hidden=true;
  const camera=node('input');camera.type='file';camera.accept='image/*';camera.capture='environment';camera.hidden=true;
  const shoot=node('button','Сфотографировать строку'),pick=node('button','Выбрать файл'),cancel=node('button','Закрыть'),status=node('p'),review=node('div');
  status.setAttribute('role','status');dialog.append(title,guide,shoot,pick,choose,camera,status,review,cancel);document.body.append(dialog);
  let job,baseline=getDraft()[field.key]||'';
  shoot.onclick=()=>camera.click();pick.onclick=()=>choose.click();cancel.onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{job?.abort();dialog.remove()},{once:true});
  async function load(file){
    if(!file)return;
    job?.abort();job=new AbortController();const {signal}=job;review.replaceChildren();status.textContent='Читаем страницу…';
    try{
      const {checkPhoto}=await import('./photo-quality.js');
      file=await checkPhoto(file,signal);
      if(signal.aborted)return;
      if(!file){status.textContent='Снимок пропущен. Выберите другой файл.';return}
      const {readDocument}=await import('./scan/read.js'),text=await readDocument(file,{signal});
      if(signal.aborted)return;
      const parsed=parseDocument(text,kind),candidates=parsed.candidates.filter(c=>c.key===field.key);
      const lines=[...new Set(text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
      const source=node('select'),lineLabel=node('label','Строка документа');lineLabel.append(source);
      const editor=field.options?node('select'):node('input');
      if(field.options){editor.add(new Option('Выберите значение',''));for(const opt of field.options)editor.add(new Option(opt.label??opt,opt.value??opt))}
      else{editor.type=field.type==='textarea'?'text':field.type||'text';if(field.pattern)editor.pattern=field.pattern;editor.maxLength=field.maxLength||400;if(editor.type==='number'){editor.min=field.key==='price'?'0.01':'0';editor.step=field.key==='price'?'any':'1'}}
      editor.required=true;const label=node('label',field.label);label.append(editor);
      source.add(new Option('Выберите строку',''));for(const line of new Set([...candidates.map(c=>c.source),...lines]))if(line)source.add(new Option(line,line));
      source.onchange=()=>{const found=candidates.find(c=>c.source===source.value);editor.value=found?.value||''};
      if(candidates.length===1){source.value=candidates[0].source;editor.value=candidates[0].value}
      const confirm=node('button','Подтвердить только это поле');
      confirm.onclick=async()=>{
        if(!source.value){status.textContent='Выберите строку оригинала.';return}
        if(!editor.reportValidity()||!editor.value.trim())return;
        if((getDraft()[field.key]||'')!==baseline){baseline=getDraft()[field.key]||'';status.textContent='Значение на другом устройстве изменилось: '+baseline+'. Сверьте его и подтвердите ещё раз.';return}
        const values={[field.key]:editor.value.trim(),['_excerpt_'+field.key]:source.value.slice(0,200)};
        const current=getDraft();if(field.key==='price'&&current.currency&&parsed.candidates.some(c=>c.key==='currency'&&c.value!==current.currency)){status.textContent='В документе другая валюта. Используйте обычный импорт договора для замены стоимости и валюты вместе.';return}
        attachSources(values,{[field.key]:{file,kind}});values._fieldPhoto=requestId;
        confirm.disabled=true;
        try{await applyValues(values,true);dialog.close()}catch(e){status.textContent=e.message;confirm.disabled=false}
      };
      status.textContent=candidates.length===1?'Проверьте значение.':'Выберите строку и укажите значение поля.';
      review.append(lineLabel,label,confirm);
    }catch(e){if(!signal.aborted)status.textContent=e.message}
  }
  choose.onchange=()=>load(choose.files[0]);camera.onchange=()=>load(camera.files[0]);dialog.showModal();
}

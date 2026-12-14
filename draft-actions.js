import {fields} from './form.js';
import {attachSources} from './return-review.js';
const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const button=(text,action)=>Object.assign(node('button',text),{type:'button',onclick:action});
const source=(data,key)=>JSON.parse(data['_source_'+key]||'null');
export function journal(data,values){
  const keys=Object.keys(values).filter(k=>k!=='_undo'&&values[k]!==data[k]);
  if(keys.length)values._undo=JSON.stringify(keys.map(k=>[k,data[k]??'',values[k]]));
}
export function setupActions(get,commit,focus){
  const panel=node('details'),summary=node('summary','Исправить сведения или заменить договор');
  panel.className='journey';panel.append(summary);document.querySelector('#gap-help').after(panel);
  const dialog=node('dialog'),heading=node('h2'),content=node('div'),alert=node('p');
  alert.setAttribute('role','status');dialog.append(button('Закрыть',()=>dialog.close()),heading,content,alert);document.body.append(dialog);
  function show(title){heading.textContent=title;content.replaceChildren();alert.textContent='';dialog.showModal()}
  function option(label,checked){const row=node('label'),box=node('input');row.className='owner-choice';box.type='checkbox';box.checked=checked;row.append(box,label);content.append(row);return box}
  const undo=button('Отменить последний импорт',()=>{
    show('Отмена последнего импорта');
    const data={...get()},entries=JSON.parse(data._undo||'[]'),rows=[];
    for(const f of fields){
      const e=entries.find(x=>x[0]===f.key);if(!e)continue;
      const edited=(data[f.key]||'')!==e[2];
      rows.push([f,option(f.label+' — '+(data[f.key]||'пусто')+' → '+(e[1]||'пусто')+(edited?' · изменено после импорта':''),!edited),data[f.key]]);
    }
    if(!rows.length){content.append(node('p','Нет изменений полей для отмены.'));return}
    content.append(button('Вернуть выбранные значения',()=>{
      const update={},selected=rows.filter(([,b])=>b.checked);
      if(selected.some(([f,,before])=>get()[f.key]!==before)||get()._undo!==data._undo){alert.textContent='Сведения изменились. Откройте отмену ещё раз.';return}
      for(const [f] of selected)for(const [k,v] of entries)if([f.key,'_source_'+f.key,'_excerpt_'+f.key].includes(k)||k==='_gel'&&['price','currency'].includes(f.key))update[k]=v;
      if(!selected.length){alert.textContent='Все значения сохранены. Выберите поля для отмены или закройте окно.';return}
      update._undo='';commit(update);dialog.close()
    }));
  });
  const bulk=button('Исправить повторяющееся значение',()=>{
    show('Найти одинаковое значение');const from=node('input'),to=node('input');from.placeholder='Как сейчас';to.placeholder='Чем заменить';
    const label=(title,i)=>{const l=node('label',title);l.append(i);return l};content.append(label('Найти в полях',from),label('Новое значение',to));
    const result=node('div');content.append(button('Показать совпадения',()=>{
      result.replaceChildren();const a=from.value.trim(),b=to.value.trim();if(!a||!b)return;
      const selects=[];
      for(const f of fields){
        const old=get()[f.key]||'';if(!old.includes(a))continue;
        const proposed=old.split(a).join(b);
        const probe=document.createElement('input');probe.type=f.type==='textarea'?'text':f.type||'text';if(f.pattern)probe.pattern=f.pattern;probe.value=proposed;
        const valid=(!f.options||f.options.some(x=>(x.value??x)===proposed))&&probe.value===proposed&&probe.checkValidity()&&proposed.length<=(f.maxLength||400);
        const l=node('label'),c=node('input');l.className='owner-choice';c.type='checkbox';c.checked=valid;c.disabled=!valid;l.append(c,f.label+' — '+old+' → '+proposed);result.append(l);selects.push({f,c,old,proposed});
      }
      if(!selects.length){result.append(node('p','Совпадений нет.'));return}
      result.append(button('Исправить выбранные поля',()=>{
        const update={};for(const {f,c,old,proposed} of selects)if(c.checked){
          if(get()[f.key]!==old){alert.textContent='Значение изменилось. Повторите поиск.';return}
          update[f.key]=proposed;update['_source_'+f.key]='';update['_excerpt_'+f.key]='';if(['price','currency'].includes(f.key))update._gel='';
        }
        if(Object.keys(update).length){commit(update);dialog.close()}
      }));
    }),result);from.oninput=to.oninput=()=>result.replaceChildren();
  });
  const replace=button('Заменить договор',()=>{
    show('Сравнить договор с новой версией');
    const initial={...get()},picker=node('input');picker.type='file';picker.accept='application/pdf,image/jpeg,image/png,image/webp';
    const oldFiles=[...new Set(fields.map(f=>initial['_source_'+f.key]).filter(raw=>raw&&JSON.parse(raw).kind==='invoice'))];
    if(!oldFiles.length){content.append(node('p','Сначала перенесите поля из исходного договора.'));return}
    const selected=node('select');for(const raw of oldFiles)selected.add(new Option(JSON.parse(raw).name||'Договор из текста',raw));
    const name=node('label','Исходный договор');name.append(selected);const upload=node('label','Новая версия');upload.append(picker);content.append(name,upload);
    selected.onchange=()=>{picker.value='';content.querySelector('.replacement')?.remove()};
    picker.onchange=async()=>{
      content.querySelector('.replacement')?.remove();let file=picker.files[0];if(!file)return;
      const area=node('div');area.className='replacement';content.append(area);alert.textContent='Читаем новую версию…';
      try{
        const {readDocument}=await import('./scan/read.js'),{parseDocument}=await import('./scan/parse.js');
        const {checkPhoto}=await import('./photo-quality.js');
        if(!area.isConnected||!dialog.open)return;
        file=await checkPhoto(file);
        if(!file){alert.textContent='Снимок пропущен.';picker.value='';return}
        const text=await readDocument(file),{candidates,notes}=parseDocument(text,'invoice');
        if(!area.isConnected||!dialog.open)return;alert.textContent='';const rows=[];
        for(const f of fields){
          const opts=candidates.filter(c=>c.key===f.key);const previous=initial[f.key]||'',mine=initial['_source_'+f.key]===selected.value;
          if(!opts.length){if(mine)area.append(node('p',f.label+' — отсутствует в новой версии, сохранено прежнее значение.'));continue}
          const vals=[...new Set(opts.map(c=>c.value))];if(vals.length!==1){area.append(node('p',f.label+' — несколько вариантов, нужна отдельная сверка.'));continue}
          const candidate=opts[0],l=node('label'),check=node('input');l.className='owner-choice';check.type='checkbox';check.checked=mine||!previous;
          l.append(check,f.label+' — '+(previous||'пусто')+(previous===candidate.value?' · совпадает':' → '+candidate.value)+(previous&&!mine?' · из другого источника или изменено вручную':''));area.append(l);rows.push({f,candidate,check});
        }
        for(const note of notes)area.append(node('small',note));
        if(!rows.length){area.append(node('p','Подходящие значения не найдены.'));return}
        const paired=rows.filter(r=>['price','currency'].includes(r.f.key));
        if(paired.length!==2||paired.some(r=>!r.check.checked))for(const r of paired)r.check.checked=false;
        for(const row of paired)row.check.onchange=()=>{for(const r of paired)r.check.checked=paired.length===2&&row.check.checked};
        area.append(button('Применить новую версию',()=>{
          const values={},docs={},excerpts={};const money=rows.filter(r=>['price','currency'].includes(r.f.key));
          if(money.some(r=>r.check.checked)&&(money.length!==2||money.some(r=>!r.check.checked))){alert.textContent='Подтвердите стоимость и валюту вместе.';return}
          for(const {f,candidate,check} of rows)if(check.checked){
            if((get()[f.key]||'')!==(initial[f.key]||'')){alert.textContent='Поле изменилось. Откройте сравнение повторно.';return}
            values[f.key]=candidate.value;docs[f.key]={kind:'invoice',file};excerpts['_excerpt_'+f.key]=(candidate.source||'').slice(0,200);
          }
          if(!Object.keys(values).length)return;
          Object.assign(values,excerpts);attachSources(values,docs);journal(get(),values);commit(values);dialog.close();
        }));
      }catch(e){if(area.isConnected)alert.textContent=e.message}
    };
  });
  panel.append(bulk,replace,undo);
  const resume=node('button');resume.type='button';document.querySelector('#gap-help').before(resume);
  const evidence=node('p');evidence.hidden=true;document.querySelector('#heading').after(evidence);
  let task;
  resume.onclick=()=>{
    if(task){focus(task.key);const src=source(get(),task.key),line=get()['_excerpt_'+task.key];
      evidence.hidden=!src&&!line;evidence.textContent=src||line?'Источник: '+(src?.name||'Перенесённые сведения')+(line?' · '+line:''):'';}
  };
  return ()=>{
    const d=get();undo.disabled=!d._undo;
    task=fields.find(f=>f.key===d._resume)||fields.find(f=>f.required&&!d[f.key]);
    resume.hidden=!task||!fields.some(f=>d[f.key]);resume.textContent=task?(d['_excerpt_'+task.key]?'Продолжить сверку · ':'Продолжить · ')+task.label:'';
    evidence.hidden=true;
  };
}

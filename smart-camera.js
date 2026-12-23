import {possibleGlare} from './live-camera.js';
import {corners,projection} from './scan/photo.js';

function inspect(ctx,w,h,previous){
  const pixels=ctx.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h);
  let brightness=0,delta=0;
  for(let i=0;i<gray.length;i++){
    const j=i*4;
    gray[i]=(54*pixels[j]+183*pixels[j+1]+19*pixels[j+2])>>8;
    brightness+=gray[i];
    if(previous?.gray.length===gray.length)delta+=Math.abs(previous.gray[i]-gray[i]);
  }
  const q=corners(gray,w,h);
  const state={gray,q};
  const warn=message=>({...state,message});
  if(brightness<gray.length*30)return warn('Добавьте света без вспышки');
    if(!q){
    let rim=0;
    for(let i=0;i<w;i++)rim+=(gray[i]>120)+(gray[gray.length-1-i]>120);
    for(let i=0;i<h;i++)rim+=(gray[i*w]>120)+(gray[i*w+w-1]>120);
    return warn(rim>(w+h)*.12?'Отодвиньте камеру. Нужны все четыре угла':'Положите документ на тёмный фон и поднесите камеру ближе');
  }
  const xs=q.map(v=>v[0]),ys=q.map(v=>v[1]);
  const cx=xs.reduce((a,b)=>a+b)/4,cy=ys.reduce((a,b)=>a+b)/4;
  if(Math.abs(cx-.5)>.13||Math.abs(cy-.5)>.13)return warn('Поместите документ в центр рамки');
  const area=q.reduce((a,[x,y],i)=>a+x*q[(i+1)%4][1]-y*q[(i+1)%4][0],0)/2;
  if(area<.3&&Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys))<.78)return warn('Поднесите камеру ближе');
  if(q.flat().some(v=>v<.028||v>.972))return warn('Немного отодвиньте камеру');
  if(possibleGlare(gray,w,Math.floor(Math.min(...xs)*w),Math.floor(Math.max(...xs)*w),Math.floor(Math.min(...ys)*h),Math.floor(Math.max(...ys)*h)))
    return warn('Уберите блик. Немного измените угол камеры');
  const left=Math.min(...xs),top=Math.min(...ys),spanX=Math.max(...xs)-left,spanY=Math.max(...ys)-top;
  let edge=0,detail=0,ink=0,paper=0,n=0;
  const cells=new Set();
  for(let y=1;y<h-1;y+=1)for(let x=1;x<w-1;x+=1){
    const u=x/w,v=y/h;
    if(!q.every(([a,b],k)=>{
      const [c,d]=q[(k+1)%4];
      return (c-a)*(v-b)-(d-b)*(u-a)>.022;
    }))continue;
    const i=y*w+x;
    paper+=gray[i];n++;
    const g=Math.abs(gray[i+1]-gray[i-1])+Math.abs(gray[i+w]-gray[i-w]);
    if(g<32)continue;
    edge+=g;ink++;
    detail+=Math.abs(4*gray[i]-gray[i+1]-gray[i-1]-gray[i+w]-gray[i-w]);
    cells.add(Math.floor((u-left)*10/spanX)+10*Math.floor((v-top)*10/spanY));
  }
  if(!n||paper/n<76)return warn('Добавьте света без вспышки');
  if(ink<n*.012||cells.size<9||detail/edge<.29)return warn('Наведите резкость на текст');
  if(!previous?.q||delta/gray.length>4||q.some(([x,y],i)=>Math.hypot(x-previous.q[i][0],y-previous.q[i][1])>.012))
    return warn('Удерживайте камеру неподвижно');
  return {...state,ready:true,message:'Не двигайтесь — снимаем автоматически'};
}

// Compare ink in document coordinates so moving the same sheet does not rearm the shutter.
function signature(state,w,h){
  if(!state?.q)return;
  const map=projection(state.q);
  if(!map)return;
  const cells=new Float32Array(24*20),point=[];
  for(let y=0;y<100;y++)for(let x=0;x<120;x++){
    map((x+.5)/120,(y+.5)/100,point);
    const i=Math.floor(point[1]*h)*w+Math.floor(point[0]*w);
    const g=state.gray;
    const diff=Math.abs(g[i-1]-g[i+1])+Math.abs(g[i-w]-g[i+w]);
    cells[Math.floor(y/5)*24+Math.floor(x/5)]+=Math.max(0,diff-18);
  }
  return cells;
}
function similar(a,b){
  let aa=0,bb=0,ab=0;
  for(let i=0;i<a.length;i++){aa+=a[i]*a[i];bb+=b[i]*b[i];ab+=a[i]*b[i]}
  return ab>.88*Math.sqrt(aa*bb);
}

export function smartCamera(title,cloud,series,sections){
  const box=document.createElement('dialog');
  box.id='smart-camera';box.setAttribute('aria-labelledby','shot-title');
  box.innerHTML=`<style>
    #smart-camera{width:min(94vw,560px);max-width:96vw;max-height:96dvh;padding:18px;border:0;border-radius:20px;box-sizing:border-box;color:#153e34}
    #smart-camera::backdrop{background:#071d19cc}
    #smart-camera h2{font-size:21px;margin:0}
    #smart-camera .view{position:relative;background:#102e27;border-radius:14px;overflow:hidden;display:grid;place-items:center;min-height:110px;margin:12px 0}
    #smart-camera video,#smart-camera img{display:block;width:100%;height:100%;object-fit:contain;position:absolute;inset:0}
    #smart-camera .view svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
    #smart-camera polygon{fill:none;stroke:#ffce71;stroke-width:3;vector-effect:non-scaling-stroke;stroke-dasharray:10 6}
    #smart-camera .found{stroke:#b7fb86;stroke-dasharray:none}
    #smart-camera [hidden]{display:none!important}
    #smart-camera [role=status]{font-size:16px;font-weight:650;line-height:1.35;min-height:2.7em;margin:8px 0}
    #smart-camera .shot-actions{display:grid;gap:8px}
    #smart-camera button{width:100%;margin:0;min-height:44px;white-space:normal}
    #smart-camera .dismiss{border:none;text-decoration:underline}
    #smart-camera progress{width:100%;height:7px;accent-color:#24634d;display:block}
    @media(min-width:640px) and (max-height:540px){
      #smart-camera[open]{display:grid;grid-template-columns:1fr 1fr;gap:6px 16px;width:min(96vw,900px);padding:14px}
      #smart-camera .view{grid-column:1;grid-row:1/7;margin:0}
      #smart-camera .shot-actions{gap:4px}
      #smart-camera [role=status]{margin:0}
    }
    #smart-camera.has-checks:has(.view[hidden]){display:block;width:min(94vw,540px)}
    #smart-camera .checks{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin:9px 0 0;padding:0;list-style:none}
    #smart-camera .checks li{position:relative;display:grid;justify-items:center;align-content:center;gap:3px;margin:0;padding:5px 0;border:1px solid #dae4df;border-radius:10px;background:#f6f9f7;font-size:12px;line-height:1.2;font-weight:600;color:#526960}
    #smart-camera .checks li[aria-current]{background:#eff9da;border-color:#427523;box-shadow:inset 0 0 0 1px #427523;color:#153e34}
    #smart-camera .checks li.done{background:#e8f6f0;color:#125436}
    #smart-camera .checks li.done::after{content:'✓';position:absolute;top:2px;right:2px;background:#146641;color:white;border:2px solid white;border-radius:50%;font:bold 13px/18px system-ui;width:18px;text-align:center}
    #smart-camera .checks svg,#smart-camera .checks canvas{display:block;width:90%;height:38px;object-fit:contain;border-radius:5px}
    #smart-camera.has-checks .shot-actions{grid-template-columns:1fr 1fr}
    #smart-camera.has-checks .dismiss{grid-column:1/-1}
    #smart-camera.has-checks button{padding:7px 4px;font-size:15px}
    #smart-camera.has-checks .shutter:disabled{opacity:.7}
    @media(max-width:365px),(max-height:420px){
      #smart-camera.has-checks{padding:12px}
      #smart-camera.has-checks h2{font-size:18px}
      #smart-camera .checks svg,#smart-camera .checks canvas{height:30px}
      #smart-camera .checks{margin:2px 0}
      #smart-camera .checks li{font-size:11px}
      #smart-camera.has-checks [role=status]{font-size:14px}
      #smart-camera.has-checks button{font-size:14px}
    }
    </style>
    <h2 id="shot-title"></h2><div class="summary" hidden></div><ol class="checks" aria-label="Разделы документов" hidden></ol>
    <div class="view"><video autoplay muted playsinline></video><img hidden alt="Снимок документа">
      <svg aria-hidden="true"><polygon/></svg></div>
    <progress max="1" value="0" aria-label="Готовность к съёмке"></progress>
    <div role="status"></div>
    <div class="shot-actions"><button type="button" class="primary shutter">Снять сейчас</button>
    <button type="button" class="alternate">Выбрать файл</button>
    <button type="button" class="dismiss">Закрыть</button></div>`;
  const find=s=>box.querySelector(s),video=find('video'),img=find('img'),guide=find('svg'),
    polygon=find('polygon'),status=find('[role=status]'),meter=find('progress'),
    main=find('.shutter'),alt=find('.alternate'),view=find('.view');
  const summary=find('.summary'),seen=[];
  const checks=find('.checks'),thumbs=new Map();
  let pending,finishSeries,controller,stamp,sequence=0;
  function paint(items,updated=[]){
    if(!items)return;
    checks.hidden=false;box.classList.add('has-checks');
    checks.replaceChildren();
    items.forEach((section,i)=>{
      const li=document.createElement('li');
      const state=section.ready?'готово':section.current?'покажите сейчас':'ожидается';
      li.setAttribute('aria-label',section.title+', '+state);
      if(section.ready)li.className='done';
      else if(section.current)li.setAttribute('aria-current','step');
      if(updated[i]&&pending)thumbs.set(i,pending);
      const thumb=section.current?null:thumbs.get(i);
      if(thumb){
        const copy=document.createElement('canvas');
        copy.width=thumb.width;copy.height=thumb.height;
        copy.getContext('2d').drawImage(thumb,0,0);
        copy.setAttribute('aria-hidden','true');li.append(copy);
      }else{
        // Only the built-in coach illustrations are used here.
        li.innerHTML='<svg aria-hidden="true" viewBox="12 14 196 112" fill="currentColor"><rect x="22" y="20" width="176" height="98" rx="10" fill="white" stroke="currentColor" stroke-width="4"/>'+section.drawing+'</svg>';
      }
      li.append(document.createTextNode(section.label));checks.append(li);
    });
  }
  paint(sections);
  find('h2').textContent=title;
  if(series){
    summary.hidden=false;summary.style.cssText='font-size:14px;color:#32604f;line-height:1.3';
    summary.textContent=cloud?'Серия · Подтвердите каждый снимок перед отправкой':'Серия · Снимки распознаются автоматически на устройстве';
    find('.dismiss').textContent='Завершить серию';
  }
  document.body.append(box);box.showModal();
  const mini=document.createElement('canvas'),ctx=mini.getContext('2d',{willReadFrequently:true});
  let stream,timer,previous,stable=0,epoch=0,url,file,mode,last=0;
  const message=text=>{if(status.textContent!==text)status.textContent=text};
  function stop(){
    epoch++;clearInterval(timer);stream?.getTracks().forEach(t=>t.stop());
    stream=null;video.srcObject=null;previous=null;stable=last=0;
  }
  function release(){
    pending=null;
    if(url)URL.revokeObjectURL(url);
    img.removeAttribute('src');url=file=null;
  }
  function layout(){
    const wide=matchMedia('(min-width:640px) and (max-height:540px)').matches;
    view.style.height=wide?'min(82dvh,420px)':sections?'clamp(100px,calc(92dvh - 412px),470px)':'clamp(120px,calc(92dvh - 350px),480px)';
  }
  layout();window.addEventListener('resize',layout);
  function frame(q){
    const w=video.videoWidth,h=video.videoHeight;
    guide.setAttribute('viewBox','0 0 '+w+' '+h);
    polygon.setAttribute('points',(q||[[.08,.08],[.92,.08],[.92,.92],[.08,.92]]).map(([x,y])=>[x*w,y*h].join(',')).join(' '));
    polygon.classList.toggle('found',!!q);
  }
  function fail(text){
    stop();alt.disabled=false;mode='error';view.hidden=meter.hidden=true;
    message(text);main.disabled=false;main.textContent='Выбрать файл';alt.textContent='Повторить';
  }
  function resume(){
    release();mode='live';previous=null;last=stable=meter.value=0;
    video.hidden=guide.hidden=meter.hidden=false;img.hidden=true;
    main.disabled=alt.disabled=false;main.textContent='Снять сейчас';alt.textContent='Выбрать файл';
    message('Покажите следующую страницу');
  }
  async function accept(){
    if(!file||mode==='reading')return;
    mode='reading';main.disabled=alt.disabled=true;
    controller=new AbortController();
    message('Распознаём страницу…');
    try{
      const data=await series(file,controller);
      if(!box.open)return;
      paint(data.sections,data.updated);
      if(data.end){
        if(data.done===data.total&&data.sections){
          stop();mode='complete';view.hidden=meter.hidden=true;
          find('h2').textContent='Все разделы заполнены';
          summary.textContent='Готово '+data.done+' из '+data.total;
          message('Сверьте данные с документами.');
          main.hidden=alt.hidden=true;find('.dismiss').textContent='Продолжить';
          await new Promise(resolve=>setTimeout(resolve,1500));
        }
        finishSeries('complete');return
      }
      if(!stream){fail('Камера отключилась.');return}
      if(stamp){seen.push(stamp);if(seen.length>12)seen.shift()}
      title=data.title;find('h2').textContent='Далее · '+title;
      summary.textContent=data.note+' · Готово '+data.done+' из '+data.total;
      resume();
    }catch{if(box.open)fail('Не удалось обработать страницу. Попробуйте ещё раз.')}
    finally{controller=null}
  }
  async function take(){
    if(mode!=='live'||video.readyState<2)return;
    mode='saving';main.disabled=true;
    const c=document.createElement('canvas'),scale=Math.min(1,2600/Math.max(video.videoWidth,video.videoHeight));
    c.width=Math.round(video.videoWidth*scale);c.height=Math.round(video.videoHeight*scale);
    try{
      c.getContext('2d').drawImage(video,0,0,c.width,c.height);
      if(sections){
        pending=document.createElement('canvas');
        const ratio=Math.min(192/c.width,128/c.height);
        pending.width=Math.max(1,Math.round(c.width*ratio));
        pending.height=Math.max(1,Math.round(c.height*ratio));
        pending.getContext('2d').drawImage(c,0,0,pending.width,pending.height);
      }
      if(series)stamp=signature(previous,mini.width,mini.height);
      else stop();
      const token=epoch;
      const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.94));
      if(token!==epoch)return;
      if(!blob)throw Error();
      file=new File([blob],(series?'Страница '+(++sequence):title)+'.jpg',{type:'image/jpeg'});
      url=URL.createObjectURL(file);img.src=url;
      video.hidden=guide.hidden=meter.hidden=true;img.hidden=false;
      mode='review';
      if(series&&!cloud){await accept();return}
      main.disabled=false;main.textContent='Использовать снимок';alt.textContent='Переснять';
      message('Проверьте края и текст. '+(cloud?'После подтверждения снимок отправится на облачную сверку.':'Распознавание на устройстве.'));
    }catch{if(box.open)fail('Не удалось сохранить снимок. Повторите съёмку.')}
    finally{c.width=0}
  }
  function tick(){
    if(mode!=='live'||video.readyState<2||!video.videoWidth)return;
    const now=performance.now();
    const scale=Math.min(1,420/Math.max(video.videoWidth,video.videoHeight));
    mini.width=Math.round(video.videoWidth*scale);mini.height=Math.round(video.videoHeight*scale);
    ctx.drawImage(video,0,0,mini.width,mini.height);
    const state=inspect(ctx,mini.width,mini.height,previous);
    if(series&&state.ready&&seen.length){
      const fingerprint=signature(state,mini.width,mini.height);
      if(fingerprint&&seen.some(s=>similar(s,fingerprint))){
        state.ready=false;state.message='Эта страница уже снята. Покажите другую или нажмите «Снять сейчас».';
      }
    }
    frame(state.q);message(state.message);
    if(!state.ready||now-last>450)stable=0;
    else if(!stable)stable=now;
    previous=state;last=now;
    meter.value=stable?Math.min(1,(now-stable)/1100):0;
    if(meter.value===1)take();
  }
  async function start(){
    stop();release();const token=epoch;
    mode='request';main.disabled=true;main.textContent='Снять сейчас';alt.textContent='Выбрать файл';
    img.hidden=guide.hidden=true;view.hidden=video.hidden=meter.hidden=false;meter.value=0;
    message('Разрешите доступ к камере для автосъёмки.');
    if(!navigator.mediaDevices?.getUserMedia)return fail('Камера недоступна. Выберите готовый снимок.');
    try{
      const input=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1920}},audio:false});
      if(token!==epoch){input.getTracks().forEach(t=>t.stop());return}
      stream=input;
      input.getVideoTracks()[0].onended=()=>{if(token===epoch)fail('Камера отключилась.')};
      video.srcObject=input;await video.play();
      if(token!==epoch)return;
      mode='live';guide.hidden=false;main.disabled=false;
      timer=setInterval(tick,160);tick();
    }catch(e){if(token===epoch)fail(e.name==='NotAllowedError'?'Доступ к камере закрыт. Разрешите его в браузере или выберите файл.':'Камера недоступна или занята. Выберите файл или повторите попытку.')}
  }
  return new Promise(resolve=>{
    function finish(value){
      if(!box.open)return;
      controller?.abort();stop();release();thumbs.clear();checks.replaceChildren();box.close();box.remove();
      window.removeEventListener('resize',layout);window.removeEventListener('pagehide',leave);
      document.removeEventListener('visibilitychange',hide);resolve(value);
    }
    finishSeries=finish;
    const leave=()=>finish(null);
    const hide=()=>{if(document.hidden&&(series||mode!=='review'))leave()};
    document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',leave);
    box.oncancel=e=>{e.preventDefault();leave()};
    find('.dismiss').onclick=leave;
    main.onclick=()=>mode==='review'?(series?accept():finish(file)):mode==='error'?finish('choose'):take();
    alt.onclick=()=>mode==='review'&&series?resume():['review','error'].includes(mode)?start():finish('choose');
    start();
  });
}







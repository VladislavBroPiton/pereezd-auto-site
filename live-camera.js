// Preview frames are analysed on-device. Only the accepted frame enters OCR.
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
export function possibleGlare(frame,w,left,right,top,bottom){
  const visited=new Uint8Array(frame.length),queue=new Int32Array(frame.length),area=(right-left)*(bottom-top);
  for(let y=top+1;y<bottom;y++)for(let x=left+1;x<right;x++){
    const seed=y*w+x;if(visited[seed]||frame[seed]<248)continue;
    let head=0,tail=1,minX=x,maxX=x,minY=y,maxY=y;
    queue[0]=seed;visited[seed]=1;
    while(head<tail){
      const i=queue[head++],px=i%w,py=Math.floor(i/w);
      minX=Math.min(minX,px);maxX=Math.max(maxX,px);minY=Math.min(minY,py);maxY=Math.max(maxY,py);
      for(const next of [i-1,i+1,i-w,i+w]){
        if(visited[next]||frame[next]<248)continue;
        const nx=next%w,ny=Math.floor(next/w);if(nx<left||nx>right||ny<top||ny>bottom)continue;
        visited[next]=1;queue[tail++]=next;
      }
    }
    if(tail<area*.004||tail>area*.19||tail<(maxX-minX+1)*(maxY-minY+1)*.4)continue;
    if(minX<=left+2||minY<=top+2||maxX>=right-2||maxY>=bottom-2)continue;
    const surround=[];
    for(let i=1;i<=5;i++){
      const sx=minX+Math.floor((maxX-minX)*i/6),sy=minY+Math.floor((maxY-minY)*i/6);
      surround.push(frame[(minY-3)*w+sx],frame[(maxY+3)*w+sx],frame[sy*w+minX-3],frame[sy*w+maxX+3]);
    }
    if(median(surround)<219)return true;
  }
  return false;
}
export function assessFrame(rgba,w,h,previous){
  const frame=new Uint8Array(w*h),hist=new Uint32Array(256);
  for(let i=0;i<frame.length;i++){
    const p=i*4;frame[i]=(54*rgba[p]+183*rgba[p+1]+19*rgba[p+2])>>8;hist[frame[i]]++;
  }
  const fail=message=>({ready:false,message,frame});
  let sum=0,p85=255;for(let i=0;i<256;i++){sum+=hist[i];if(sum>=frame.length*.85){p85=i;break}}
  if(p85<85)return fail('Слишком темно. Добавьте освещение.');
  const side=Math.max(2,Math.floor(Math.min(w,h)*.04)),corners=[];
  for(const x of [side,w-1-side])for(const y of [side,h-1-side])corners.push(frame[y*w+x]);
  const background=median(corners),threshold=Math.max(70,background+(p85-background)*.48);
  if(p85-background<23)return fail('Границы страницы плохо видны. Положите документ на контрастный фон.');
  const xs=[],ys=[];
  for(let y=0;y<h;y++){let n=0;for(let x=0;x<w;x++)if(frame[y*w+x]>threshold)n++;if(n>w*.23)ys.push(y)}
  for(let x=0;x<w;x++){let n=0;for(let y=0;y<h;y++)if(frame[y*w+x]>threshold)n++;if(n>h*.23)xs.push(x)}
  if(!xs.length||!ys.length)return fail('Наведите камеру на освещённую страницу.');
  const left=xs[0],right=xs.at(-1),top=ys[0],bottom=ys.at(-1);
  const cut=[left<2?'левый':'',right>w-3?'правый':'',top<2?'верхний':'',bottom>h-3?'нижний':''].filter(Boolean);
  if(cut.length)return fail('Возможно, '+cut[0]+' край за кадром. Отодвиньте камеру.');
  if((right-left)*(bottom-top)<w*h*.26)return fail('Поднесите камеру ближе, сохраняя края в кадре.');
  if(possibleGlare(frame,w,left,right,top,bottom))return fail('Возможен блик. Немного наклоните документ или измените освещение.');
  let sharp=0,detail=0,move=0,total=0;
  for(let y=top+2;y<bottom-1;y++)for(let x=left+2;x<right-1;x++){
    const i=y*w+x,value=frame[i];
    const gradient=Math.abs(frame[i-1]-frame[i+1])+Math.abs(frame[i-w]-frame[i+w]);
    if(gradient>35){detail++;sharp+=Math.abs(4*value-frame[i-1]-frame[i+1]-frame[i-w]-frame[i+w])}
    if(previous?.length===frame.length)move+=Math.abs(previous[i]-value);
    total++;
  }
  if(detail<total*.009||sharp/Math.max(1,detail)<14)return fail('Текст плохо различим. Удерживайте телефон неподвижно и дождитесь фокусировки.');
  if(!previous||move/Math.max(total,1)>4)return fail('Удерживайте телефон неподвижно.');
  return {ready:true,message:'Края и детали видны. Можно снимать.',frame};
}
const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
export function liveCapture(onCapture,fallback){
  if(!navigator.mediaDevices?.getUserMedia){fallback();return}
  const dialog=document.createElement('dialog'),title=node('h2','Камера документа'),video=document.createElement('video'),guide=node('p','Запрашиваем камеру…'),auto=document.createElement('input'),label=node('label',''),take=node('button','Снять сейчас'),native=node('button','Открыть обычную камеру'),cancel=node('button','Закрыть');
  dialog.id='live-camera';dialog.setAttribute('aria-label','Камера документа');video.playsInline=true;video.muted=true;video.autoplay=true;
  video.style.cssText='display:block;width:100%;max-height:52vh;object-fit:contain;background:#161c18';
  guide.setAttribute('role','status');auto.type='checkbox';label.className='owner-choice';label.append(auto,' Автосъёмка, когда страница в фокусе');take.disabled=true;
  dialog.append(title,video,guide,label,take,native,cancel);document.body.append(dialog);dialog.showModal();
  const sample=document.createElement('canvas'),ctx=sample.getContext('2d',{willReadFrequently:true});
  let stream,timer,previous,readySince=0,busy=false;
  const end=()=>{clearInterval(timer);stream?.getTracks().forEach(track=>track.stop());video.srcObject=null;document.removeEventListener('visibilitychange',hide);dialog.remove()};
  const hide=()=>{if(document.hidden&&dialog.open)dialog.close()};
  document.addEventListener('visibilitychange',hide);dialog.addEventListener('close',end,{once:true});cancel.onclick=()=>dialog.close();native.onclick=()=>{dialog.close();fallback()};
  auto.onchange=()=>{readySince=0};
  async function shot(){
    if(!video.videoWidth||busy)return;
    busy=true;take.disabled=true;
    try{
      const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;
      canvas.getContext('2d').drawImage(video,0,0);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.92));if(!dialog.open)return;
      if(!blob)throw Error('Не удалось получить снимок. Попробуйте обычную камеру.');
      onCapture(new File([blob],'Документ-'+Date.now()+'.jpg',{type:'image/jpeg'}));dialog.close();
    }catch(e){guide.textContent=e.message;busy=false;take.disabled=false}
  }
  take.onclick=shot;
  navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1440}},audio:false}).then(async media=>{
    if(!dialog.open){media.getTracks().forEach(t=>t.stop());return}
    stream=media;video.srcObject=media;await video.play();if(!dialog.open)return;
    timer=setInterval(()=>{
      if(!video.videoWidth||busy)return;
      take.disabled=false;const scale=Math.min(1,300/Math.max(video.videoWidth,video.videoHeight));
      sample.width=Math.max(1,Math.round(video.videoWidth*scale));sample.height=Math.max(1,Math.round(video.videoHeight*scale));
      ctx.drawImage(video,0,0,sample.width,sample.height);
      const result=assessFrame(ctx.getImageData(0,0,sample.width,sample.height).data,sample.width,sample.height,previous);previous=result.frame;
      if(guide.textContent!==result.message)guide.textContent=result.message;
      if(!auto.checked||!result.ready){readySince=0;return}
      readySince||=performance.now();if(performance.now()-readySince>=1200)shot();
    },240);
  }).catch(()=>{if(dialog.open){stream?.getTracks().forEach(track=>track.stop());guide.textContent='Предпросмотр недоступен. Разрешите доступ к камере в браузере или откройте обычную камеру.'}});
}


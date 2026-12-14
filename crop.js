// Returns a cropped replacement file only after explicit confirmation.
export async function cropPhoto(file){
  const image=new Image(),url=URL.createObjectURL(file);
  const dialog=document.createElement('dialog');dialog.className='crop-dialog';
  try{
    image.src=url;await image.decode();
    if(image.naturalWidth*image.naturalHeight>50000000)throw Error('Для обрезки выберите снимок до 50 мегапикселей.');
    dialog.setAttribute('aria-label','Обрезать снимок');
    const heading=document.createElement('h2');heading.textContent='Обрезать снимок';
    const box=document.createElement('div'),frame=document.createElement('div');
    box.className='crop-preview';image.alt='Область снимка для распознавания';box.append(image,frame);dialog.append(heading,box);
    const margins={left:0,right:0,top:0,bottom:0};
    for(const [side,labelText] of Object.entries({left:'Слева',right:'Справа',top:'Сверху',bottom:'Снизу'})){
      const label=document.createElement('label'),input=document.createElement('input'),caption=document.createElement('span');
      input.type='range';input.min='0';input.max='48';input.value='0';input.setAttribute('aria-label',labelText);
      function update(){margins[side]=Number(input.value)/100;frame.style[side]=input.value+'%';caption.textContent=labelText+' · '+input.value+'%'}
      input.oninput=update;update();label.append(caption,input);dialog.append(label);
    }
    const confirm=document.createElement('button'),cancel=document.createElement('button'),actions=document.createElement('div');
    confirm.textContent='Использовать выделенную область';confirm.className='primary';cancel.textContent='Отмена';actions.className='actions';
    actions.append(cancel,confirm);dialog.append(actions);document.body.append(dialog);dialog.showModal();
    const accepted=await new Promise(resolve=>{
      confirm.onclick=()=>resolve(true);cancel.onclick=()=>resolve(false);
      dialog.addEventListener('cancel',e=>{e.preventDefault();resolve(false)},{once:true});
    });
    if(!accepted)return null;
    const w=image.naturalWidth,h=image.naturalHeight,sw=w*(1-margins.left-margins.right),sh=h*(1-margins.top-margins.bottom);
    const canvas=document.createElement('canvas'),scale=Math.min(1,2600/Math.max(sw,sh));
    canvas.width=Math.max(1,Math.round(sw*scale));canvas.height=Math.max(1,Math.round(sh*scale));
    canvas.getContext('2d').drawImage(image,w*margins.left,h*margins.top,sw,sh,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));
    if(!blob)throw Error('Не удалось подготовить выделенную область.');
    return new File([blob],file.name.replace(/\.[^.]*$/,'')+'-фрагмент.jpg',{type:blob.type});
  }finally{dialog.remove();URL.revokeObjectURL(url)}
}

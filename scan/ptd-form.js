// Read only visible text widgets in recognized slots of the A4 passenger form.
// Field names vary by PDF editor. No JavaScript or actions from the PDF are run.
const iso=s=>s.replace(/^(\d\d)\.(\d\d)\.(\d{4})$/,'$3-$2-$1');
function realDate(s){
  if(!/^\d\d\.\d\d\.\d{4}$/.test(s))return false;
  const d=new Date(iso(s));
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===iso(s);
}
export function filledPage(text,widgets){
  const front=/пассажирская\s+таможенная\s+декларация/iu.test(text)&&/сведения о декларанте/iu.test(text);
  const back=/номер кузова/iu.test(text)&&/номер шасси/iu.test(text)&&/прицеп/iu.test(text)&&/стоимость/iu.test(text);
  if(!front&&!back)return;
  const slot=(x,y)=>{
    const found=widgets.filter(w=>Math.abs(w.x-x)<5&&Math.abs(w.y-y)<5);
    if(found.length>1)throw Error('Поля декларации перекрываются. Выберите другую копию.');
    return found[0]?.value||'';
  };
  const out={};
  if(front){
    const doc=slot(56,176).match(/^паспорт\s+РФ\s*№?\s*(\d{4})\s*(\d{6})[,]?\s*(?:выдан|от)\s+(\d\d\.\d\d\.\d{4})(?:\s+\d{3}\s*-\s*\d{3})?$/iu);
    if(!doc||!realDate(doc[3]))return;
    Object.assign(out,{documentType:'Паспорт',documentCountry:'Россия',documentNumber:doc[1]+' '+doc[2],documentDate:iso(doc[3])});
    for(const [key,x] of [['surname',56],['name',199],['patronymic',369]]){
      const value=slot(x,142);
      if(/^[\p{L} '-]{2,80}$/u.test(value))out[key]=value;
    }
    const address=slot(56,208);
    if(address.length>=8&&address.length<=240&&!/[<>_]/.test(address))out.address=address;
  }else{
    const vin=slot(316,426).toUpperCase();
    if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin))return;
    out.vin=vin;
    const model=slot(56,426).match(/^([\p{L}0-9-]{2,30})\s+([\p{L}\d ./-]{1,60})$/u);
    if(model){out.make=model[1];out.model=model[2]}
    const engine=slot(431,426);
    if(/^\d{3,5}$/.test(engine))out.engine=engine;
    for(const [key,x] of [['body',56],['chassis',191]]){
      const value=slot(x,461);
      if(/^(?:отсутствует|[A-Z0-9-]{5,24})$/iu.test(value))out[key]=value;
    }
    const date=slot(313,461);
    if(realDate(date))out.manufacture=date;
    const money=slot(408,461).match(/^(\d{1,12}(?:[.,]\d{1,2})?)\s*(USD|EUR|RUB)$/i);
    if(money&&Number(money[1].replace(',','.'))>0){
      out.price=money[1].replace(',','.');
      out.currency={USD:'Доллар США',EUR:'Евро',RUB:'Российский рубль'}[money[2].toUpperCase()];
    }
  }
  return {kind:'ptd',out};
}
export async function inspectForm(page,text){
  if(!/декларанте|номер кузова/iu.test(text))return;
  const view=page.getViewport({scale:1});
  if(Math.abs(view.width/view.height-595/842)>.012)return;
  const widgets=[];
  for(const item of await page.getAnnotations({intent:'display'})){
    if(item.subtype!=='Widget'||item.fieldType!=='Tx'||item.hidden||item.password||
      typeof item.fieldValue!=='string'||!item.fieldValue.trim()||!item.rect)continue;
    const [x,y,a,b]=view.convertToViewportRectangle(item.rect);
    widgets.push({x:595*Math.min(x,a)/view.width,y:842*Math.min(y,b)/view.height,
      value:item.fieldValue.trim().replace(/\s+/g,' ')});
  }
  return filledPage(text,widgets);
}

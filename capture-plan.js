const stages=[
  {kind:'passport',label:'Сфотографировать паспорт',keys:['surname','name','documentNumber']},
  {kind:'vehicle',label:'Сфотографировать документ на авто',keys:['vin','make','model']},
  {kind:'invoice',label:'Сфотографировать страницу с ценой',keys:['price','currency']}
];

export function nextCapture(draft,docs,skipped){
  return stages.find(stage=>!skipped.has(stage.kind)&&!stage.keys.every(key=>String(draft[key]??'').trim())&&
    !docs.some(doc=>doc.state==='ready'&&doc.kind===stage.kind&&doc.parsed?.candidates.some(c=>stage.keys.includes(c.key))))||null;
}

export function documentVin(doc){
  return doc.parsed?.candidates.find(c=>c.key==='vin')?.value?.trim().toUpperCase()||'';
}

export function vehicleChoices(draft,docs){
  return [...new Set([draft.vin?.trim().toUpperCase(),...docs.map(documentVin)].filter(Boolean))];
}

export function belongsToVehicle(doc,vin,options,docs){
  if(options.length<2||doc.kind==='passport')return true;
  if(!options.includes(vin))return false;
  const own=documentVin(doc);
  if(own)return own===vin;
  if(doc.assignedVin)return doc.assignedVin===vin;
  const linked=new Set(docs.filter(d=>d.group&&d.group===doc.group).map(documentVin).filter(Boolean));
  if(linked.size===1)return linked.has(vin);
  return doc.assignedVin===vin;
}

export async function fingerprint(file){
  const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}

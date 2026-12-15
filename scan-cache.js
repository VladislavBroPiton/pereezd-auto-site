// Only public application files enter these caches.
importScripts('/pereezd-auto-site/share-inbox.js','/pereezd-auto-site/offline-assets.js');
const name='ptd-recognition-assets-v1';
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(offlineVersion);
  await cache.addAll(['/pereezd-auto-site/index.html','/pereezd-auto-site/manifest.webmanifest','/pereezd-auto-site/share-inbox.js','/pereezd-auto-site/share-picker.html','/pereezd-auto-site/share-picker.js'].map(path=>new Request(path,{cache:'reload'})));
  await self.skipWaiting();
})()));
let preparing;
self.addEventListener('message',event=>{
  if(event.data!=='prepare-draft-assets')return;
  const port=event.ports[0];
  if(!preparing)preparing=(async()=>{
    const cache=await caches.open(offlineVersion);
    for(let i=0;i<offlineAssets.length;i+=4){
      await Promise.all(offlineAssets.slice(i,i+4).map(async path=>{
        if(!await cache.match(path))await cache.add(new Request(path,{cache:"reload"}));
      }));
    }
    const stored=new Set((await cache.keys()).map(request=>new URL(request.url).pathname));
    if(!offlineAssets.every(path=>stored.has(path)))throw Error('cache incomplete');
  })().finally(()=>{preparing=null});
  event.waitUntil(preparing.then(()=>port?.postMessage({ready:true}),()=>port?.postMessage({ready:false})));
});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('ptd-shell-')&&key!==offlineVersion)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(url.searchParams.has('check')&&url.pathname.endsWith('/pereezd-auto-site/index.html'))return;
  if(event.request.method==='GET'&&url.origin===self.location.origin&&(url.pathname==='/pereezd-auto-site/'||offlineAssets.includes(url.pathname))){
    const path=url.pathname==='/pereezd-auto-site/'?'/pereezd-auto-site/index.html':url.pathname;
    event.respondWith((async()=>{
      const cache=await caches.open(offlineVersion),cached=await cache.match(path);
      if(event.request.mode==='navigate'){
        try{
          const fresh=await fetch(event.request,{cache:'no-store'});
          if(fresh.ok||!cached)return fresh;
        }catch(error){if(!cached)throw error}
      }
      if(cached)return cached;
      const response=await fetch(event.request,{cache:'reload'});
      if(response.ok)await cache.put(path,response.clone()).catch(()=>{});
      return response;
    })());return;
  }
  if(url.origin===self.location.origin&&url.pathname==='/pereezd-auto-site/receive-files'&&event.request.method==='POST'){
    event.respondWith((async()=>{
      const redirect=suffix=>Response.redirect(new URL('/pereezd-auto-site/share-picker.html'+suffix,self.location.origin),303);
      let files;
      try{
        const form=await event.request.formData();files=form.getAll('documents');
        shareInbox.validate(files);
      }catch{return redirect('?error=format')}
      try{return redirect('#'+await shareInbox.storeFiles(files))}
      catch{return redirect('?error=storage')}
    })());return;
  }
  if(event.request.method!=='GET'||url.origin!==self.location.origin||url.search||
     !/^\/pereezd-auto-site\/scan\/(?:ocr|pdf)\//.test(url.pathname))return;
  event.respondWith((async()=>{
    let cache;
    try{
      cache=await caches.open(name);
      const cached=await cache.match(event.request);if(cached)return cached;
    }catch{/* Private browsing may disable storage. */}
    const response=await fetch(event.request);
    if(cache&&response.ok&&response.status===200){
      try{await cache.put(event.request,response.clone())}catch{/* The response still works when storage is full. */}
    }
    return response;
  })());
});

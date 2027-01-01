const V='pb-v148';
const C='pb-v148';
const CORE=['./','./index.html','./manifest.webmanifest','./icon.png','./icon-192.png','./font.woff2'];
const DATA=['./free.json?v='+V,'./content-manifest.json?v='+V];

self.addEventListener('install',e=>{
  e.waitUntil(caches.open(C).then(c=>c.addAll(CORE.map(u=>new Request(u,{cache:'reload'}))).catch(()=>{})).then(()=>self.skipWaiting()));
});

self.addEventListener('message',e=>{ if(e.data&&e.data.type==='SKIP_WAITING'){ self.skipWaiting() } });

self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(x=>x!==C).map(x=>caches.delete(x)));
    await self.clients.claim();
    /* prime what the app needs to run offline: the data files, once */
    const c=await caches.open(C);
    for(const u of DATA){
      try{
        const hit=await c.match(u);
        if(hit)continue;
        const r=await fetch(u,{cache:'reload'});
        if(r&&r.ok)await c.put(u,r.clone());
      }catch(err){}
    }
  })());
});

self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==location.origin)return;
  if(req.mode==='navigate'){
    /* no-store: a navigation must never be answered from the 10-minute HTTP cache,
       or a fresh service worker runs against the previous build's HTML */
    e.respondWith(fetch(req,{cache:'no-store'}).then(res=>{
      const cl=res.clone();
      caches.open(C).then(c=>c.put('./index.html',cl));
      return res;
    }).catch(()=>caches.match('./index.html').then(r=>r||caches.match(req))));
    return;
  }
  e.respondWith(caches.match(req).then(r=>r||fetch(req).then(res=>{
    if(res&&res.ok){const cl=res.clone();caches.open(C).then(c=>c.put(req,cl))}
    return res;
  }).catch(()=>caches.match(req))));
});

const V='pb-v181';
const C='pb-v181';
/* './' and './index.html' are one file. Only './' is listed: install stores the same response
   under both keys, which is one download instead of two on every cold load. */
const CORE=['./','./manifest.webmanifest','./icon.png','./icon-192.png','./font.woff2','./offline.html'];
/* free.json is deliberately NOT here. The page already downloads it and hands the bytes over
   (message CACHE_DATA); fetching it here as well made every cold load fetch it twice. */
const DATA=['./content-manifest.json?v='+V];

self.addEventListener('install',e=>{
  e.waitUntil((async()=>{
    try{
      const c=await caches.open(C);
      for(const u of CORE){
        try{
          /* 'default' first: on a first visit the page has just fetched these same files, so
             the HTTP cache answers and nothing is downloaded twice. The shell is the one file
             whose version matters, so a copy that is not this build is refetched from the
             network instead of being trusted. */
          let r=await fetch(u,{cache:'default'});
          if(u==='./'&&r&&r.ok){
            let t='';
            try{t=await r.clone().text()}catch(err){}
            if(t.indexOf(V)<0)r=await fetch(u,{cache:'reload'});
          }
          if(!r||!r.ok)continue;
          await c.put(u,r.clone());
          if(u==='./')await c.put('./index.html',r.clone());
        }catch(err){}
      }
    }catch(err){}
  })().then(()=>self.skipWaiting()));
});

self.addEventListener('message',e=>{
  const d=e.data||{};
  if(d.type==='SKIP_WAITING'){ self.skipWaiting(); return }
  /* the app sends the free payload it has already downloaded, so this cache is filled
     without a second request for the same 1.4 MB */
  if(d.type==='CACHE_DATA'&&d.url&&typeof d.body==='string'){
    e.waitUntil((async()=>{
      try{
        const c=await caches.open(C);
        const hit=await c.match(d.url);
        if(hit&&+hit.headers.get('x-pit-bytes')===d.body.length)return;
        await c.put(d.url,new Response(d.body,{headers:{'content-type':'application/json; charset=utf-8','x-pit-bytes':String(d.body.length)}}));
      }catch(err){}
    })());
  }
});

self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(x=>x!==C).map(x=>caches.delete(x)));
    await self.clients.claim();
    /* prime what the app needs to run offline that the page cannot hand over */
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
    }).catch(()=>caches.match('./index.html')
      .then(r=>r||caches.match(req))
      /* a navigation this worker cannot answer still lands on a branded page, not the dino */
      .then(r=>r||caches.match('./offline.html'))));
    return;
  }
  e.respondWith(caches.match(req).then(r=>r||fetch(req).then(res=>{
    if(res&&res.ok){const cl=res.clone();caches.open(C).then(c=>c.put(req,cl))}
    return res;
  }).catch(()=>caches.match(req))));
});

/* Kader Studio menu builder - app shell cache */
var CACHE='kader-menu-app-v1';
var SHELL=['./','./index.html','./manifest.webmanifest','./assets/fraunces-600.woff2','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./icon-180.png'];

self.addEventListener('install',function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(SHELL); }).then(function(){ return self.skipWaiting(); }));
});

self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.map(function(k){ if(k!==CACHE) return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});

self.addEventListener('fetch',function(e){
  var req=e.request;
  if(req.method!=='GET') return;
  var url=new URL(req.url);
  if(url.origin!==location.origin) return;
  // Never cache or intercept the generated menu pages: they belong to the restaurant's customers.
  if(url.pathname.indexOf('/m/')>=0) return;
  if(req.mode==='navigate'){
    e.respondWith(
      fetch(req).then(function(res){
        var copy=res.clone();
        caches.open(CACHE).then(function(c){ c.put('./index.html',copy); });
        return res;
      }).catch(function(){ return caches.match('./index.html').then(function(r){ return r||caches.match('./'); }); })
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(function(hit){
      if(hit) return hit;
      return fetch(req).then(function(res){
        if(res && res.status===200 && res.type==='basic'){
          var copy=res.clone();
          caches.open(CACHE).then(function(c){ c.put(req,copy); });
        }
        return res;
      });
    })
  );
});

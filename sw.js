const CACHE='hoja-colmena-shell-v2';
const CORE=['/','/index.html','/styles.css','/app.bundle.js','/manifest.webmanifest','/bee.svg'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
// Responde al instante desde la caché y actualiza en segundo plano: la versión nueva se ve en la siguiente apertura.
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
  event.respondWith(caches.open(CACHE).then(async cache=>{
    const hit=await cache.match(event.request);
    const network=fetch(event.request).then(res=>{if(res.ok)cache.put(event.request,res.clone());return res;}).catch(()=>hit||cache.match('/index.html'));
    return hit||network;
  }));
});

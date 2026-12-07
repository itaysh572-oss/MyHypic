const CACHE = 'portrait-editor-v1'
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', './index.html']))) })
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return
  const url = new URL(e.request.url)
  const cdn = ['cdn.jsdelivr.net', 'storage.googleapis.com'].includes(url.hostname)
  if (url.origin !== location.origin && !cdn) return
  e.respondWith(
    caches.open(CACHE).then(async c => {
      const hit = await c.match(e.request)
      if (cdn && hit) return hit
      try {
        const res = await fetch(e.request)
        if (res.ok) c.put(e.request, res.clone())
        return res
      } catch (err) { if (hit) return hit; throw err }
    }))
})

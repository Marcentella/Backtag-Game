// Offline-friendly shell: network first, cached copy when offline. Never caches the API.
const CACHE = 'shell-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  const key = e.request.mode === 'navigate' ? '/' : e.request
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then(c => c.put(key, copy))
        }
        return res
      })
      .catch(() => caches.match(key)),
  )
})

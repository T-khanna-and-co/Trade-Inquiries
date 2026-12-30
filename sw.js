const CACHE = "inquiries-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

// Network first, so updates show up at once; cache is the offline fallback.
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  const ours = url.origin === location.origin ||
    ["www.gstatic.com", "cdnjs.cloudflare.com"].includes(url.hostname);
  if (e.request.method !== "GET" || url.pathname.startsWith("/api/") || !ours) return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});

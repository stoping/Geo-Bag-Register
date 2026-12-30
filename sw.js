
/* Geo Bag Register - offline support.
   Online: always loads the newest files (so updates arrive at once).
   Weak or no signal: after 3 seconds it opens the saved copy instead of waiting.
   Change the version number below only if you ever need to force-clear the saved copy. */
const CACHE = "geobag-v10";
const FILES = ["./", "./index.html", "./boy-manifest.json", "./owner-manifest.json", "./owner-entry.html", "./boy-icon.svg", "./owner-icon.svg"];

self.addEventListener("install", e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(FILES.map(f => c.add(f).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET" || new URL(r.url).origin !== self.location.origin) return;
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 3000));
  e.respondWith(
    Promise.race([fetch(r), timeout])
      .then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); }
        return res;
      })
      .catch(() =>
        caches.match(r, { ignoreSearch: true }).then(m =>
          m || (r.mode === "navigate" ? caches.match("./index.html") : Response.error())
        )
      )
  );
});

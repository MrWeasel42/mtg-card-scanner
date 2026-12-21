/* Offline copy of the app for the phone (and the web): every request to this site goes to the network first so a new
   deploy shows up on the next open, and falls back to the last copy when offline or the network is slow (4 s). */
const CACHE = "schmidt-tcg";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== self.location.origin || u.pathname === "/sw.js" || u.pathname.startsWith("/api/")) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), nav = r.mode === "navigate";
    const cached = () => c.match(r, { ignoreSearch: true }).then(m => m || (nav ? c.match("/") : undefined));
    const net = fetch(r, { cache: "no-cache" }).then(res => { if (res.ok) c.put(nav ? "/" : r, res.clone()); return res; });
    const slow = new Promise(ok => setTimeout(ok, 4000)).then(cached);
    try { return (await Promise.race([net, slow.then(m => m || net)])) || await net; }
    catch { return (await cached()) || Response.error(); }
  })());
});

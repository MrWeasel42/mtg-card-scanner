/* Offline copy of the app for the phone (and the web): every request to this site goes to the network first so a new
   deploy shows up on the next open, and falls back to the last copy when offline or the network is slow (4 s).
   The page and its scripts have to be from the same deploy: an old page with new scripts is missing whatever file the
   new ones need (Home and Account went dead that way). So a page opened from the saved copy gets the saved scripts too,
   and a page that came from the network waits longer for its scripts before settling for saved ones. */
const CACHE = "schmidt-tcg";
const saved = new Set();                       // open pages that were started from the saved copy
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== self.location.origin || u.pathname === "/sw.js" || u.pathname.startsWith("/api/") || u.pathname.startsWith("/data/webdb-")) return;      // webdb: webcat.js keeps the card database itself
  e.respondWith((async () => {
    const c = await caches.open(CACHE), nav = r.mode === "navigate", part = /\.(js|css)$/.test(u.pathname);
    const cached = () => c.match(r, { ignoreSearch: true }).then(m => m || (nav ? c.match("/") : undefined));
    if (part && saved.has(e.clientId)) { const m = await cached(); if (m) return m; }
    let late = false;                          // the saved page was used: keep it, it matches the saved scripts
    const net = fetch(r, { cache: "no-cache" }).then(res => { if (res.ok && !(nav && late)) c.put(nav ? "/" : r, res.clone()); return res; });
    const old = async () => { const m = await cached(); if (m && nav) { late = true; if (e.resultingClientId) saved.add(e.resultingClientId); } return m; };
    let done = false; net.then(() => { done = true; }, () => { done = true; });
    const slow = new Promise(ok => setTimeout(ok, part ? 15000 : 4000)).then(() => done ? undefined : old());
    try { return (await Promise.race([net, slow.then(m => m || net)])) || await net; }
    catch { return (await old()) || Response.error(); }
  })());
});

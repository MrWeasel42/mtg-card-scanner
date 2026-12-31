/* Start-up: open the device library, sign in, draw. */
"use strict";
(async () => {
  try { await Store.open(); } catch (e) { console.warn("store", e); }
  Sync.init(); Cards.alts(); setTimeout(() => { Cards.names(); if (PCCAT) Cards.loadNewer(); }, 1500);
  const { data } = await Sync.sb.auth.getSession();
  Sync.user = data?.session?.user || null;
  if (Sync.user) scanBack();
  if (Store.meta.lastSync) Sync.last = new Date(Store.meta.lastSync);
  // Phone app, once: the copy bundled in the APK uploads anything unsynced and hands its sign-in and settings to the
  // live site (the native side then opens schmidt-tcg.vercel.app).
  if (/[?&]moveToLive=1/.test(location.search) && window.NativeBridge?.moveOut) {
    document.body.innerHTML = `<div class="empty" style="margin-top:40vh;text-align:center"><span class="spinner"></span><br><br>Updating the app…</div>`;
    if (Sync.user) await Promise.race([Sync.run(), new Promise(ok => setTimeout(ok, 15000))]).catch(() => {});
    const o = {}; for (let k = 0; k < localStorage.length; k++) { const key = localStorage.key(k); o[key] = localStorage.getItem(key); }
    return NativeBridge.moveOut(JSON.stringify(o));
  }
  const [v, a] = location.hash.slice(1).split("/");
  route = { v: Sync.user ? (v && V[v] ? v : "home") : ["shared", "friend"].includes(v) ? v : "login", arg: a ? decodeURIComponent(a) : null };
  // back from the email link that finishes a sign-up: on to the shared deck they came for
  const wait = Sync.user && !["shared", "deck"].includes(route.v) ? shareWaiting() : null; if (wait) { route = { v: "shared", arg: wait }; location.hash = "shared/" + wait; }
  const inv = Sync.user && !["shared", "friend"].includes(route.v) ? friendWaiting() : null; if (inv) { route = { v: "friend", arg: inv }; location.hash = "friend/" + inv; }
  draw(); WebCat.start();
  // Prices and today's value only once this device has caught up: an old copy of the library would count, and send back, cards deleted elsewhere
  if (Sync.user) Sync.settled().finally(() => setTimeout(() => { refreshPrices(); snapValue(); }, 2000));
  else setTimeout(() => Sync.user && Sync.settled().finally(() => refreshPrices()), 5000);
  if (LF.open && route.v === "life") lifeDraw();
  if ("serviceWorker" in navigator && location.protocol === "https:" && !location.hostname.startsWith("appassets")) navigator.serviceWorker.register("/sw.js").catch(() => {});
  setTimeout(() => checkAppUpdate(), 4000);
  // scripts and styles from older versions of the site pile up in the offline copy: keep the ones this page came with
  if (window.caches && location.protocol === "https:") setTimeout(async () => {
    try {
      const mine = new Set(["/js/webcat_worker.js", ...[...document.querySelectorAll("script[src], link[rel=stylesheet]")].map(e => new URL(e.src || e.href).pathname)]), c = await caches.open("schmidt-tcg");
      for (const r of await c.keys()) { const p = new URL(r.url).pathname; if (/^\/(js|css)\/[^/]+$/.test(p) && !mine.has(p)) await c.delete(r); }
    } catch (e) { console.warn("old files", e); }
  }, 20000);
})();

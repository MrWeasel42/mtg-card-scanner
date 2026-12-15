/* Start-up: open the device library, sign in, draw. */
"use strict";
(async () => {
  try { await Store.open(); } catch (e) { console.warn("store", e); }
  Sync.init();
  const { data } = await Sync.sb.auth.getSession();
  Sync.user = data?.session?.user || null;
  if (Store.meta.lastSync) Sync.last = new Date(Store.meta.lastSync);
  const [v, a] = location.hash.slice(1).split("/");
  route = { v: Sync.user ? (v && V[v] ? v : "home") : "login", arg: a ? decodeURIComponent(a) : null };
  draw();
  if (Sync.user) Sync.run().finally?.(() => setTimeout(() => { refreshPrices(); snapValue(); }, 2000));
  else setTimeout(() => Sync.user && refreshPrices(), 5000);
  if (LF.open && route.v === "life") lifeDraw();
})();

/* The website's own card database: every paper printing, about 9 MB, made from the weekly catalog when the site is deployed
   (webdb.mjs) and kept in the browser. Once it's open, PCCAT is set and searches run here instead of at Scryfall, the same
   way as in the Windows app. Until then, or when anything here fails, the site asks Scryfall as before. */
"use strict";
const WebCat = {
  BOX: "schmidt-carddb", INDEX: "CREATE INDEX p_uid ON prints(uid); CREATE INDEX p_t ON prints(t); CREATE INDEX p_set ON prints(set_code, collector_number); CREATE INDEX t_name ON txt(name); ANALYZE",      // ANALYZE: SQLite then knows which index is worth using, which makes most searches 2 to 3 times faster
  busy: null, _at: 0,
  start() {
    if (PHONE || WINAPP || PCCAT || this.busy || !Sync.user || Date.now() - this._at < 6e5 || !window.caches || !window.DecompressionStream || !window.WebAssembly) return;
    this._at = Date.now();                                               // failed: a search ten minutes on tries again
    this.busy = new Promise(ok => setTimeout(ok, 800)).then(() => this.load()).catch(e => console.warn("card database", e)).finally(() => { this.busy = null; });
  },
  async load() {
    const box = await caches.open(this.BOX), kept = (await box.keys()).map(r => r.url), name = u => new URL(u, location.origin).pathname.split("/").pop();
    const now = await fetch("data/webdb.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null);
    const have = kept.find(u => name(u) === now?.file) || (now ? null : kept.at(-1)), old = have || kept.at(-1);
    if (old) await this.open(await box.match(old)).catch(async e => { console.warn("card database", e); await box.delete(old); });      // last week's is fine for now
    if (now && !have && (!navigator.connection?.saveData || !old)) {
      const r = await fetch("data/" + now.file); if (!r.ok) return;
      const bytes = await r.arrayBuffer(); if (bytes.byteLength !== now.size) return;      // cut off
      if (!PCCAT) await this.open(new Response(bytes)); else await this.unpack(new Response(bytes));      // unpacks fine: then it may replace the old one, which stays in use until the page is opened again
      await box.put("data/" + now.file, new Response(bytes));
      for (const u of kept) await box.delete(u);
    }
  },
  /** Unzip the file, with its indexes made unless it's only being checked. In a worker, so the page doesn't freeze; on the page itself where that fails. */
  async unpack(res, index = "") {
    const gz = await res.arrayBuffer();
    const done = await new Promise(ok => {
      let w; const end = m => { clearTimeout(t); w?.terminate(); ok(m); }, t = setTimeout(end, 6e4);
      try { w = new Worker("js/webcat_worker.js"); w.onmessage = e => end(e.data); w.onerror = () => end(); w.postMessage({ gz, index, names: Cards.NAMES }); } catch { end(); }
    });
    if (done?.error === "not a database") throw new Error(done.error);
    if (done && !done.error) return { bytes: done.bytes, names: done.names };
    const b = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    if (String.fromCharCode(...b.slice(0, 6)) !== "SQLite") throw new Error("not a database"); return { bytes: b };
  },
  async open(res) {
    const { bytes, names } = await this.unpack(res, this.INDEX);
    if (!window.initSqlJs) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "vendor/sqlite/sql-wasm-browser.js"; s.onload = ok; s.onerror = () => no(new Error("sql.js didn't load")); document.head.append(s); });
    this.use(new (await initSqlJs({ locateFile: f => "vendor/sqlite/" + f })).Database(bytes), names);
  },
  /** From here on Cards searches db. names: every card's name, from the worker, which made the indexes too. */
  use(db, names) {
    if (!names) db.run(this.INDEX); else Cards._names = [...new Set(names.map(oneName))];
    PCCAT = { noRulings: true, sql: (q, args) => {
      // ids are kept as 16 bytes, so look them up that way; anything else about the view reads like the real table
      q = q.replace(/(?<!\w)id = \?/g, "uid = unhex(?, '-')").replace(/(?<!\w)id IN \(([?,\s]+)\)/g, (_, m) => `uid IN (${m.replace(/\?/g, "unhex(?, '-')")})`);
      const st = db.prepare(q), out = []; try { st.bind(JSON.parse(args)); while (st.step()) { const r = st.getAsObject(); delete r.uid; delete r.rowid; out.push(r); } } finally { st.free(); }
      return JSON.stringify(out);
    } };
    Cards._pcAt = 0; Cards.loadNewer();
  },
  _ask: new Set(), _t: null,
  /** A card just added with the database's price, up to a week old: give its lines today's, a few seconds later and all in one lookup. */
  today(c) {
    if (!PCCAT?.noRulings || !c?.id || Date.now() - (c.at || 0) < 864e5) return;
    this._ask.add(c.id); clearTimeout(this._t);
    this._t = setTimeout(async () => {
      const ids = [...this._ask]; this._ask.clear(); if (ids.length > 300) return Store.setMeta("priceDay", "");      // a big import: with the next price refresh
      try { const m = await Cards.now(ids); ibKeep(m);
        for (const i of Store.rows("items")) { const x = m.get(i.card_id), p = x && linePrice(i, x); if (p != null && p !== i.price) Store.save("items", { ...i, price: p }); }
      } catch { Store.setMeta("priceDay", ""); }                          // the next daily refresh does it
    }, 4000);
  },
};

/* Schmidt TCG app: the core shared by the phone app and the web app.
   - CONFIG: the Supabase project (the publishable key is meant to be public; every row is locked to its owner).
   - Store: the user's library kept on the device (IndexedDB) so the phone works with no signal at the LGS.
   - Sync: two-way sync with Supabase. Local changes are marked dirty and pushed; remote changes since the last sync
     are pulled. Last write wins (by updated_at). Deletes are soft (deleted = true) so other devices see them; the cloud
     purges them after KEEP_DAYS, and a device away longer than that re-syncs from scratch. */
"use strict";

const CONFIG = {
  url: "https://unfevuftxztcaaiwlimq.supabase.co",
  key: "sb_publishable_WT9YAReH6kzkFFRUsQz4Gw_LZmgqo2e",
  tables: ["folders", "items", "decks", "deck_cards", "logs"],
};
const RESTORES = ["items", "decks", "deck_cards"];   // a deleted row here only comes back with a new restored_at (see the keep_deleted trigger)
const KEEP_DAYS = 30;                        // the cloud purges deleted rows this many days after the delete
const STALE_MS = (KEEP_DAYS - 1) * 864e5;    // away longer than this (1 day spare for clock drift): full re-sync
const PHONE = !!window.NativeBridge;          // the Android app injects NativeBridge; the web app has none
/** A phone or tablet using the web app in its browser: scanning uses the browser's camera (scan_cam.js). iPads say they are Macs, but Macs have no touch screen.
    Computers get no scan buttons. */
const WEBCAM = !PHONE && !window.WINAPP && (/iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
const SCANS = PHONE || WEBCAM;                 // this device can scan cards
const PCCAT = window.PcCatalog || null;          // the card database on this PC, handed to these pages by the Windows app (0.12 on)
const WINAPP = !!window.WINAPP;               // these pages inside the Windows app (src/CardScanner.App/Views/WebPages.cs)
if (WINAPP) document.documentElement.classList.add("winapp");
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = v => v == null || isNaN(v) ? "—" : "$" + Number(v).toFixed(2);
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const nowIso = () => new Date().toISOString();
/** Little popup message: stays at least 5 seconds, then fades out. */
function toast(t, ms = 5000) { const el = $("#toast"); el.textContent = t; el.hidden = false; el.classList.remove("out"); clearTimeout(toast.t); clearTimeout(toast.f);
  toast.t = setTimeout(() => { el.classList.add("out"); toast.f = setTimeout(() => { el.hidden = true; el.classList.remove("out"); }, 600); }, Math.max(5000, ms)); }
/** A message with a button on it. It stays 10 seconds. */
function toastAct(t, label, fn) { toast(t, 10000); const el = $("#toast"), b = document.createElement("button"); b.className = "tact"; b.textContent = label; b.onclick = () => { el.hidden = true; fn(); }; el.append(b); }

// ------------------------------------------------------------------------------------------------ local store
const Store = {
  db: null, data: { folders: new Map(), items: new Map(), decks: new Map(), deck_cards: new Map(), logs: new Map() }, meta: {},
  async open() {
    this.db = await new Promise((ok, bad) => {
      const r = indexedDB.open("schmidt-tcg", 2);
      r.onupgradeneeded = () => { for (const t of [...CONFIG.tables, "meta", "cache"]) if (!r.result.objectStoreNames.contains(t)) r.result.createObjectStore(t); };
      r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
    });
    for (const t of CONFIG.tables) {
      const rows = await this._all(t);
      for (const row of rows) this.data[t].set(row.id, row); this.ver++;
    }
    for (const [k, v] of await this._entries("meta")) this.meta[k] = v;
  },
  _tx(t, mode) { return this.db.transaction(t, mode).objectStore(t); },
  _all(t) { return new Promise(ok => { const r = this._tx(t, "readonly").getAll(); r.onsuccess = () => ok(r.result || []); r.onerror = () => ok([]); }); },
  _entries(t) {
    return new Promise(ok => {
      const out = [], r = this._tx(t, "readonly").openCursor();
      r.onsuccess = () => { const c = r.result; if (c) { out.push([c.key, c.value]); c.continue(); } else ok(out); };
      r.onerror = () => ok(out);
    });
  },
  _put(t, key, val) { try { this._tx(t, "readwrite").put(val, key); } catch (e) { console.warn(e); } },
  _del(t, key) { try { this._tx(t, "readwrite").delete(key); } catch (e) { console.warn(e); } },
  setMeta(k, v) { this.meta[k] = v; this._put("meta", k, v); },
  async cacheGet(k) { return new Promise(ok => { const r = this._tx("cache", "readonly").get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ok(undefined); }); },
  cacheSet(k, v) { this._put("cache", k, v); },
  /** Many cache entries in one transaction: keys -> Map of the ones found. */
  cacheGetMany(keys) {
    return new Promise(ok => {
      const out = new Map(); if (!keys.length) return ok(out);
      try { const s = this._tx("cache", "readonly"); s.transaction.oncomplete = () => ok(out); s.transaction.onerror = s.transaction.onabort = () => ok(out);
        for (const k of keys) { const r = s.get(k); r.onsuccess = () => { if (r.result !== undefined) out.set(k, r.result); }; } } catch (e) { console.warn(e); ok(out); }
    });
  },
  cacheSetMany(entries) { try { const s = this._tx("cache", "readwrite"); for (const [k, v] of entries) s.put(v, k); } catch (e) { console.warn(e); } },

  rows(t) { return [...this.data[t].values()].filter(r => !r.deleted); },
  ver: 0,                                                              // bumps on every change; caches below key off it
  /** Collection lines grouped by card name (no wishlist filtering), rebuilt only after something changes. Big collections
      (10k+ lines) made per-card lookups like "where is this card" freeze the deck screen. */
  byName(name) {
    if (this._bnVer !== this.ver) { const m = new Map(); for (const r of this.data.items.values()) if (!r.deleted) (m.get(r.name) || m.set(r.name, []).get(r.name)).push(r); this._bn = m; this._bnVer = this.ver; }
    return this._bn.get(name) || [];
  },
  get(t, id) { const r = this.data[t].get(id); return r && !r.deleted ? r : null; },
  /** Create or change a row: it's saved on the device now and synced when there's signal. */
  save(t, row) {
    const old = this.data[t].get(row.id) || {};
    const r = { ...old, ...row, id: row.id || old.id || uuid(), updated_at: nowIso(), _dirty: true };
    if (!r.user_id && Sync.user) r.user_id = Sync.user.id;
    if (old.deleted && !r.deleted && RESTORES.includes(t)) r.restored_at = r.updated_at;     // Undo: without this the cloud keeps it deleted
    this.data[t].set(r.id, r); this._put(t, r.id, r); this._bump(t, old, r);
    Sync.soon();
    return r;
  },
  /** Forget a row on this device only (the cloud keeps it). */
  drop(t, id) { if (this.data[t].delete(id)) { this._del(t, id); this.ver++; } },
  /** Deletes the cloud has already purged (older than KEEP_DAYS) don't need to stay on the device either. */
  prune() {
    const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
    for (const t of CONFIG.tables) for (const [id, r] of [...this.data[t]]) if (r.deleted && !r._dirty && r.updated_at < cutoff) this.drop(t, id);
  },
  remove(t, id) { const r = this.data[t].get(id); if (r) this.save(t, { ...r, deleted: true }); },
  /** A row that came from the server: replaces ours unless ours has newer unsynced changes. */
  merge(t, row) {
    const mine = this.data[t].get(row.id);
    if (mine && mine._dirty && mine.updated_at > row.updated_at) return;
    this._bump(t, mine, row); this.data[t].set(row.id, row); return true;
  },
  /** A page of rows from the server, saved in one go (one transaction per row made the first sync crawl). */
  mergeAll(t, rows) {
    const keep = rows.filter(r => this.merge(t, r)); if (!keep.length) return;
    try { const s = this._tx(t, "readwrite"); for (const r of keep) s.put(r, r.id); } catch (e) { console.warn(e); }
  },
  /** One row changed: bump the version, and patch the by-name index in place (a big import saves 10k rows). */
  _bump(t, old, r) {
    const fresh = this._bnVer === this.ver; this.ver++;
    if (t !== "items" || !fresh || !this._bn) return;
    if (old?.name != null) { const xs = this._bn.get(old.name); if (xs) { const k = xs.findIndex(x => x.id === r.id); if (k >= 0) xs.splice(k, 1); } }
    if (!r.deleted) (this._bn.get(r.name) || this._bn.set(r.name, []).get(r.name)).push(r);
    this._bnVer = this.ver;
  },
  async clearAll() {
    this.ver++; for (const t of CONFIG.tables) { this.data[t].clear(); await new Promise(ok => { const r = this._tx(t, "readwrite").clear(); r.onsuccess = ok; r.onerror = ok; }); }
    this.meta = {}; await new Promise(ok => { const r = this._tx("meta", "readwrite").clear(); r.onsuccess = ok; r.onerror = ok; });
  },
};

// ------------------------------------------------------------------------------------------------ sync
const Sync = {
  sb: null, user: null, busy: false, progress: null, timer: null, last: null, error: "", listeners: [],
  init() {
    this.sb = supabase.createClient(CONFIG.url, CONFIG.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "schmidt-auth" } });
    this.sb.auth.onAuthStateChange((_e, s) => { const was = this.user?.id; this.user = s?.user || null; if (this.user && this.user.id !== was) this.run(); this.emit(); });
  },
  on(f) { this.listeners.push(f); },
  emit() { this.listeners.forEach(f => { try { f(); } catch (e) { console.warn(e); } }); },
  /** The library on this device isn't all here yet (first download, or a big catch-up), so its totals would be wrong. */
  partial() { return !!this.user && (!!this.progress || !Store.meta.since_items); },
  partialText() {
    const p = this.progress;
    if (!this.busy) return navigator.onLine === false ? "Library not downloaded yet (no connection)" : "Library not fully downloaded yet";
    return "Loading your library…" + (p?.total ? ` ${Math.min(99, Math.floor(p.got / p.total * 100))}%` : "");
  },
  /** Syncs, and waits for a sync that was already going. */
  async settled() { await this.run(); while (this.busy) await new Promise(ok => setTimeout(ok, 250)); },
  soon() { clearTimeout(this.timer); this.timer = setTimeout(() => this.run(), 1500); },
  async run() {
    if (!this.user || (navigator.onLine === false)) return;
    if (this.busy) { this.again = true; return; }                     // changed mid-sync: go again when this one ends
    this.busy = true; this.again = false; this.error = ""; this.emit();
    try {
      // The cloud permanently removes rows deleted more than KEEP_DAYS ago. A device that hasn't synced in that long
      // may never hear about some deletes, so it starts over from the cloud instead of pushing those rows back.
      const last = Store.meta.lastSync, stale = !!last && Date.now() - Date.parse(last) > STALE_MS;
      if (stale) await this.resync();
      else { await this.push(); await this.pull(Store.meta.pullV !== 2); Store.prune(); }
      this.last = new Date(); Store.setMeta("lastSync", this.last.toISOString());
    } catch (e) { this.error = String(e.message || e); console.warn("sync", e); }
    this.busy = false; this.progress = null; this.emit();
    if (this.again || (!this.error && CONFIG.tables.some(t => [...Store.data[t].values()].some(r => r._dirty)))) { this.again = false; this.soon(); }
  },
  /** Push: everything changed on this device (parents first so foreign keys exist). */
  async push() {
    for (const t of CONFIG.tables) {
      const dirty = [...Store.data[t].values()].filter(r => r._dirty);
      // Rows saved before a new field existed don't have it. Sent together with rows that do, they'd go up as null
      // and wipe what another device set, so rows with different fields go in separate requests.
      const groups = new Map(); for (const r of dirty) { const k = Object.keys(r).sort().join(); (groups.get(k) || groups.set(k, []).get(k)).push(r); }
      for (const rows of groups.values()) for (let i = 0; i < rows.length; i += 500) {
        const batch = rows.slice(i, i + 500).map(r => { const { _dirty, ...x } = r; x.user_id = this.user.id; return x; });
        const { error } = await this.sb.from(t).upsert(batch);
        if (error) throw new Error(`${t}: ${error.message}`);
        for (const r of rows.slice(i, i + 500)) { const cur = Store.data[t].get(r.id); if (cur && cur.updated_at === r.updated_at) { cur._dirty = false; Store._put(t, cur.id, cur); } }
      }
    }
  },
  /** Pull: everything changed anywhere since this device last looked (full = everything). Pull format 2 fixed rows
      skipped at page edges, so a device on an older format re-downloads everything once. */
  async pull(full) {
    for (const t of CONFIG.tables) {
      // Look back 2 minutes past the last pull (a row can commit a moment after its timestamp), and sort by id too:
      // a 500-row upload shares one timestamp, and paging on timestamp alone can skip rows at a page edge.
      // Once a look back has come 2 minutes after the newest row arrived, nothing older can still turn up: from then on only ask
      // for what's newer. (Looking back every time downloaded the last import again every minute, about 1 GB in a day.)
      const last = full ? null : Store.meta["since_" + t], seen = Store.meta["seen_" + t], began = Date.now(), same = !!last && seen?.v === last;
      const since = !last ? "1970-01-01T00:00:00Z" : same && seen.ok ? last : new Date(Date.parse(last) - 120e3).toISOString();
      // Nothing here yet: old deletes don't matter, and there can be several times more of them than live rows.
      const fresh = !last && !Store.data[t].size;
      let newest = last || since, from = 0;
      for (;;) {
        let q = this.sb.from(t).select("*", from ? undefined : { count: "exact" }).gt("updated_at", since);
        if (fresh) q = q.eq("deleted", false);
        const { data, error, count } = await q.order("updated_at").order("id").range(from, from + 999);
        if (error) throw new Error(`${t}: ${error.message}`);
        if (t === "items" && !from && count > 1000) this.progress = { got: 0, total: count };
        Store.mergeAll(t, data); for (const r of data) if (r.updated_at > newest) newest = r.updated_at;
        if (t === "items" && this.progress) { this.progress.got += data.length; $$("[data-loading]").forEach(e => e.textContent = this.partialText()); }
        if (data.length < 1000) break;
        from += 1000;
      }
      if (!same || newest !== last) Store.setMeta("seen_" + t, { v: newest, at: Date.now() });
      else if (!seen.ok && began - seen.at >= 120e3) Store.setMeta("seen_" + t, { ...seen, ok: true });
      Store.setMeta("since_" + t, newest); if (t === "items") this.progress = null;
    }
    if (full) Store.setMeta("pullV", 2);
  },
  /** Full re-sync for a device that was away longer than the cloud keeps deletes. Keeps only this device's own unsent
      changes from the last KEEP_DAYS days, re-downloads everything else, then sends those changes. Older unsent
      changes are dropped: they could bring back rows the cloud has already purged. */
  async resync() {
    toast("Been a while! Re-downloading your library from the cloud…");
    const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
    for (const t of CONFIG.tables) Store.setMeta("since_" + t, null);           // until it's all back, the library is partial
    for (const t of CONFIG.tables) for (const [id, r] of [...Store.data[t]]) if (!r._dirty || !(r.updated_at >= cutoff)) Store.drop(t, id);
    await this.pull(true);
    // a kept change can point at a folder or deck that was deleted (and purged) while this device was away
    const gone = (t, id) => id && !Store.data[t].has(id);
    const fix = (t, r, k) => { r[k] = null; Store._put(t, r.id, r); };
    for (const r of Store.data.folders.values()) if (r._dirty && gone("folders", r.parent_id)) fix("folders", r, "parent_id");
    for (const r of Store.data.items.values()) if (r._dirty && gone("folders", r.folder_id)) fix("items", r, "folder_id");
    for (const r of Store.data.decks.values()) if (r._dirty && gone("folders", r.folder_id)) fix("decks", r, "folder_id");
    for (const [id, r] of [...Store.data.deck_cards]) if (r._dirty && gone("decks", r.deck_id)) Store.drop("deck_cards", id);
    Store.ver++;
    await this.push();
  },
  async signIn(email, password) { const { error } = await this.sb.auth.signInWithPassword({ email, password }); return error?.message; },
  async signUp(email, password) {
    const { data, error } = await this.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin.startsWith("http") ? location.origin : undefined } });
    if (error) return error.message;
    return data.session ? null : "Check your email and tap the link to finish signing up, then sign in here.";
  },
  /** This device only: the other apps, the PC and the sorter stay signed in. */
  async signOut() { await this.sb.auth.signOut({ scope: "local" }); await Store.clearAll(); },
};
window.addEventListener("online", () => Sync.soon());
// Every minute while the page is on screen, and right away when it comes back. A tab left open in the background doesn't need to ask.
setInterval(() => { if (!document.hidden) Sync.run(); }, 60000);
window.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - (Sync.last || 0) > 30000) Sync.run(); });

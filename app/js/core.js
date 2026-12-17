/* Schmidt TCG app: the core shared by the phone app and the web app.
   - CONFIG: the Supabase project (the publishable key is meant to be public; every row is locked to its owner).
   - Store: the user's library kept on the device (IndexedDB) so the phone works with no signal at the LGS.
   - Sync: two-way sync with Supabase. Local changes are marked dirty and pushed; remote changes since the last sync
     are pulled. Last write wins (by updated_at). Deletes are soft (deleted = true) so other devices see them. */
"use strict";

const CONFIG = {
  url: "https://unfevuftxztcaaiwlimq.supabase.co",
  key: "sb_publishable_WT9YAReH6kzkFFRUsQz4Gw_LZmgqo2e",
  tables: ["folders", "items", "decks", "deck_cards", "logs"],
};
const PHONE = !!window.NativeBridge;          // the Android app injects NativeBridge; the web app has none
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = v => v == null || isNaN(v) ? "—" : "$" + Number(v).toFixed(2);
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const nowIso = () => new Date().toISOString();
/** Little popup message: stays at least 5 seconds, then fades out. */
function toast(t, ms = 5000) { const el = $("#toast"); el.textContent = t; el.hidden = false; el.classList.remove("out"); clearTimeout(toast.t); clearTimeout(toast.f);
  toast.t = setTimeout(() => { el.classList.add("out"); toast.f = setTimeout(() => { el.hidden = true; el.classList.remove("out"); }, 600); }, Math.max(5000, ms)); }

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
    this.data[t].set(r.id, r); this._put(t, r.id, r); this._bump(t, old, r);
    Sync.soon();
    return r;
  },
  remove(t, id) { const r = this.data[t].get(id); if (r) this.save(t, { ...r, deleted: true }); },
  /** A row that came from the server: replaces ours unless ours has newer unsynced changes. */
  merge(t, row) {
    const mine = this.data[t].get(row.id);
    if (mine && mine._dirty && mine.updated_at > row.updated_at) return;
    this._bump(t, mine, row); this.data[t].set(row.id, row); this._put(t, row.id, row);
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
  sb: null, user: null, busy: false, timer: null, last: null, error: "", listeners: [],
  init() {
    this.sb = supabase.createClient(CONFIG.url, CONFIG.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "schmidt-auth" } });
    this.sb.auth.onAuthStateChange((_e, s) => { const was = this.user?.id; this.user = s?.user || null; if (this.user && this.user.id !== was) this.run(); this.emit(); });
  },
  on(f) { this.listeners.push(f); },
  emit() { this.listeners.forEach(f => { try { f(); } catch (e) { console.warn(e); } }); },
  soon() { clearTimeout(this.timer); this.timer = setTimeout(() => this.run(), 1500); },
  async run() {
    if (!this.user || (navigator.onLine === false)) return;
    if (this.busy) { this.again = true; return; }                     // changed mid-sync: go again when this one ends
    this.busy = true; this.again = false; this.error = ""; this.emit();
    try {
      // push: everything changed on this device (parents first so foreign keys exist)
      for (const t of CONFIG.tables) {
        const dirty = [...Store.data[t].values()].filter(r => r._dirty);
        for (let i = 0; i < dirty.length; i += 500) {
          const batch = dirty.slice(i, i + 500).map(r => { const { _dirty, ...x } = r; x.user_id = this.user.id; return x; });
          const { error } = await this.sb.from(t).upsert(batch);
          if (error) throw new Error(`${t}: ${error.message}`);
          for (const r of dirty.slice(i, i + 500)) { const cur = Store.data[t].get(r.id); if (cur && cur.updated_at === r.updated_at) { cur._dirty = false; Store._put(t, cur.id, cur); } }
        }
      }
      // pull: everything changed anywhere since this device last looked. Pull format 2 fixed rows skipped at page
      // edges, so a device on an older format re-downloads everything once.
      const full = Store.meta.pullV !== 2;
      for (const t of CONFIG.tables) {
        // Look back 2 minutes past the last pull (a row can commit a moment after its timestamp), and sort by id too:
        // a 500-row upload shares one timestamp, and paging on timestamp alone can skip rows at a page edge.
        const last = full ? null : Store.meta["since_" + t], since = last ? new Date(Date.parse(last) - 120e3).toISOString() : "1970-01-01T00:00:00Z";
        let newest = last || since, from = 0;
        for (;;) {
          const { data, error } = await this.sb.from(t).select("*").gt("updated_at", since).order("updated_at").order("id").range(from, from + 999);
          if (error) throw new Error(`${t}: ${error.message}`);
          for (const r of data) { Store.merge(t, r); if (r.updated_at > newest) newest = r.updated_at; }
          if (data.length < 1000) break;
          from += 1000;
        }
        Store.setMeta("since_" + t, newest);
      }
      if (full) Store.setMeta("pullV", 2);
      this.last = new Date(); Store.setMeta("lastSync", this.last.toISOString());
    } catch (e) { this.error = String(e.message || e); console.warn("sync", e); }
    this.busy = false; this.emit();
    if (this.again || (!this.error && CONFIG.tables.some(t => [...Store.data[t].values()].some(r => r._dirty)))) { this.again = false; this.soon(); }
  },
  async signIn(email, password) { const { error } = await this.sb.auth.signInWithPassword({ email, password }); return error?.message; },
  async signUp(email, password) {
    const { data, error } = await this.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin.startsWith("http") ? location.origin : undefined } });
    if (error) return error.message;
    return data.session ? null : "Check your email and tap the link to finish signing up, then sign in here.";
  },
  async signOut() { await this.sb.auth.signOut(); await Store.clearAll(); },
};
window.addEventListener("online", () => Sync.soon());
setInterval(() => Sync.run(), 60000);

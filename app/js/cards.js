/* Card data. On the phone it comes from the offline card catalog (the same catalog.sqlite the sorter uses, kept on
   the phone by the native side), so search, prices and rules text work with no signal. On the web (or before the
   phone has the catalog) it comes from Scryfall's API. Every card is the same shape either way. */
"use strict";

const SCRY = "https://api.scryfall.com";
const DFC = ["transform", "modal_dfc", "reversible_card", "double_faced_token", "art_series", "battle"];

const Cards = {
  offline() { return PHONE && NativeBridge.catalogReady && NativeBridge.catalogReady() === "true"; },
  sql(q, args = []) {
    try { return JSON.parse(NativeBridge.sql(q, JSON.stringify(args))); } catch (e) { console.warn("sql", e, q); return []; }
  },
  fromRow(r) {
    const list = s => (s || "").split(",").filter(Boolean);
    let tokens = []; try { tokens = r.tokens ? JSON.parse(r.tokens) : []; } catch { tokens = []; }
    const image = r.image_url || "";
    return { id: r.id, oracleId: r.oracle_id, name: r.name, setCode: (r.set_code || "").toUpperCase(), setName: r.set_name, number: r.collector_number,
      rarity: r.rarity, typeLine: r.type_line || "", manaCost: r.mana_cost || "", manaValue: r.cmc, colors: r.colors || "", colorIdentity: r.color_identity || "",
      oracleText: r.oracle_text || "", power: r.power, toughness: r.toughness, loyalty: r.loyalty, layout: r.layout,
      prices: { usd: r.price_usd, usd_foil: r.price_usd_foil, usd_etched: r.price_usd_etched, eur: r.price_eur ?? null, eur_foil: r.price_eur_foil ?? null, tix: r.price_tix ?? null }, image,
      imageBack: DFC.includes(r.layout) && image.includes("/front/") ? image.replace("/front/", "/back/") : null,
      legal: list(r.legal), banned: list(r.banned), gameChanger: !!r.game_changer, tokens, released: r.released_at, finishes: list(r.finishes), lang: r.lang || "en",
      reserved: !!r.reserved, tcgplayerId: r.tcgplayer_id, promo: !!r.promo_types };
  },
  fromScryfall(c) {
    const f0 = (c.card_faces || [])[0] || {}, f1 = (c.card_faces || [])[1] || {};
    const img = (c.image_uris || f0.image_uris || {}).normal || "";
    const p = c.prices || {};
    const num = v => v == null ? null : Number(v);
    return { id: c.id, oracleId: c.oracle_id || f0.oracle_id, name: c.name, setCode: (c.set || "").toUpperCase(), setName: c.set_name, number: c.collector_number,
      rarity: c.rarity, typeLine: c.type_line || f0.type_line || "", manaCost: c.mana_cost ?? (c.card_faces || []).map(f => f.mana_cost).join(" // "),
      manaValue: c.cmc, colors: (c.colors || f0.colors || []).join(""), colorIdentity: (c.color_identity || []).join(""),
      oracleText: c.oracle_text ?? (c.card_faces || []).map(f => f.oracle_text).join("\n//\n"), power: c.power ?? f0.power, toughness: c.toughness ?? f0.toughness,
      loyalty: c.loyalty ?? f0.loyalty, layout: c.layout, prices: { usd: num(p.usd), usd_foil: num(p.usd_foil), usd_etched: num(p.usd_etched), eur: num(p.eur), eur_foil: num(p.eur_foil), tix: num(p.tix) }, image: img,
      imageBack: (f1.image_uris || {}).normal || null,
      legal: Object.entries(c.legalities || {}).filter(([, v]) => v === "legal" || v === "restricted").map(([k]) => k),
      banned: Object.entries(c.legalities || {}).filter(([, v]) => v === "banned").map(([k]) => k), gameChanger: !!c.game_changer,
      tokens: (c.all_parts || []).filter(x => x.component === "token").map(x => ({ id: x.id, name: x.name })), released: c.released_at,
      finishes: c.finishes || [], lang: c.lang, reserved: !!c.reserved, tcgplayerId: c.tcgplayer_id, edhrecRank: c.edhrec_rank ?? null, artist: c.artist || "", promo: !!c.promo };
  },
  /** Scryfall allows 2 requests a second for searches and card lists, and shuts an app out for 30 seconds after a 429. */
  _next: 0, _blocked: 0,
  async api(path, opts) {
    if (/^\/cards\/(search|named|random|collection)\b/.test(path)) {
      const at = Math.max(Date.now(), this._next); this._next = at + 500;
      if (at > Date.now()) await new Promise(r => setTimeout(r, at - Date.now()));
    }
    const r = await fetch(SCRY + path, opts);
    if (r.status === 404) return null;
    if (r.status === 429) this._blocked = Date.now() + 31e3;
    if (!r.ok) throw new Error("Scryfall: " + r.status);
    return r.json();
  },
  price(c, finish = "nonfoil") {
    const p = c?.prices || {};
    return finish === "foil" ? p.usd_foil ?? p.usd : finish === "etched" ? p.usd_etched ?? p.usd_foil ?? p.usd : p.usd ?? p.usd_foil;
  },

  /** Search. q is plain text or Scryfall syntax (t:creature c>=g mv<=3 s:mh3 -s:sld o:draw r>=rare usd<=5 f:modern).
      unique = one result per card name. sort: name | usd | cmc | released | rarity | set. */
  async search(q, { unique = true, limit = 175, sort = "name", dir = "asc" } = {}) {
    q = (q || "").trim(); if (!q) return [];
    if (this.offline()) return this.searchOffline(q, unique, limit, sort, dir);
    q = q.replace(/\bis:legal\b/g, "-t:token -is:funny -layout:art_series -t:emblem");
    const order = sort === "set" ? "set" : sort;
    const out = [];
    if (unique && !/\bprefer:/i.test(q)) q += " prefer:default";      // regular-frame printings, not Secret Lair / showcase art
    let url = `/cards/search?unique=${unique ? "cards" : "prints"}&order=${order}&dir=${dir}&q=${encodeURIComponent(q)}`;
    while (url && out.length < limit) {
      const d = await this.api(url.replace(SCRY, ""));
      if (!d) break;
      out.push(...(d.data || []).map(c => this.fromScryfall(c)));
      url = d.has_more ? d.next_page : null;
    }
    return out.slice(0, limit);
  },
  searchOffline(q, unique, limit, sort = "name", dir = "asc") {
    const where = ["(layout IS NULL OR layout NOT IN ('token_back','art_series'))", "lang = 'en'"], args = [];
    const words = q.match(/-?\w+(?::|<=|>=|!=|=|<|>)"[^"]*"|-?\w+(?::|<=|>=|!=|=|<|>)\S+|"[^"]*"|\S+/g) || [];
    const CMP = { ":": "=", "=": "=", "<": "<", ">": ">", "<=": "<=", ">=": ">=", "!=": "!=" };
    const RANK = "(CASE rarity WHEN 'common' THEN 0 WHEN 'uncommon' THEN 1 WHEN 'rare' THEN 2 WHEN 'mythic' THEN 3 ELSE 4 END)";
    for (let w of words) {
      const m = w.match(/^(-?)(\w+)(:|<=|>=|!=|=|<|>)(.*)$/);
      if (!m) { w = w.replace(/"/g, ""); where.push("name LIKE ?"); args.push(`%${w}%`); continue; }
      let [, neg, k, op, v] = m; v = v.replace(/"/g, ""); k = k.toLowerCase();
      const n = neg ? "NOT " : "", cmp = CMP[op];
      const numcol = { mv: "cmc", cmc: "cmc", pow: "CAST(power AS REAL)", power: "CAST(power AS REAL)", tou: "CAST(toughness AS REAL)", toughness: "CAST(toughness AS REAL)", loy: "CAST(loyalty AS REAL)", usd: "price_usd" }[k];
      if (k === "t" || k === "type") { where.push(`${n}type_line LIKE ?`); args.push(`%${v}%`); }
      else if (k === "name" && v.startsWith("/^")) { where.push(`${n}name LIKE ?`); args.push(v.slice(2, -1).replaceAll("[^a-z0-9]+", "%") + "%"); }
      else if (k === "o" || k === "oracle") { where.push(`${n}oracle_text LIKE ?`); args.push(`%${v.replace(/~/g, "%")}%`); }
      else if (k === "m" || k === "mana") { where.push(`${n}mana_cost LIKE ?`); args.push(`%${v}%`); }
      else if (k === "s" || k === "set" || k === "e") { where.push(`${n}(set_code = ?)`); args.push(v.toLowerCase()); }
      else if (k === "r" || k === "rarity") {
        const rv = { c: 0, u: 1, r: 2, m: 3, s: 4 }[v[0]] ?? 4;
        where.push(`${n}(${RANK} ${cmp === "=" ? "=" : cmp} ?)`); args.push(rv);
      }
      else if (numcol) { where.push(`${n}(${numcol} ${cmp} ?)`); args.push(Number(v)); }
      else if (k === "c" || k === "color" || k === "id" || k === "ci" || k === "identity") {
        const col = (k === "id" || k === "ci" || k === "identity") ? "color_identity" : "colors";
        const cs = v.toUpperCase().replace(/[^WUBRGC]/g, ""), others = ["W", "U", "B", "R", "G"].filter(x => !cs.includes(x));
        const has = cs.replace("C", "").split("").filter(Boolean).map(x => `${col} LIKE '%${x}%'`);
        const lacks = others.map(x => `${col} NOT LIKE '%${x}%'`);
        let cond;
        if (cs === "C") cond = `(${col} = '' OR ${col} IS NULL)`;
        else if (op === ">=" || (op === ":" && col === "colors")) cond = has.join(" AND ") || "1";
        else if (op === "=" ) cond = [...has, ...lacks].join(" AND ");
        else if (op === "<=" || (op === ":" && col === "color_identity")) cond = lacks.join(" AND ") || "1";
        else cond = has.join(" AND ") || "1";
        where.push(`${n}(${cond})`);
      }
      else if (k === "f" || k === "format" || k === "legal") { where.push(`${n}(legal LIKE ?)`); args.push(`%${v.toLowerCase()}%`); }
      else if (k === "banned") { where.push(`${n}(banned LIKE ?)`); args.push(`%${v.toLowerCase()}%`); }
      else if (k === "is") {
        const f = { gamechanger: "game_changer = 1", reserved: "reserved = 1", dfc: "layout IN ('transform','modal_dfc','double_faced_token','reversible_card')",
          commander: "(type_line LIKE '%Legendary%Creature%' OR oracle_text LIKE '%can be your commander%')", foil: "finishes LIKE '%foil%'",
          token: "layout IN ('token','double_faced_token')", funny: "set_type = 'funny'", nonfoil: "finishes LIKE '%nonfoil%'", etched: "finishes LIKE '%etched%'",
          promo: "(promo_types IS NOT NULL AND promo_types != '')", legal: "(legal IS NOT NULL AND legal != '')" }[v];
        if (f) where.push(`${n}(${f})`);
      }
      else if (k === "lang" || k === "language") { where[1] = v === "any" ? "1" : "lang = ?"; if (v !== "any") args.unshift(v); }
      else if (k === "layout") { where.push(`${n}(layout = ?)`); args.push(v); }
      else if (k === "a" || k === "artist") { /* not in the offline catalog */ }
      else { where.push("name LIKE ?"); args.push(`%${w}%`); }
    }
    const ord = { name: "name", usd: "price_usd", cmc: "cmc", released: "released_at", rarity: RANK, set: "set_code, CAST(collector_number AS INTEGER), collector_number" }[sort] || "name";
    const d = dir === "desc" ? "DESC" : "ASC";
    const rows = this.sql(`SELECT * FROM cards WHERE ${where.join(" AND ")} ORDER BY ${ord} ${d} NULLS LAST, name, released_at DESC LIMIT ?`, [...args, unique ? limit * 15 : limit]);
    const out = [], seen = new Set();
    for (const r of rows) { if (unique) { if (seen.has(r.name)) continue; seen.add(r.name); } out.push(this.fromRow(r)); if (out.length >= limit) break; }
    return out;
  },
  async autocomplete(q) {
    q = (q || "").trim(); if (q.length < 2) return [];
    if (this.offline()) return this.sql("SELECT DISTINCT name FROM cards WHERE name LIKE ? AND lang = 'en' AND (layout IS NULL OR layout NOT IN ('token','double_faced_token','token_back','emblem','art_series')) ORDER BY (name LIKE ?) DESC, length(name) LIMIT 12", [`%${q}%`, `${q}%`]).map(r => r.name);
    const d = await this.api(`/cards/autocomplete?q=${encodeURIComponent(q)}`);
    return d?.data || [];
  },
  async get(id) {
    if (!id) return null;
    const mem = this._mem.get(id); if (mem) return mem;
    let c = null;
    if (this.offline()) { const r = this.sql("SELECT * FROM cards WHERE id = ?", [id])[0]; c = r && this.fromRow(r); }
    if (!c) { const cached = await Store.cacheGet("card:" + id); if (cached && Date.now() - cached.t < 864e5) c = cached.c; }
    if (!c && navigator.onLine !== false) { const d = await this.api(`/cards/${id}`).catch(() => null); c = d && this.fromScryfall(d); if (c) Store.cacheSet("card:" + id, { t: Date.now(), c }); }
    if (c) this._mem.set(id, c);
    return c;
  },
  _mem: new Map(),
  /** Many cards at once (deck stats, collection pricing): Scryfall's collection endpoint, 75 a call. The map's .failed
      lists ids that couldn't be looked up (no connection…), as opposed to ids Scryfall doesn't know. */
  async getMany(ids) {
    ids = [...new Set(ids.filter(Boolean))];
    const out = new Map(), need = []; out.failed = [];
    for (const id of ids) { const m = this._mem.get(id); if (m) out.set(id, m); else need.push(id); }
    if (this.offline() && need.length) {
      for (let i = 0; i < need.length; i += 400) {
        const part = need.slice(i, i + 400);
        for (const r of this.sql(`SELECT * FROM cards WHERE id IN (${part.map(() => "?").join(",")})`, part)) { const c = this.fromRow(r); this._mem.set(c.id, c); out.set(c.id, c); }
      }
    }
    const still = need.filter(id => !out.has(id));
    for (let i = 0; i < still.length; i += 75) {
      const part = still.slice(i, i + 75), body = JSON.stringify({ identifiers: part.map(id => ({ id })) });
      let d = null;
      for (let go = 0; go < 3 && !d && navigator.onLine !== false; go++) {
        const wait = Math.max(this._blocked - Date.now(), go ? 1000 * go : 0); if (wait > 0) await new Promise(r => setTimeout(r, wait));
        d = await this.api("/cards/collection", { method: "POST", headers: { "Content-Type": "application/json" }, body }).catch(() => null);
      }
      if (!d) { out.failed.push(...still.slice(i)); break; }
      for (const x of d.data || []) { const c = this.fromScryfall(x); this._mem.set(c.id, c); out.set(c.id, c); }
    }
    return out;
  },
  async named(name) {
    if (this.offline()) {
      const r = this.sql("SELECT * FROM cards WHERE name = ? AND lang = 'en' AND (layout IS NULL OR layout NOT IN ('token_back','art_series')) ORDER BY (promo_types = '' OR promo_types IS NULL) DESC, released_at DESC LIMIT 1", [name])[0]
        || this.sql("SELECT * FROM cards WHERE name LIKE ? AND lang = 'en' ORDER BY released_at DESC LIMIT 1", [name + " //%"])[0];
      if (r) return this.fromRow(r);
    }
    const d = await this.api(`/cards/named?fuzzy=${encodeURIComponent(name)}`).catch(() => null);
    return d && this.fromScryfall(d);
  },
  /** The "standard" printing of a card: a normal black-bordered, regular-frame print from a normal set (no Secret Lair,
      The List, promos, borderless, showcase, extended or full art), the cheapest of those. Falls back to the card given. */
  async standard(c) {
    if (!c?.name) return c;
    this._std = this._std || new Map(); if (this._std.has(c.name)) return this._std.get(c.name) || c;
    let best = null;
    try {
      if (this.offline()) {
        const r = this.sql(`SELECT * FROM cards WHERE name = ? AND lang = 'en' AND (promo_types IS NULL OR promo_types = '') AND lower(set_code) NOT IN ('sld','sldc','slc','slp','plst','plist','30a','sum','ptc')
            AND NOT (length(set_code) = 4 AND lower(substr(set_code, 1, 1)) IN ('p','f','w','o')) AND collector_number NOT GLOB '*[^0-9]*' AND (layout IS NULL OR layout NOT IN ('token','art_series'))
            ORDER BY (price_usd IS NULL), price_usd ASC, released_at DESC LIMIT 1`, [c.name])[0];
        best = r && this.fromRow(r);
      } else {
        const q = `!"${c.name.replace(/"/g, "")}" game:paper is:default -is:promo -set:sld -set:plst -border:borderless -border:gold -is:full lang:en`;
        const d = await this.api(`/cards/search?unique=prints&order=usd&dir=asc&q=${encodeURIComponent(q)}`).catch(() => null);
        const xs = (d?.data || []).map(x => this.fromScryfall(x)); best = xs.find(x => x.prices.usd != null) || xs[0] || null;
      }
    } catch { best = null; }
    this._std.set(c.name, best); return best || c;
  },
  async printings(name) {
    if (this.offline()) return this.sql("SELECT * FROM cards WHERE name = ? ORDER BY released_at DESC", [name]).map(r => this.fromRow(r));
    const d = await this.api(`/cards/search?unique=prints&order=released&q=${encodeURIComponent('!"' + name + '"')}`).catch(() => null);
    return (d?.data || []).map(c => this.fromScryfall(c));
  },
  async printingAt(setCode, number) {
    if (this.offline()) { const r = this.sql("SELECT * FROM cards WHERE set_code = ? AND (collector_number = ? OR ltrim(collector_number,'0') = ?) LIMIT 1", [setCode.toLowerCase(), number, String(number).replace(/^0+/, "")])[0]; return r && this.fromRow(r); }
    const d = await this.api(`/cards/${setCode.toLowerCase()}/${encodeURIComponent(String(number).replace(/^0+/, ""))}`).catch(() => null);
    return d && this.fromScryfall(d);
  },
  async sets() {
    if (this._sets) return this._sets;
    if (this.offline()) this._sets = this.sql("SELECT set_code AS code, MAX(set_name) AS name, MAX(set_type) AS type, MIN(released_at) AS released, COUNT(*) AS n FROM cards WHERE lang = 'en' GROUP BY set_code ORDER BY MIN(released_at) DESC")
      .map(s => ({ ...s, code: s.code.toUpperCase() }));
    else { const d = await this.api("/sets").catch(() => null); this._sets = (d?.data || []).filter(s => !s.digital && s.card_count).map(s => ({ code: s.code.toUpperCase(), name: s.name, type: s.set_type, released: s.released_at, n: s.card_count, icon: s.icon_svg_uri, parent: s.parent_set_code ? s.parent_set_code.toUpperCase() : null })); }
    // offline catalog has no parent links: tokens/promos/commander sets hang under their main set (TLTR, PLTR -> LTR)
    const codes = new Set(this._sets.map(s => s.code));
    for (const s of this._sets) if (s.parent === undefined) s.parent = s.code.length > 3 && /^[TPAF]/.test(s.code) && codes.has(s.code.slice(1)) ? s.code.slice(1) : null;
    return this._sets;
  },
  async rulings(card) {
    if (this.offline() && card.oracleId) { try { return this.sql("SELECT published AS date, comment AS text FROM rulings WHERE oracle_id = ? ORDER BY published", [card.oracleId]); } catch { /* old catalog */ } }
    const d = await this.api(`/cards/${card.id}/rulings`).catch(() => null);
    return (d?.data || []).map(r => ({ date: r.published_at, text: r.comment }));
  },
};

// mana symbols drawn with the bundled Mana font (andrewgioia/mana): {2}{G}{W} -> round symbols, works offline
function mana(s) {
  return esc(s || "").replace(/\{([^}]+)\}/g, (_, x) => {
    let k = x.toLowerCase().replace(/\//g, "");
    k = { t: "tap", q: "untap", "½": "1-2", "∞": "infinity", pw: "planeswalker", chaos: "chaos" }[k] || k;
    return `<i class="ms ms-${k} ms-cost ms-shadow" title="{${esc(x)}}"></i>`;
  });
}
/** A set symbol from the bundled Keyrune font, falling back to the parent set (tokens "tltr", promos "pltr"). */
function setIcon(code, cls = "") {
  let c = (code || "").toLowerCase();
  if (typeof KEYRUNE !== "undefined" && !KEYRUNE.has(c)) { const p = c.slice(1); c = KEYRUNE.has(p) ? p : KEYRUNE.has(c.slice(0, 3)) ? c.slice(0, 3) : "default"; }
  return `<i class="ss ss-${c} ${cls}"></i>`;
}

/** Set code -> names of the cards that appeared in it, for "Reprint" (in:) filters on the collection. */
const INSET = new Map();
/** Does a card (and optionally the collection line it's on) match a Scryfall-style query? Same syntax as search, so the
    collection can use the search filter page. Words without a key match the name. */
function cardMatches(c, q, item = null) {
  if (!c) return false;
  const words = q.match(/-?\w+(?::|<=|>=|!=|=|<|>)"[^"]*"|-?\w+(?::|<=|>=|!=|=|<|>)\S+|"[^"]*"|\S+/g) || [];
  const RANK = { common: 0, uncommon: 1, rare: 2, mythic: 3, special: 4, bonus: 5 };
  const cmp = (a, op, b) => a == null || isNaN(a) ? false : op === ":" || op === "=" ? a === b : op === "!=" ? a !== b : op === "<" ? a < b : op === ">" ? a > b : op === "<=" ? a <= b : a >= b;
  const has = (s, v) => (s || "").toLowerCase().includes(v.toLowerCase());
  for (const w of words) {
    const m = w.match(/^(-?)(\w+)(:|<=|>=|!=|=|<|>)(.*)$/);
    let ok;
    if (!m) ok = has(c.name, w.replace(/"/g, ""));
    else {
      let [, neg, k, op, v] = m; v = v.replace(/"/g, ""); k = k.toLowerCase();
      const num = { mv: c.manaValue, cmc: c.manaValue, pow: parseFloat(c.power), power: parseFloat(c.power), tou: parseFloat(c.toughness), toughness: parseFloat(c.toughness), loy: parseFloat(c.loyalty), usd: item?.price ?? Cards.price(c, item?.finish || "nonfoil") }[k];
      if (k === "t" || k === "type") ok = has(c.typeLine, v);
      else if (k === "o" || k === "oracle") ok = v.split("~").every(part => has((c.oracleText || "").replaceAll(c.name, "~"), part) || has(c.oracleText, part));
      else if (k === "m" || k === "mana") { const want = v.toUpperCase().replace(/(\d+|[WUBRGCXS])(?![^{]*\})/g, "{$1}"); ok = (c.manaCost || "").toUpperCase().includes(want) || (c.manaCost || "").toUpperCase().includes(v.toUpperCase()); }
      else if (k === "s" || k === "set" || k === "e" || (k === "in" && !INSET.has(v.toLowerCase()))) ok = (c.setCode || "").toLowerCase() === v.toLowerCase();
      else if (k === "in") ok = INSET.get(v.toLowerCase()).has(c.name);
      else if ((k === "a" || k === "artist") && c.artist != null) ok = has(c.artist, v);
      else if (k === "r" || k === "rarity") { const want = RANK[{ c: "common", u: "uncommon", r: "rare", m: "mythic", s: "special", b: "bonus" }[v[0]] || v] ?? 9; ok = cmp(RANK[c.rarity] ?? 9, op, want); }
      else if (num !== undefined && ["mv", "cmc", "pow", "power", "tou", "toughness", "loy", "usd"].includes(k)) ok = cmp(num, op, Number(v));
      else if (["c", "color", "id", "ci", "identity"].includes(k)) {
        const col = ["id", "ci", "identity"].includes(k) ? (c.colorIdentity || "") : (c.colors || ""), cs = v.toUpperCase().replace(/[^WUBRGC]/g, "");
        const want = cs.replace("C", "").split("").filter(Boolean), mine = col.replace(/[^WUBRG]/g, "").split("");
        if (cs === "C") ok = !mine.length;
        else if (op === "=") ok = want.length === mine.length && want.every(x => mine.includes(x));
        else if (op === "<=" || (op === ":" && col === c.colorIdentity)) ok = mine.every(x => want.includes(x));
        else ok = want.every(x => mine.includes(x));
      }
      else if (k === "f" || k === "format" || k === "legal") ok = (c.legal || []).includes(v.toLowerCase());
      else if (k === "banned") ok = (c.banned || []).includes(v.toLowerCase());
      else if (k === "lang" || k === "language") ok = v === "any" || (item?.lang || c.lang || "en") === v;
      else if (k === "layout") ok = c.layout === v;
      else if (k === "is") ok = { gamechanger: !!c.gameChanger, reserved: !!c.reserved, dfc: !!c.imageBack, commander: /Legendary.*Creature/.test(c.typeLine || "") || /can be your commander/.test(c.oracleText || ""),
        foil: item ? item.finish === "foil" : (c.finishes || []).includes("foil"), nonfoil: item ? item.finish === "nonfoil" : (c.finishes || []).includes("nonfoil"), etched: item ? item.finish === "etched" : (c.finishes || []).includes("etched"),
        token: /Token/.test(c.typeLine || ""), promo: !!c.promo, legal: (c.legal || []).length > 0, funny: false }[v] ?? true;
      else ok = true;   // artist and anything else the card data here doesn't have
      if (neg) ok = !ok;
    }
    if (!ok) return false;
  }
  return true;
}

/* ------------------------------------------------------------------------------------------------ best-match ranking
   Scryfall sorts by name, so "fear" listed Ace, Fearless Rebel before Fear. Every card search
   ranks with nameRank below; the chosen sort only orders cards that match equally well. */
const normName = s => (s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
/** How well a name matches typed text: 0 the exact name (or a face of a double-faced card), 1 starts with it as whole
    words (fear -> Fear of the Dark), 2 starts with it (Fearless Skald), 3 whole words inside the name, 4 a word inside
    starts with it, 5 anywhere, 6 not in the name (matched on type, tag…). */
function nameRank(t, name) {
  const nm = normName(name), faces = (name || "").split(" // ").map(normName);
  if (nm === t || faces.includes(t)) return 0;
  if (faces.some(f => f.startsWith(t + " "))) return 1; if (faces.some(f => f.startsWith(t))) return 2;
  if ((" " + nm + " ").includes(" " + t + " ")) return 3; if ((" " + nm).includes(" " + t)) return 4;
  return nm.includes(t) ? 5 : 6;
}
/** Best match first. Used by EVERY card search box; works on cards and collection lines. Equal matches keep the order
    they came in, so the chosen sort still decides between them. */
function rankByName(q, cs) {
  const t = normName(q); if (!t || !cs?.length) return cs || [];
  return cs.map((c, i) => [nameRank(t, c.name), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
/** Does a name contain the typed text, ignoring case, accents and punctuation ("witch king" finds Witch-king)? */
const nameHas = (name, q) => { const t = normName(q); return !!t && normName(name).includes(t); };
/** Typed text, not search syntax like t:dragon. */
const plainText = q => !!(q || "").trim() && !/[:<>=!]/.test(q);
/** Finish a plain-text search: a page of results is cut off alphabetically or by price, so the exact card and the names
    that start with the text can be missing from it. Fetch those, then rank. rest = the other filters in the query;
    fits(card) = does a card found by name alone pass them; cut = the page was full. */
async function bestMatches(q, res, { rest = "", fits = () => true, cut = false, opts = {} } = {}) {
  const t = normName(q); if (!t) return res;
  const add = xs => { const have = new Set(res.map(c => c.id)), names = new Set(res.map(c => c.name)); res = [...res, ...xs.filter(c => !have.has(c.id) && (opts.unique === false || !names.has(c.name)))]; };
  if (cut) add(await Cards.search(`name:/^${t.replace(/ /g, "[^a-z0-9]+")}/ ${rest}`.trim(), { unique: true, ...opts, limit: 175 }).catch(() => []));
  if (!res.some(c => nameRank(t, c.name) === 0)) { const ex = await Cards.named(q).catch(() => null); if (ex && nameRank(t, ex.name) === 0 && fits(ex)) add([ex]); }
  return rankByName(q, res);
}
/** Name search for pickers, ranked best match first. fmt: only cards legal in that format (deck searches). */
async function cardNameSearch(q, limit = 40, fmt = "", extra = "") {
  const rest = [fmt ? `f:${fmt}` : "", extra].filter(Boolean).join(" "), legal = c => !fmt || !c.legal?.length || c.legal.includes(fmt);
  let res = await Cards.search([q, rest].filter(Boolean).join(" "), { unique: true, limit: 175 }).catch(() => []);
  if (plainText(q)) res = await bestMatches(q, res, { rest, cut: res.length >= 175, fits: c => (!fmt || c.legal?.includes(fmt)) && (!extra || cardMatches(c, extra)) });
  return res.filter(legal).slice(0, limit);
}
/** A search that asks for specific printings (set, number, frame, artist…): keep the printing it found. */
const wantsPrint = q => /(^|\s)-?(s|set|e|edition|in|cn|number|prefer|frame|border|a|artist)[:=<>]/i.test(q || "") || /\bis:(promo|showcase|borderless|full|extendedart|etched|foil)\b/i.test(q || "");
/** The printing to add for a picked search result: the standard one, unless the search asked for specific printings. */
const pickPrint = (c, q) => wantsPrint(q) ? Promise.resolve(c) : Cards.standard(c);

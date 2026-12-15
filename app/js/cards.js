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
      prices: { usd: r.price_usd, usd_foil: r.price_usd_foil, usd_etched: r.price_usd_etched }, image,
      imageBack: DFC.includes(r.layout) && image.includes("/front/") ? image.replace("/front/", "/back/") : null,
      legal: list(r.legal), banned: list(r.banned), gameChanger: !!r.game_changer, tokens, released: r.released_at, finishes: list(r.finishes), lang: r.lang || "en",
      reserved: !!r.reserved, tcgplayerId: r.tcgplayer_id };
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
      loyalty: c.loyalty ?? f0.loyalty, layout: c.layout, prices: { usd: num(p.usd), usd_foil: num(p.usd_foil), usd_etched: num(p.usd_etched) }, image: img,
      imageBack: (f1.image_uris || {}).normal || null,
      legal: Object.entries(c.legalities || {}).filter(([, v]) => v === "legal" || v === "restricted").map(([k]) => k),
      banned: Object.entries(c.legalities || {}).filter(([, v]) => v === "banned").map(([k]) => k), gameChanger: !!c.game_changer,
      tokens: (c.all_parts || []).filter(x => x.component === "token").map(x => ({ id: x.id, name: x.name })), released: c.released_at,
      finishes: c.finishes || [], lang: c.lang, reserved: !!c.reserved, tcgplayerId: c.tcgplayer_id };
  },
  async api(path, opts) {
    const r = await fetch(SCRY + path, opts);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("Scryfall: " + r.status);
    return r.json();
  },
  price(c, finish = "nonfoil") {
    const p = c?.prices || {};
    return finish === "foil" ? p.usd_foil ?? p.usd : finish === "etched" ? p.usd_etched ?? p.usd_foil ?? p.usd : p.usd ?? p.usd_foil;
  },

  /** Search. q is plain text or Scryfall syntax (t:creature c:g mv<=3 s:mh3 o:draw r:mythic). unique = one per name. */
  async search(q, { unique = true, limit = 60 } = {}) {
    q = (q || "").trim(); if (!q) return [];
    if (this.offline()) return this.searchOffline(q, unique, limit);
    const d = await this.api(`/cards/search?unique=${unique ? "cards" : "prints"}&order=name&q=${encodeURIComponent(q)}`);
    return (d?.data || []).slice(0, limit).map(c => this.fromScryfall(c));
  },
  searchOffline(q, unique, limit) {
    const where = ["(layout IS NULL OR layout NOT IN ('token_back','art_series'))", "lang = 'en'"], args = [];
    const words = q.match(/(\w+(?::|<=|>=|=|<|>)"[^"]*"|\w+(?::|<=|>=|=|<|>)\S+|"[^"]*"|\S+)/g) || [];
    for (let w of words) {
      const m = w.match(/^(\w+)(:|<=|>=|=|<|>)(.*)$/);
      if (!m) { w = w.replace(/"/g, ""); where.push("name LIKE ?"); args.push(`%${w}%`); continue; }
      let [, k, op, v] = m; v = v.replace(/"/g, ""); k = k.toLowerCase();
      const num = { ":": "=", "=": "=", "<": "<", ">": ">", "<=": "<=", ">=": ">=" }[op];
      if (k === "t" || k === "type") { where.push("type_line LIKE ?"); args.push(`%${v}%`); }
      else if (k === "o" || k === "oracle") { where.push("oracle_text LIKE ?"); args.push(`%${v}%`); }
      else if (k === "s" || k === "set" || k === "e") { where.push("set_code = ?"); args.push(v.toLowerCase()); }
      else if (k === "r" || k === "rarity") { where.push("rarity = ?"); args.push({ c: "common", u: "uncommon", r: "rare", m: "mythic" }[v[0]] || v); }
      else if (k === "mv" || k === "cmc") { where.push(`cmc ${num} ?`); args.push(Number(v)); }
      else if (k === "c" || k === "color" || k === "id" || k === "ci") {
        const col = k.startsWith("c") && k !== "ci" ? "colors" : "color_identity", cs = v.toUpperCase().replace(/[^WUBRGC]/g, "");
        if (cs === "C") where.push(`(${col} = '' OR ${col} IS NULL)`);
        else if (k === "id" || k === "ci") { where.push(`NOT (${["W", "U", "B", "R", "G"].filter(x => !cs.includes(x)).map(x => `${col} LIKE '%${x}%'`).join(" OR ") || "0"})`); }
        else for (const x of cs) where.push(`${col} LIKE '%${x}%'`);
      }
      else if (k === "f" || k === "format" || k === "legal") { where.push("legal LIKE ?"); args.push(`%${v.toLowerCase()}%`); }
      else if (k === "is" && v === "gamechanger") where.push("game_changer = 1");
      else { where.push("name LIKE ?"); args.push(`%${w}%`); }
    }
    const rows = this.sql(`SELECT * FROM cards WHERE ${where.join(" AND ")} ORDER BY (name LIKE ?) DESC, name, released_at DESC LIMIT ?`,
      [...args, `${q}%`, unique ? limit * 20 : limit]);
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
  /** Many cards at once (deck stats, collection pricing): Scryfall's collection endpoint, 75 a call. */
  async getMany(ids) {
    ids = [...new Set(ids.filter(Boolean))];
    const out = new Map(), need = [];
    for (const id of ids) { const m = this._mem.get(id); if (m) out.set(id, m); else need.push(id); }
    if (this.offline() && need.length) {
      for (let i = 0; i < need.length; i += 400) {
        const part = need.slice(i, i + 400);
        for (const r of this.sql(`SELECT * FROM cards WHERE id IN (${part.map(() => "?").join(",")})`, part)) { const c = this.fromRow(r); this._mem.set(c.id, c); out.set(c.id, c); }
      }
    }
    const still = need.filter(id => !out.has(id));
    for (let i = 0; i < still.length && navigator.onLine !== false; i += 75) {
      const d = await this.api("/cards/collection", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifiers: still.slice(i, i + 75).map(id => ({ id })) }) }).catch(() => null);
      for (const x of d?.data || []) { const c = this.fromScryfall(x); this._mem.set(c.id, c); out.set(c.id, c); }
      if (i + 75 < still.length) await new Promise(r => setTimeout(r, 110));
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
    else { const d = await this.api("/sets").catch(() => null); this._sets = (d?.data || []).filter(s => !s.digital).map(s => ({ code: s.code.toUpperCase(), name: s.name, type: s.set_type, released: s.released_at, n: s.card_count, icon: s.icon_svg_uri })); }
    return this._sets;
  },
  async rulings(card) {
    if (this.offline() && card.oracleId) { try { return this.sql("SELECT published AS date, comment AS text FROM rulings WHERE oracle_id = ? ORDER BY published", [card.oracleId]); } catch { /* old catalog */ } }
    const d = await this.api(`/cards/${card.id}/rulings`).catch(() => null);
    return (d?.data || []).map(r => ({ date: r.published_at, text: r.comment }));
  },
};

// mana symbols as small pips: {2}{G}{W} -> colored circles
function mana(s) {
  return esc(s || "").replace(/\{([^}]+)\}/g, (_, x) => {
    const k = x.replace("/", "").toUpperCase();
    const col = { W: "#f8f6d8", U: "#aae0fa", B: "#cbc2bf", R: "#f9aa8f", G: "#9bd3ae" }[k] || "#ccc2c0";
    return `<span class="pip" style="background:${col}">${esc(x === "T" ? "↷" : x)}</span>`;
  });
}

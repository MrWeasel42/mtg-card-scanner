/* Card data. On the phone it comes from the offline card catalog (the same catalog.sqlite the sorter uses, kept on
   the phone by the native side), so search, prices and rules text work with no signal. On the web (or before the
   phone has the catalog) it comes from Scryfall's API. Every card is the same shape either way.
   Inside the Windows app it comes from the card database on that PC (PCCAT). That one is a week old at most times, so on
   the PC Scryfall is still asked for what the database can't know: cards newer than it, searches it can't do (understood),
   and the once-a-day prices of the collection. The website works the same way once its copy has been downloaded (webcat.js). */
"use strict";

const SCRY = "https://api.scryfall.com";
const DFC = ["transform", "modal_dfc", "reversible_card", "double_faced_token", "art_series", "battle"];

/** One word of a search: text, "quoted text", or key:value. */
/** A search split into its words and its "(t:elf or t:goblin)" groups of filters. A group is a list of choices, each a list of filters that go together. */
const Q_TERM = String.raw`-?\w+(?::|<=|>=|!=|=|<|>)(?:"[^"]*"|[^\s()"]+)`, Q_CHOICE = String.raw`(?:${Q_TERM}|\(${Q_TERM}(?: ${Q_TERM})*\))`;
const Q_GROUP = new RegExp(String.raw`(^|\s)\((${Q_CHOICE}(?: or ${Q_CHOICE})*)\)(?=\s|$)`, "gi");
let SPLIT = { q: null };                                                  // the collection filter asks for the same search once per card
function splitQuery(q) {
  if (SPLIT.q === q) return SPLIT;
  const groups = [], texts = [];
  const rest = q.replace(Q_GROUP, (all, sp, g) => { texts.push(all.trim()); groups.push(g.match(new RegExp(Q_CHOICE, "g")).map(c => c.match(new RegExp(Q_TERM, "g")))); return sp; });
  return SPLIT = { q, words: rest.match(SEARCH_WORD) || [], groups, texts };
}
/** A mana cost filter, like Scryfall: these symbols in any order, and at least this much generic mana. "2GW" works too. */
function manaNeed(v) {
  const syms = new Map(); let generic = 0;
  for (const s of braces(v).match(/\{[^}]+\}/g) || []) { const d = s.match(/^\{([1-9]\d*)\}$/); if (d) generic += +d[1]; else syms.set(s, (syms.get(s) || 0) + 1); }
  return { generic, syms };
}
const braces = v => v.toUpperCase().replace(/\s/g, "").replace(/(\d+|[WUBRGCXS])(?![^{]*\})/g, "{$1}");
/** Power, toughness or loyalty as a number, like Scryfall: * counts as 0. */
const statNum = s => s == null || s === "" ? NaN : parseFloat(s) || 0;
/** Card types match as whole words, like on Scryfall ("rat" isn't Pirate). Anything that isn't a card type matches part of a word. */
let TYPE_WORDS = null;
const isCardType = v => (TYPE_WORDS = TYPE_WORDS || new Set(Object.values(window.CARD_TYPES || {}).flat().map(t => t.toLowerCase()))).has(v.toLowerCase());
const SEARCH_WORD = /-?\w+(?::|<=|>=|!=|=|<|>)"[^"]*"|-?\w+(?::|<=|>=|!=|=|<|>)\S+|"[^"]*"|\S+/g;
/** The formats every card database has legality for. Newer ones have the rest too (legal_more). */
const CATALOG_FMTS = ["standard", "pioneer", "modern", "legacy", "vintage", "commander", "pauper"];
/** Is the card legal there, as far as we know? A card from an older database (legalPart) can't say for the other formats. */
const legalIn = (c, f) => !!c.legal?.includes(f) || (!!c.legalPart && !CATALOG_FMTS.includes(f) && !c.banned?.includes(f));
/** is:… in the card database. */
/** A word from the search box. Finding the names first and then their printings reads the names' index instead of every whole
    card, which takes half as long or less. */
const NAMES_LIKE = "name IN (SELECT DISTINCT name FROM cards WHERE name LIKE ? OR replace(name, '''', '') LIKE ?)";
const CATALOG_IS = { gamechanger: "game_changer = 1", reserved: "reserved = 1", dfc: "layout IN ('transform','modal_dfc','double_faced_token','reversible_card')",
  commander: "(type_line LIKE '%Legendary%Creature%' OR oracle_text LIKE '%can be your commander%')", foil: "',' || finishes || ',' LIKE '%,foil,%'",
  token: "layout IN ('token','double_faced_token')", funny: "set_type = 'funny'", nonfoil: "finishes LIKE '%nonfoil%'", etched: "finishes LIKE '%etched%'",
  promo: "(promo_types IS NOT NULL AND promo_types != '')", legal: "(legal IS NOT NULL AND legal != '')" };
/** The database's promo_types also marks cards that aren't promos: Universes Beyond (all of Lord of the Rings) and Final Fantasy's game numbers. */
/** What makes a printing special, in words people use: "Surge foil", "Borderless", "Showcase". Shown in lists of printings and searchable there. */
const LOOKS = { surgefoil: "Surge foil", galaxyfoil: "Galaxy foil", silverfoil: "Silver foil", ripplefoil: "Ripple foil", doublerainbow: "Double rainbow foil", rainbowfoil: "Rainbow foil", halofoil: "Halo foil",
  firstplacefoil: "First place foil", textured: "Textured foil", stepandcompleat: "Step-and-compleat foil", fracturefoil: "Fracture foil", raisedfoil: "Raised foil", manafoil: "Mana foil", gilded: "Gilded foil",
  confettifoil: "Confetti foil", neonink: "Neon ink foil", oilslick: "Oil slick foil", chocobotrackfoil: "Chocobo track foil", facetfoil: "Facet foil", dazzlefoil: "Dazzle foil", dragonscalefoil: "Dragonscale foil",
  cosmicfoil: "Cosmic foil", singularityfoil: "Singularity foil", invisibleink: "Invisible ink foil", embossed: "Embossed", serialized: "Serialized", prerelease: "Prerelease", promopack: "Promo pack", poster: "Poster",
  scroll: "Scroll", silverscroll: "Silver scroll", japanshowcase: "Japan showcase", boxtopper: "Box topper", buyabox: "Buy-a-box", judgegift: "Judge promo", fnm: "FNM promo", magnified: "Magnified", thick: "Thick display card",
  showcase: "Showcase", extendedart: "Extended art", etched: "Etched", shatteredglass: "Shattered glass" };
const looksOf = o => looksAll(o).sort((a, b) => / foil$/.test(b) - / foil$/.test(a));      // the kind of foil first
const looksAll = ({ promo = [], effects = [], border = "", full = false, frame = "", released = "" }) => [...new Set([...promo, ...effects].map(k => Object.hasOwn(LOOKS, k) ? LOOKS[k] : "").filter(Boolean)
  .concat(border === "borderless" ? "Borderless" : border === "white" ? "White border" : [], full || effects.includes("fullart") ? "Full art" : [], ["1993", "1997"].includes(String(frame)) && released >= "2019" ? "Retro frame" : []))];
const promoTypes = s => (s || "").split(",").some(x => x && !/^(universesbeyond|ff[ivx]+)$/.test(x));
/** Which printing stands for a card found in the card database: the newest regular one, like Scryfall's prefer:default. The same
    printing for 86% of 657 cards tried; the rest are another regular printing. Lowest number wins; needs no window functions (old phones). */
const CATALOG_BEST = `((lang <> 'en') * 8 + (lower(set_code) IN ('sld','sldc','slc','slp','plst','plist','30a','sum','ced','cei','ptc','dbl','mb2') OR coalesce(set_type, '') IN ('promo','memorabilia','masterpiece','token','from_the_vault','premium_deck')) * 4
  + (replace(replace(replace(coalesce(promo_types, ''), 'universesbeyond', ''), 'startercollection', ''), ',', '') <> '' OR coalesce(border_color, '') IN ('borderless','gold') OR coalesce(full_art, 0) = 1
    OR coalesce(frame_effects, '') LIKE '%showcase%' OR coalesce(frame_effects, '') LIKE '%extendedart%' OR coalesce(frame_effects, '') LIKE '%shatteredglass%') * 2
  + (collector_number GLOB '*[^0-9]*' OR (coalesce(frame, '') IN ('1993','1997') AND released_at > '2004')) * 2) * 100000000 + 99999999 - CAST(replace(coalesce(released_at, ''), '-', '') AS INTEGER) + CAST(collector_number AS INTEGER) / 100000.0`;
const STD_Q = "game:paper is:default -is:promo -set:sld -set:plst -set:30a -set:sum -set:ced -set:cei -border:borderless -border:gold -is:full lang:en";
/** "Overgrown Tomb // Overgrown Tomb" -> "Overgrown Tomb", and back. */
const oneName = n => { const p = n.split(" // "); return p.length > 1 && p.at(-1) === p[0] ? p.slice(0, -1).join(" // ") : n; }, bothSides = n => `${n} // ${n.split(" // ")[0]}`;
const Cards = {
  offline() { return PCCAT ? this.pcReady() : PHONE && NativeBridge.catalogReady && NativeBridge.catalogReady() === "true"; },
  /** When the prices in the database on this device are from (Scryfall's date), as a time. A card's `at` is the time its prices are from. */
  _dbAt: 0, _dbSaid: 0,
  dbAt() {
    if (Date.now() - this._dbSaid < 6e4) return this._dbAt;              // looked at again every minute: the database may have been updated
    this._dbSaid = Date.now(); const pc = this._pc;
    try { this._dbAt = Date.parse(this.sql("SELECT value FROM meta WHERE key = 'scryfall_updated_at'")[0]?.value) || 0; } catch { this._dbAt = 0; this._pc = pc; }      // no date in it: still a fine database
    return this._dbAt;
  },
  /** These cards as Scryfall has them right now, never from this device. Throws when they can't be looked up; a card Scryfall doesn't know is left out. */
  async now(ids) {
    const out = new Map(); ids = [...new Set(ids)];
    for (let i = 0; i < ids.length; i += 75) {
      const d = await this.api("/cards/collection", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifiers: ids.slice(i, i + 75).map(id => ({ id })) }) }, { live: () => true });
      for (const x of d?.data || []) { const c = this.fromScryfall(x); this._mem.set(c.id, c); out.set(c.id, c); }
    }
    return out;
  },
  _pc: null, _pcAt: 0,
  /** Can the PC's card database be used? When not (still downloading, or it failed) ask again in 10 seconds, and use Scryfall meanwhile. */
  pcReady() {
    if (this._pc || Date.now() - this._pcAt < 1e4) return !!this._pc;
    this._pcAt = Date.now();
    try { this._pc = new Set(JSON.parse(PCCAT.sql("SELECT name FROM pragma_table_info('cards')", "[]")).map(r => r.name)); if (!this._pc.has("oracle_text")) this._pc = null; } catch { this._pc = null; }
    return !!this._pc;
  },
  sql(q, args = []) {
    if (PCCAT) { try { return JSON.parse(PCCAT.sql(q, JSON.stringify(args))); } catch (e) { this._pc = null; this._pcAt = Date.now(); throw e; } }      // a failed lookup isn't "no cards"
    try { return JSON.parse(NativeBridge.sql(q, JSON.stringify(args))); } catch (e) { console.warn("sql", e, q); return []; }
  },
  fromRow(r) {
    if (r.layout === "reversible_card" && oneName(r.name) !== r.name) r = { ...r, name: oneName(r.name), ...Object.fromEntries([["mana_cost", " // "], ["oracle_text", "\n//\n"]].map(([k, by]) => [k, [...new Set((r[k] || "").split(by))].join(by)])) };      // a card database from before Dec 31, 2026
    const list = s => (s || "").split(",").filter(Boolean);
    let tokens = []; try { tokens = r.tokens ? JSON.parse(r.tokens) : []; } catch { tokens = []; }
    const image = r.image_url || "";
    return { id: r.id, oracleId: r.oracle_id, name: r.name, setCode: (r.set_code || "").toUpperCase(), setName: r.set_name, number: r.collector_number,
      rarity: r.rarity, typeLine: r.type_line || "", manaCost: r.mana_cost || "", manaValue: r.cmc, colors: r.colors || "", colorIdentity: r.color_identity || "",
      oracleText: r.oracle_text || "", power: r.power, toughness: r.toughness, loyalty: r.loyalty, layout: r.layout,
      prices: { usd: r.price_usd, usd_foil: r.price_usd_foil, usd_etched: r.price_usd_etched, eur: r.price_eur ?? null, eur_foil: r.price_eur_foil ?? null, tix: r.price_tix ?? null }, image,
      imageBack: DFC.includes(r.layout) && image.includes("/front/") ? image.replace("/front/", "/back/") : null,
      legal: [...list(r.legal), ...list(r.legal_more)], legalPart: r.legal_more === undefined, banned: list(r.banned), gameChanger: !!r.game_changer, tokens, released: r.released_at, finishes: list(r.finishes), lang: r.lang || "en",
      reserved: !!r.reserved, tcgplayerId: r.tcgplayer_id, promo: promoTypes(r.promo_types), edhrecRank: r.edhrec_rank, artist: r.artist, at: this.dbAt(), altName: r.flavor_name || "",
      looks: looksOf({ promo: list(r.promo_types), effects: list(r.frame_effects), border: r.border_color, full: !!r.full_art, frame: r.frame, released: r.released_at }) };
  },
  /** The same card on both sides (the Lorwyn Eclipsed borderless shock lands, some Secret Lairs): Scryfall names it "Overgrown Tomb //
      Overgrown Tomb" and keeps its rules on the sides. Here it's Overgrown Tomb, a printing like any other. = one_card in catalog-builder. */
  oneCard(c) {
    if (c.layout !== "reversible_card" || oneName(c.name) === c.name) return c;
    const fs = (c.card_faces || []).filter((f, i, all) => all.findIndex(x => x.name === f.name) === i), f0 = fs[0] || {}, all = (k, by) => fs.map(f => f[k] || "").join(by);
    return { ...c, name: oneName(c.name), type_line: c.type_line || all("type_line", " // "), mana_cost: c.mana_cost ?? all("mana_cost", " // "), oracle_text: c.oracle_text ?? all("oracle_text", "\n//\n"), cmc: c.cmc ?? f0.cmc };
  },
  fromScryfall(c) {
    c = this.oneCard(c);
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
      finishes: c.finishes || [], lang: c.lang, reserved: !!c.reserved, tcgplayerId: c.tcgplayer_id, edhrecRank: c.edhrec_rank ?? null, artist: c.artist || "", promo: !!c.promo, at: Date.now(),
      looks: looksOf({ promo: c.promo_types, effects: c.frame_effects, border: c.border_color, full: c.full_art, frame: c.frame, released: c.released_at }),
      altName: c.flavor_name || ((c.card_faces || []).some(f => f.flavor_name) ? [...new Set(c.card_faces.map(f => f.flavor_name || f.name))].join(" // ") : "") };
  },
  /** Scryfall allows 2 requests a second for searches and card lists, and shuts an app out for 30 seconds after a 429. */
  _next: 0, _blocked: 0, _line: [], _pump: null, _fails: 0, _post: 0,
  /** The limit counts everything from this browser, so open tabs take turns: the next free turn and the end of a shut-out are shared. */
  tabs(save = false) {
    try {
      if (save) return localStorage.setItem("scryTurn", JSON.stringify([this._next, this._blocked]));
      const [n, b] = JSON.parse(localStorage.getItem("scryTurn") || "[0,0]"), now = Date.now();
      if (n < now + 5e3) this._next = Math.max(this._next, n); if (b < now + 6e4) this._blocked = Math.max(this._blocked, b);      // further off than that: the clock was changed
    } catch { /* private window: this tab only */ }
  },
  /** Wait for a turn. What you're typing goes first (live: a function that says if it's still wanted), background lookups
      (low) last. A search for text that has been typed over is dropped without being sent. */
  turn({ live = null, low = false } = {}) {
    return new Promise((ok, no) => { this._line.push({ ok, no, live, rank: live ? 0 : low ? 2 : 1 }); this.pump(); });
  },
  pump() {
    if (this._pump) return; this.tabs();
    const wait = this._next - Date.now(); if (wait > 0) { this._pump = setTimeout(() => { this._pump = null; this.pump(); }, wait); return; }
    this._line = this._line.filter(x => !x.live || x.live() || (x.no(new Error("typed over")), false));
    if (!this._line.length) return;
    const x = this._line.reduce((a, b) => b.rank < a.rank ? b : a); this._line.splice(this._line.indexOf(x), 1);
    if (this._blocked > Date.now()) x.no(new Error("Scryfall: 429"));        // still shut out: asking again only makes it longer
    else { this._next = Date.now() + 600; this.tabs(true); x.ok(); }
    if (this._line.length) this.pump();
  },
  async api(path, opts, turn) {
    const limited = /^\/cards\/(search|named|random|collection)\b/.test(path); if (limited) await this.turn(turn);
    if (limited && opts?.method === "POST" && Date.now() - this._post > 24e4) { this._post = Date.now(); this._next = Date.now() + 1200; this.tabs(true); }      // the browser asks permission first (kept 5 minutes): that counts as a request too
    let r; try { r = await fetch(SCRY + path, opts); } catch (e) {
      // A 429 from Scryfall lacks the header browsers want, so it looks just like no connection. If Scryfall answers something
      // that isn't limited, it was a 429: asking again within its 30 seconds only gets refused too.
      if (limited) { const shut = await fetch(SCRY + "/catalog/supertypes").then(x => x.ok, () => false);
        this._blocked = Math.max(this._blocked, Date.now() + (shut ? 31e3 : Math.min(30, 2 ** ++this._fails) * 1e3)); this.tabs(true); }
      throw e; }
    if (limited && r.status !== 429) this._fails = 0;
    if (r.status === 404) return null;
    if (r.status === 429) { this._blocked = Date.now() + 31e3; this.tabs(true); }
    if (!r.ok) throw new Error("Scryfall: " + r.status);
    return r.json();
  },
  price(c, finish = "nonfoil") {
    const p = c?.prices || {};
    return finish === "foil" ? p.usd_foil ?? p.usd : finish === "etched" ? p.usd_etched ?? p.usd_foil ?? p.usd : p.usd ?? p.usd_foil;
  },

  /** Search. q is plain text or Scryfall syntax (t:creature c>=g mv<=3 s:mh3 -s:sld o:draw r>=rare usd<=5 f:modern).
      unique = one result per card name. sort: name | usd | cmc | released | rarity | set. */
  async search(q, { unique = true, limit = 175, sort = "name", dir = "asc", live = null } = {}) {
    q = (q || "").trim(); if (!q) return [];
    if (this.local(q)) { const res = this.searchOffline(q, unique, limit, sort, dir); return PCCAT && res.length < limit ? this.withNewer(q, res, live) : res; }
    return this.online(q, { unique, limit, sort, dir, live });
  },
  async online(q, { unique = true, limit = 175, sort = "name", dir = "asc", live = null } = {}) {
    if (typeof WebCat !== "undefined") WebCat.start();                   // signed in after the page opened, or its download failed
    const few = this.narrow(q, [unique, sort, dir].join()); if (few) return few.slice(0, limit);
    const asked = q; q = q.replace(/\bis:legal\b/g, "-t:token -is:funny -layout:art_series -t:emblem");
    const order = sort === "set" ? "set" : sort;
    const out = [];
    // paper printings unless the search says otherwise: an online-only one has no price (and Summer Magic isn't what anyone means)
    if (unique && !/(^|[\s(])(game|is:digital|s|set|e|edition|in|cn|number|st|b|block)\b[:=<>]?/i.test(q.replace(/"[^"]*"/g, " ").split(/\s+/).filter(w => /[:=<>]/.test(w)).join(" "))) q += " game:paper -set:sum";
    if (unique && !/\bprefer:/i.test(q)) q += " prefer:default";      // regular-frame printings, not Secret Lair / showcase art
    let url = `/cards/search?unique=${unique ? "cards" : "prints"}&order=${order}&dir=${dir}&q=${encodeURIComponent(q)}`;
    while (url && out.length < limit) {
      let pg = this._pages.get(url);                                      // asked a moment ago (typed, deleted, typed again): no need to ask again
      if (!pg || Date.now() - pg.t > 6e5) {
        const d = await this.api(url.replace(SCRY, ""), undefined, { live });
        pg = { t: Date.now(), cards: (d?.data || []).map(c => this.fromScryfall(c)), next: d?.has_more ? d.next_page : null };
        this._pages.delete(url); this._pages.set(url, pg); if (this._pages.size > 80) this._pages.delete(this._pages.keys().next().value);
      }
      out.push(...pg.cards); url = pg.next;
    }
    if (!url && out.length <= limit) this.keepAll(asked, [unique, sort, dir].join(), out);
    return out.slice(0, limit);
  },
  _pages: new Map(), _all: [],
  /** The typed words and the filters of a search, or null when it's more than a plain name with filters. */
  plainParts(q) {
    if (/[()]/.test(q)) return null; const ws = q.match(SEARCH_WORD) || [], isF = w => /^-?\w+(:|<=|>=|!=|=|<|>)/.test(w), words = ws.filter(w => !isF(w));
    return words.length && words.every(w => /^[^-"!][^"]*$/.test(w) && !/^(or|and|not)$/i.test(w) && normName(w)) ? { words: words.map(w => tightName(w)), rest: ws.filter(isF).join(" ") } : null;
  },
  keepAll(q, key, cards) { const p = this.plainParts(q); if (p && cards.length) { this._all.unshift({ ...p, key, cards, t: Date.now() }); this._all.length = Math.min(this._all.length, 12); } },
  /** Typing on ("overgrown to" -> "overgrown tomb") can only leave fewer of the cards already found, if those were all of them:
      pick them out here, no lookup. null = ask. */
  narrow(q, key) {
    const p = this.plainParts(q); if (!p) return null;
    const had = this._all.find(a => a.key === key && a.rest === p.rest && Date.now() - a.t < 6e5 && a.words.every(o => p.words.some(w => w.includes(o)))); if (!had) return null;
    const cs = had.cards.filter(c => { const n = tightName(c.name) + " " + normName(c.name) + " " + tightName(c.altName); return p.words.every(w => n.includes(w)); });
    return cs.length ? cs : null;
  },
  /** Should this search use the card database kept on the device? */
  local(q) { return this.offline() && (!PCCAT || this.understood(q)); },
  /** Can the card database do this search the way Scryfall would? If not, the PC asks Scryfall. */
  understood(q) {
    const num = /^(\d+(\.\d+)?|\.\d+)$/, col = c => !!this._pc?.has(c);
    const { words, groups } = splitQuery(q), filter = /^-?\w+[:<>=!]/;
    return [...words, ...groups.flat(2)].every((w, i, all) => {
      const m = w.match(/^(-?)(\w+)(:|<=|>=|!=|=|<|>)(.*)$/);
      if (!m) return !/^[-(!]|\)$/.test(w) && !(/^(or|and)$/i.test(w) && filter.test(all[i - 1] || ""));      // "fire and ice" is a name, "t:elf or t:goblin" isn't
      const k = m[2].toLowerCase(), v = m[4].replace(/"/g, "").toLowerCase(), plain = m[3] === ":" || m[3] === "=";
      if (["mv", "cmc", "pow", "power", "tou", "toughness", "loy", "usd"].includes(k)) return num.test(v);
      if (["c", "color"].includes(k) && /^\d$/.test(v)) return true;                // c>=2: how many colors
      if (["c", "color", "id", "ci", "identity"].includes(k)) return m[3] !== "!=" && m[3] !== "<" && m[3] !== ">" && /^([wubrg]+|c)$/.test(v);
      if (k === "name") return plain && v.startsWith("/^");
      if (k === "r" || k === "rarity") return /^(c|u|r|m|s|b|common|uncommon|rare|mythic|special|bonus)$/.test(v);
      if (!plain) return false;
      if (["t", "type", "s", "set", "e", "cn", "number", "layout"].includes(k)) return !v.startsWith("/");
      if (k === "in") return /^[a-z0-9]{3,6}$/.test(v) && !/^(paper|mtgo|arena|foil|common|rare|mythic|bonus|zhs|zht)$/.test(v);      // a set; the rest Scryfall knows
      if (k === "o" || k === "oracle") return !v.startsWith("/");
      if (k === "m" || k === "mana") return /^(\{[^}]+\})+$/.test(v);
      if (["f", "format", "legal"].includes(k)) return CATALOG_FMTS.includes(v) || col("legal_more");
      if (k === "banned") return true;
      if (k === "is") return !!CATALOG_IS[v] && v !== "promo";
      if (k === "lang" || k === "language") return v === "en";             // it only has English cards, and the few that come in no other language
      if (k === "a" || k === "artist") return col("artist");
      return false;
    });
  },
  _newer: null, _newerAt: 0, _new: new Map(),
  async loadNewer() {
    if (this._newer || !this.offline() || Date.now() - this._newerAt < 6e4) return; this._newerAt = Date.now();
    try { const had = new Set(await this.names()), all = await this.onlineNames(false); if (all.length && had.size) this._newer = all.filter(n => !had.has(n)); } catch { /* the next search tries again */ }
  },
  /** Are looked-up cards kept in the browser too? Not where the whole card database already is, except on the PC: these copies have today's prices. */
  keeps() { return !this.offline() || !!PCCAT; },
  /** Cards that came out after the PC's card database was made: names Scryfall has and the database doesn't. Only when the
      typed text fits one of those is Scryfall asked, once for each. */
  async withNewer(q, res, live = null) {
    const { words, texts } = splitQuery(q), txt = words.filter(w => !/^-?\w+(:|<=|>=|!=|=|<|>)/.test(w)).join(" "); if (normName(txt).length < 3) return res;
    if (!this._newer) { this.loadNewer(); return res; }                     // this search doesn't wait for the list
    const names = this._newer.filter(n => nameHas(n, txt)).slice(0, 40), ask = names.filter(n => !this._new.has(n));
    if (ask.length) {
      const got = await this.online(`(${ask.map(n => `!"${n.replace(/"/g, "")}"`).join(" or ")})`, { live }).catch(() => null);
      if (got) for (const n of ask) this._new.set(n, got.find(c => c.name === n) || null);
    }
    const rest = [...words.filter(w => /^-?\w+(:|<=|>=|!=|=|<|>)/.test(w)), ...texts].join(" "), more = names.map(n => this._new.get(n)).filter(c => c && cardMatches(c, rest));
    return more.length ? [...res, ...more] : res;
  },
  /** The cards with these exact names that also pass the other filters in the query (rest). */
  async byNames(names, rest = "", { unique = true, sort = "name", dir = "asc", live = null } = {}) {
    if (!names.length) return [];
    if (this.local(rest)) return this.searchOffline(rest, unique, 175, sort, dir, names);
    return this.search(`(${names.map(n => `!"${n.replace(/"/g, "")}"`).join(" or ")}) ${rest}`.trim(), { unique, limit: 175, sort, dir, live });
  },
  _names: null, NAMES: "SELECT DISTINCT name FROM cards WHERE lang = 'en' AND (layout IS NULL OR layout NOT IN ('token','double_faced_token','token_back','emblem','art_series'))",
  /** Every card name, for finding misspelled ones: from the phone's catalog, or one download from Scryfall kept for 3 days. */
  async names() {
    if (this._names) return this._names;
    if (this.offline()) { const ns = [...new Set(this.sql(this.NAMES).map(r => oneName(r.name)))]; if (ns.length) this._names = ns; return ns; }
    return this.onlineNames();
  },
  async onlineNames(keep = true) {
    return this._namesBusy = this._namesBusy || (async () => {
      try {
        const old = await Store.cacheGet("cardnames");
        if (old && Date.now() - old.t < 3 * 864e5) return keep ? this._names = old.names : old.names;
        const d = await this.api("/catalog/card-names").catch(() => null);
        if (d?.data?.length) { Store.cacheSet("cardnames", { t: Date.now(), names: d.data }); return keep ? this._names = d.data : d.data; }
        return old?.names || [];
      } finally { this._namesBusy = null; }
    })();
  },
  _alts: null,
  /** Every printing with an alternate name on it (Barrow-Downs is really Bojuka Bog), saved weekly to /data/altnames.json. */
  async alts() {
    if (this._alts) return this._alts;
    return this._altsBusy = this._altsBusy || (async () => {
      try {
        for (const u of ["data/altnames.json", "https://raw.githubusercontent.com/MrWeasel42/mtg-card-scanner/main/app/data/altnames.json"]) {
          try { const r = await fetch(u, { cache: "no-cache" }); if (r.ok) { setAlts(await r.json()); break; } } catch { /* try the next */ }
        }
        return this._alts || [];
      } finally { this._altsBusy = null; }
    })();
  },
  /** These exact printings (from alts()), as cards, when they pass the other filters in the query (rest). */
  async byAlts(alts, rest = "", { sort = "name", dir = "asc", live = null } = {}) {
    if (!alts.length) return [];
    if (this.local(rest)) return this.searchOffline(rest, false, 175, sort, dir, null, alts.map(a => a.id));
    const out = [];
    for (let i = 0; i < alts.length; i += 20) out.push(...await this.search(`(${alts.slice(i, i + 20).map(a => `(s:${a.setCode.toLowerCase()} cn:"${a.number}")`).join(" or ")}) ${rest}`.trim(), { unique: false, limit: 175, sort, dir, live }));
    return out;
  },
  searchOffline(q, unique, limit, sort = "name", dir = "asc", names = null, ids = null) {
    const where = ["(layout IS NULL OR layout NOT IN ('token_back','art_series'))", "lang = 'en'"], args = [];
    const { words, groups } = splitQuery(q);
    const CMP = { ":": "=", "=": "=", "<": "<", ">": ">", "<=": "<=", ">=": ">=", "!=": "!=" };
    const RANK = "(CASE rarity WHEN 'common' THEN 0 WHEN 'uncommon' THEN 1 WHEN 'rare' THEN 2 WHEN 'mythic' THEN 3 WHEN 'bonus' THEN 5 ELSE 4 END)";
    const add = (w, where, args) => {
      const m = w.match(/^(-?)(\w+)(:|<=|>=|!=|=|<|>)(.*)$/);
      if (!m) { w = w.replace(/"/g, ""); where.push(NAMES_LIKE); args.push(`%${w}%`, `%${w.replace(/['\u2018\u2019]/g, "")}%`); return; }
      let [, neg, k, op, v] = m; v = v.replace(/"/g, ""); k = k.toLowerCase();
      const n = neg ? "NOT " : "", cmp = CMP[op];
      const numcol = { mv: "cmc", cmc: "cmc", pow: "CAST(power AS REAL)", power: "CAST(power AS REAL)", tou: "CAST(toughness AS REAL)", toughness: "CAST(toughness AS REAL)", loy: "CAST(loyalty AS REAL)", usd: "coalesce(price_usd, price_usd_foil, price_usd_etched)" }[k];
      if (k === "t" || k === "type") { if (isCardType(v)) { where.push(`${n}(' ' || type_line || ' ' LIKE ?)`); args.push(`% ${v} %`); } else { where.push(`${n}type_line LIKE ?`); args.push(`%${v}%`); } }
      else if (k === "name" && v.startsWith("/^")) { where.push(`${n}name LIKE ?`); args.push(v.slice(2, -1).replaceAll("[^a-z0-9]+", "%") + "%"); }
      else if (k === "o" || k === "oracle") { where.push(`${n}coalesce(oracle_text, '') LIKE ?`); args.push(`%${v.replace(/~/g, "%")}%`); }
      else if (k === "m" || k === "mana") {
        const { generic, syms } = manaNeed(v), cost = "coalesce(mana_cost, '')", parts = [];
        if (generic) parts.push(`(${Array.from({ length: Math.max(21 - generic, 1) }, (_, i) => { args.push(`%{${generic + i}}%`); return `${cost} LIKE ?`; }).join(" OR ")})`);
        for (const [s, x] of syms) { parts.push(`length(${cost}) - length(replace(${cost}, ?, '')) >= ?`); args.push(s, s.length * x); }
        where.push(`${n}(${parts.join(" AND ") || "1"})`);
      }
      else if (k === "in") { where.push(`${n}(oracle_id IN (SELECT oracle_id FROM cards WHERE set_code = ?))`); args.push(v.toLowerCase()); }
      else if (k === "s" || k === "set" || k === "e") { const vs = v.toLowerCase().split(","); where.push(`${n}(set_code IN (${vs.map(() => "?").join(",")}))`); args.push(...vs); }
      else if (k === "cn" || k === "number") { where.push(`${n}(ltrim(collector_number,'0') = ?)`); args.push(v.replace(/^0+/, "")); }
      else if (k === "r" || k === "rarity") {
        const rv = { c: 0, u: 1, r: 2, m: 3, s: 4, b: 5 }[v[0]] ?? 4;
        where.push(`${n}(${RANK} ${cmp === "=" ? "=" : cmp} ?)`); args.push(rv);
      }
      else if (numcol) { where.push(neg ? `NOT coalesce(${numcol} ${cmp} ?, 0)` : `(${numcol} ${cmp} ?)`); args.push(Number(v)); }
      else if ((k === "c" || k === "color") && /^\d$/.test(v)) { where.push(`${n}(${["W", "U", "B", "R", "G"].map(x => `(coalesce(colors, '') LIKE '%${x}%')`).join(" + ")} ${cmp} ?)`); args.push(Number(v)); }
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
      else if (k === "f" || k === "format" || k === "legal") { where.push(`${n}(',' || coalesce(legal, '') || ',' ${this._pc?.has("legal_more") ? "|| coalesce(legal_more, '') || ',' " : ""}LIKE ?)`); args.push(`%,${v.toLowerCase()},%`); }
      else if (k === "banned") { where.push(`${n}(banned LIKE ?)`); args.push(`%${v.toLowerCase()}%`); }
      else if (k === "is") {
        const f = CATALOG_IS[v];
        if (f) where.push(`${n}(${f})`);
      }
      else if (k === "lang" || k === "language") { where[1] = v === "any" ? "1" : "lang = ?"; if (v !== "any") args.unshift(v); }
      else if (k === "layout") { where.push(`${n}(layout = ?)`); args.push(v); }
      else if (k === "a" || k === "artist") { if (this._pc?.has("artist")) { where.push(`${n}(coalesce(artist, '') LIKE ?)`); args.push(`%${v}%`); } /* else: not in this catalog */ }
      else { where.push("name LIKE ?"); args.push(`%${w}%`); }
    };
    for (const w of words) add(w, where, args);
    for (const g of groups) where.push(`(${g.map(c => { const cw = []; for (const w of c) add(w, cw, args); return `(${cw.join(" AND ") || "1"})`; }).join(" OR ")})`);
    if (PCCAT && !unique) where[1] = "1";                                // every printing, with the few that never came out in English (NEO's Japanese basics), like Scryfall
    if (ids) { where[1] = "1"; where.push(`id IN (${ids.map(() => "?").join(",")})`); args.push(...ids); }      // some only exist in Japanese
    if (names) { where.push(`name IN (${names.map(() => "?,?").join(",")})`); args.push(...names.flatMap(n => [n, bothSides(n)])); }
    const ord = { name: "name", usd: "coalesce(price_usd, price_usd_foil, price_usd_etched)", cmc: "cmc", released: "released_at", rarity: RANK, set: "set_code, CAST(collector_number AS INTEGER), collector_number" }[sort] || "name";
    const d = dir === "desc" ? "DESC" : "ASC";
    const all = where.join(" AND "), one = `rowid IN (SELECT rid FROM (SELECT rowid AS rid, MIN(${CATALOG_BEST}) FROM cards WHERE ${all} GROUP BY coalesce(oracle_id, name)))`;      // SQLite takes rid from the row with the lowest number
    return this.sql(`SELECT * FROM cards WHERE ${unique ? one : all} ORDER BY ${ord} ${d} NULLS LAST, name, released_at DESC LIMIT ?`, [...args, limit]).map(r => this.fromRow(r));
  },
  async autocomplete(q) {
    q = (q || "").trim(); if (q.length < 2) return [];
    if (this.offline()) {                                                // the list of names is in memory already
      const k = q.toLowerCase(), hits = (await this.names()).map(n => [n.toLowerCase().indexOf(k), n]).filter(x => x[0] >= 0);
      return hits.sort((a, b) => !!a[0] - !!b[0] || a[1].length - b[1].length).slice(0, 12).map(x => x[1]);
    }
    const d = await this.api(`/cards/autocomplete?q=${encodeURIComponent(q)}`);
    return d?.data || [];
  },
  async get(id) {
    if (!id) return null;
    const mem = this._mem.get(id); if (mem) return mem;
    let c = null;
    if (this.offline()) { try { const r = this.sql("SELECT * FROM cards WHERE id = ?", [id])[0]; c = r && this.fromRow(r); } catch { /* ask Scryfall */ } }
    if (!c) { const cached = await Store.cacheGet("card:" + id); if (cached && Date.now() - cached.t < 864e5) c = cached.c; }
    if (!c && navigator.onLine !== false) { const d = await this.api(`/cards/${id}`).catch(() => null); c = d && this.fromScryfall(d); if (c) Store.cacheSet("card:" + id, { t: Date.now(), c }); }
    if (c) this._mem.set(id, c);
    return c;
  },
  _mem: new Map(),
  /** Many cards at once (deck stats, collection pricing): Scryfall's collection endpoint, 75 a call. The map's .failed
      lists ids that couldn't be looked up (no connection…), as opposed to ids Scryfall doesn't know. */
  async getMany(ids, { today = false } = {}) {
    ids = [...new Set(ids.filter(Boolean))];
    const out = new Map(), need = []; out.failed = [];
    for (const id of ids) { const m = this._mem.get(id); if (m && !(today && PCCAT)) out.set(id, m); else need.push(id); }
    if (this.offline() && need.length && !(today && PCCAT)) {          // today: with today's prices, not the PC database's
      for (let i = 0; i < need.length; i += 400) {
        const part = need.slice(i, i + 400);
        let rows = []; try { rows = this.sql(`SELECT * FROM cards WHERE id IN (${part.map(() => "?").join(",")})`, part); } catch { break; }      // the rest from Scryfall
        for (const r of rows) { const c = this.fromRow(r); this._mem.set(c.id, c); out.set(c.id, c); }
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
  async named(name, live = null) {
    if (this.offline()) {
      const r = this.sql("SELECT * FROM cards WHERE name = ? AND lang = 'en' AND (layout IS NULL OR layout NOT IN ('token_back','art_series')) ORDER BY (promo_types = '' OR promo_types IS NULL) DESC, released_at DESC LIMIT 1", [name])[0]
        || this.sql("SELECT * FROM cards WHERE name LIKE ? AND lang = 'en' ORDER BY released_at DESC LIMIT 1", [name + " //%"])[0];
      if (r) return this.fromRow(r);
      const same = normName(name) && (await this.names()).find(n => nameRank(name, n) < 1);      // the same name typed without its apostrophe or accents
      if (same) return this.searchOffline("", true, 1, "name", "asc", [same])[0];
      if (PCCAT && this._new.get(name)) return this._new.get(name);
    }
    const d = await this.api(`/cards/named?fuzzy=${encodeURIComponent(name)}`, undefined, { live }).catch(() => null);
    const c = d && this.fromScryfall(d);
    return c && d.digital ? this.standard(c) : c;                        // online-only printing: use a paper one if there is one
  },
  /** One card and nothing else. A name alone also matches the other half of a two-part card: "Wheel of Fortune" found
      Naktamun Lorespinner // Wheel of Fortune too. So go by Scryfall's oracle id. */
  one(c) { return c.oracleId ? `oracleid:${c.oracleId}` : `!"${c.name.replace(/"/g, "")}"`; },
  /** Of cards found by name, the ones with exactly that whole name when there are any. */
  sameName(name, cs) { const xs = cs.filter(c => c.name.toLowerCase() === name.toLowerCase()); return xs.length ? xs : cs; },
  /** The "standard" printing of a card: a normal black-bordered, regular-frame print from a normal set (no Secret Lair,
      The List, promos, borderless, showcase, extended or full art), the cheapest of those. Falls back to the card given. */
  async standard(c) {
    if (!c?.name) return c;
    const key = c.oracleId || c.name; this._std = this._std || new Map(); if (this._std.has(key)) return this._std.get(key) || c;
    let best = null;
    try {
      if (this.offline()) {
        const r = this.sql(`SELECT id, promo_types FROM cards WHERE name = ? AND lang = 'en' AND lower(set_code) NOT IN ('sld','sldc','slc','slp','plst','plist','30a','sum','ced','cei','ptc')
            AND NOT (length(set_code) = 4 AND lower(substr(set_code, 1, 1)) IN ('p','f','w','o')) AND coalesce(border_color, '') NOT IN ('borderless','gold')
            AND coalesce(full_art, 0) = 0 AND coalesce(frame_effects, '') NOT LIKE '%showcase%' AND coalesce(frame_effects, '') NOT LIKE '%extendedart%' AND coalesce(frame_effects, '') NOT LIKE '%shatteredglass%' AND collector_number NOT GLOB '*[^0-9]*' AND (layout IS NULL OR layout NOT IN ('token','art_series'))
            ORDER BY (price_usd IS NULL), price_usd ASC, released_at DESC`, [c.name]).find(x => !promoTypes(x.promo_types));
        best = r ? this.fromRow(this.sql("SELECT * FROM cards WHERE id = ?", [r.id])[0]) : null;
      } else {
        const q = `${this.one(c)} ${STD_Q}`;
        const d = await this.api(`/cards/search?unique=prints&order=usd&dir=asc&q=${encodeURIComponent(q)}`).catch(() => null);
        const xs = this.sameName(c.name, (d?.data || []).map(x => this.fromScryfall(x))); best = xs.find(x => x.prices.usd != null) || xs[0] || null;
      }
    } catch { best = null; }
    this._std.set(key, best); return best || c;
  },
  /** The standard printing if it's already known: undefined = not looked up yet, null = the card has none. */
  stdKnown(c) { return this._std?.get(c.oracleId || c.name); },
  /** Look up the standard printing of many cards, 15 to a request (a search can't be longer). got(cards) after each. */
  async standards(cs, got = () => {}) {
    this._std = this._std || new Map(); cs = cs.filter(c => this.stdKnown(c) === undefined);
    if (this.offline()) { for (const c of cs) await this.standard(c); return got(cs); }
    cs = cs.filter(c => c.oracleId);
    for (let i = 0; i < cs.length; i += 15) {
      const part = cs.slice(i, i + 15), q = `(${part.map(c => this.one(c)).join(" or ")}) ${STD_Q} prefer:usd-low`;
      const d = await this.api(`/cards/search?unique=cards&q=${encodeURIComponent(q)}`, undefined, { low: true }).catch(() => null); if (!d?.data) continue;
      for (const x of d.data) { const c = this.fromScryfall(x); if (c.oracleId) this._std.set(c.oracleId, c); }
      got(part);
    }
  },
  /** Every paper printing of a card, newest first (online-only ones just when there's nothing else). Takes the card, or a name when that's all there is. */
  async printings(card) {
    const c = typeof card === "string" ? { name: card } : card;
    if (this.offline()) { const ps = this.sql("SELECT * FROM cards WHERE name IN (?, ?) ORDER BY released_at DESC", [c.name, bothSides(c.name)]).map(r => this.fromRow(r)); if (ps.length || !PCCAT) return ps; }
    let d = null;
    for (const q of [this.one(c) + " game:paper", this.one(c)]) { d = await this.api(`/cards/search?unique=prints&order=released&q=${encodeURIComponent(q)}`).catch(() => null); if (d?.data?.length) break; }
    const ps = this.sameName(c.name, (d?.data || []).map(x => this.fromScryfall(x)));
    if (d?.has_more) this._more.set(ps, d.next_page);
    return ps;
  },
  _more: new WeakMap(),
  /** A basic land has 800+ printings and a page holds 175: add the rest to the same list. Calls page() after each one. */
  morePrintings(ps, page = () => true) {
    const run = async () => {
      while (this._more.has(ps)) {
        const d = await this.api(this._more.get(ps).replace(SCRY, "")); if (!d) throw new Error("no answer");
        ps.push(...(d.data || []).map(c => this.fromScryfall(c)));
        if (d.has_more) this._more.set(ps, d.next_page); else this._more.delete(ps);
        if (page() === false) return;
      }
    };
    return run();
  },
  async printingAt(setCode, number) {
    if (this.offline()) { const r = this.sql("SELECT * FROM cards WHERE set_code = ? AND (collector_number = ? OR ltrim(collector_number,'0') = ?) LIMIT 1", [setCode.toLowerCase(), number, String(number).replace(/^0+/, "")])[0]; if (r || !PCCAT) return r && this.fromRow(r); }
    const d = await this.api(`/cards/${setCode.toLowerCase()}/${encodeURIComponent(String(number).replace(/^0+/, ""))}`).catch(() => null);
    return d && this.fromScryfall(d);
  },
  /** Every set. Scryfall's list (it has the icons, and which set belongs to which) is kept for a day; an old one is better than none. */
  async sets() {
    if (this._sets) return this._sets;
    let list = null;
    if (!this.offline() || PCCAT) {
      const old = await Store.cacheGet("sets").catch(() => null); if (old && Date.now() - old.t < 864e5) list = old.list;
      else {
        const d = await this.api("/sets").catch(() => null);
        if (d?.data?.length) { list = d.data.filter(s => !s.digital && s.card_count).map(s => ({ code: s.code.toUpperCase(), name: s.name, type: s.set_type, released: s.released_at, n: s.card_count, icon: s.icon_svg_uri, parent: s.parent_set_code ? s.parent_set_code.toUpperCase() : null })); Store.cacheSet("sets", { t: Date.now(), list }); }
        else list = old?.list;
      }
    }
    if (!list && this.offline()) list = this.sql("SELECT set_code AS code, MAX(set_name) AS name, MAX(set_type) AS type, MIN(released_at) AS released, COUNT(*) AS n FROM cards WHERE lang = 'en' GROUP BY set_code ORDER BY MIN(released_at) DESC")
      .map(s => ({ ...s, code: s.code.toUpperCase() }));
    if (!list?.length) { setTimeout(() => { if (!SETS_LIST?.length) { SETS_LIST = null; if (["search", "set", "badges", "folder"].includes(route.v)) redrawBehind(); } }, 31e3); return []; }      // no answer: the page asks again in half a minute
    this._sets = list;
    // offline catalog has no parent links: tokens/promos/commander sets hang under their main set (TLTR, PLTR -> LTR)
    const codes = new Set(this._sets.map(s => s.code));
    for (const s of this._sets) if (s.parent === undefined) s.parent = s.code.length > 3 && /^[TPAF]/.test(s.code) && codes.has(s.code.slice(1)) ? s.code.slice(1) : null;
    return this._sets;
  },
  async rulings(card) {
    if (this.offline() && !PCCAT?.noRulings && card.oracleId) { try { return this.sql("SELECT published AS date, comment AS text FROM rulings WHERE oracle_id = ? ORDER BY published", [card.oracleId]); } catch { /* old catalog */ } }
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
  const { words, groups } = splitQuery(q);
  const RANK = { common: 0, uncommon: 1, rare: 2, mythic: 3, special: 4, bonus: 5 };
  const cmp = (a, op, b) => a == null || isNaN(a) ? false : op === ":" || op === "=" ? a === b : op === "!=" ? a !== b : op === "<" ? a < b : op === ">" ? a > b : op === "<=" ? a <= b : a >= b;
  const has = (s, v) => (s || "").toLowerCase().includes(v.toLowerCase());
  const fits = w => {
    const m = w.match(/^(-?)(\w+)(:|<=|>=|!=|=|<|>)(.*)$/);
    let ok;
    if (!m) ok = has(c.name, w.replace(/"/g, "")) || (w[0] !== "-" && (nameHas(c.name, w) || nameHas(altOf(c), w)));
    else {
      let [, neg, k, op, v] = m; v = v.replace(/"/g, ""); k = k.toLowerCase();
      const num = { mv: c.manaValue, cmc: c.manaValue, pow: statNum(c.power), power: statNum(c.power), tou: statNum(c.toughness), toughness: statNum(c.toughness), loy: statNum(c.loyalty), usd: item?.price ?? Cards.price(c, item?.finish || "nonfoil") }[k];
      if (k === "t" || k === "type") ok = isCardType(v) ? ` ${c.typeLine || ""} `.toLowerCase().includes(` ${v.toLowerCase()} `) : has(c.typeLine, v);
      else if (k === "o" || k === "oracle") ok = v.split("~").every(part => has((c.oracleText || "").replaceAll(c.name, "~"), part) || has(c.oracleText, part));
      else if (k === "m" || k === "mana") { const { generic, syms } = manaNeed(v), cost = (c.manaCost || "").toUpperCase(); ok = (!generic || (cost.match(/\{\d+\}/g) || []).some(x => parseInt(x.slice(1)) >= generic)) && [...syms].every(([s, x]) => cost.split(s).length > x); }
      else if (k === "s" || k === "set" || k === "e" || (k === "in" && !INSET.has(v.toLowerCase()))) ok = (c.setCode || "").toLowerCase() === v.toLowerCase();
      else if (k === "in") ok = INSET.get(v.toLowerCase()).has(c.name);
      else if ((k === "a" || k === "artist") && c.artist != null) ok = has(c.artist, v);
      else if (k === "r" || k === "rarity") { const want = RANK[{ c: "common", u: "uncommon", r: "rare", m: "mythic", s: "special", b: "bonus" }[v[0]] || v] ?? 9; ok = cmp(RANK[c.rarity] ?? 9, op, want); }
      else if (num !== undefined && ["mv", "cmc", "pow", "power", "tou", "toughness", "loy", "usd"].includes(k)) ok = cmp(num, op, Number(v));
      else if (["c", "color"].includes(k) && /^\d$/.test(v)) ok = cmp((c.colors || "").replace(/[^WUBRG]/g, "").length, op, Number(v));
      else if (["c", "color", "id", "ci", "identity"].includes(k)) {
        const col = ["id", "ci", "identity"].includes(k) ? (c.colorIdentity || "") : (c.colors || ""), cs = v.toUpperCase().replace(/[^WUBRGC]/g, "");
        const want = cs.replace("C", "").split("").filter(Boolean), mine = col.replace(/[^WUBRG]/g, "").split("");
        if (cs === "C") ok = !mine.length;
        else if (op === "=") ok = want.length === mine.length && want.every(x => mine.includes(x));
        else if (op === "<=" || (op === ":" && col === c.colorIdentity)) ok = mine.every(x => want.includes(x));
        else ok = want.every(x => mine.includes(x));
      }
      else if (k === "f" || k === "format" || k === "legal") ok = legalIn(c, v.toLowerCase());
      else if (k === "banned") ok = (c.banned || []).includes(v.toLowerCase());
      else if (k === "lang" || k === "language") ok = v === "any" || (item?.lang || c.lang || "en") === v;
      else if (k === "layout") ok = c.layout === v;
      else if (k === "is") ok = { gamechanger: !!c.gameChanger, reserved: !!c.reserved, dfc: !!c.imageBack, commander: /Legendary.*Creature/.test(c.typeLine || "") || /can be your commander/.test(c.oracleText || ""),
        foil: item ? item.finish === "foil" : (c.finishes || []).includes("foil"), nonfoil: item ? item.finish === "nonfoil" : (c.finishes || []).includes("nonfoil"), etched: item ? item.finish === "etched" : (c.finishes || []).includes("etched"),
        token: /Token/.test(c.typeLine || ""), promo: !!c.promo, legal: (c.legal || []).length > 0, funny: false }[v] ?? true;
      else ok = true;   // artist and anything else the card data here doesn't have
      if (neg) ok = !ok;
    }
    return ok;
  };
  return words.every(fits) && groups.every(g => g.some(c => c.every(fits)));
}

/* ------------------------------------------------------------------------------------------------ best-match ranking
   Scryfall sorts by name, so "fear" listed Ace, Fearless Rebel before Fear. Every card search
   ranks with nameRank below; the chosen sort only orders cards that match equally well. */
const normName = s => foldText(s).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const foldText = s => (s || "").toLowerCase().replace(/æ/g, "ae").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
/** The same with apostrophes dropped instead of read as spaces: "Gaea's" -> "gaeas". */
const tightName = s => normName((s || "").replace(/['\u2018\u2019]/g, ""));
/** A card name's searchable forms (kept: a search looks at thousands of names, again on every key). */
const NAME_FORMS = new Map();
function nameForms(name) {
  let f = NAME_FORMS.get(name); if (f) return f;
  const faces = (name || "").split(" // "), tight = tightName(name).split(" ");
  f = { norm: [normName(name), faces.map(normName)], tight: [tight.join(" "), faces.map(tightName)], starts: tight.map((_, i) => tight.slice(i).join("")), run: faces.map(x => tightName(x).replace(/ /g, "")) };
  NAME_FORMS.set(name, f); return f;
}
/** How well a name matches typed text: 0 the exact name, 0.5 one half of a two-part card, 1 starts with it as whole
    words (fear -> Fear of the Dark), 2 starts with it (Fearless Skald), 3 whole words inside the name, 4 a word inside
    starts with it, 5 anywhere, 6 not in the name (matched on type, tag…). Apostrophes and spaces don't matter: gaeas
    finds Gaea's, witchking finds Witch-king. The same as Inventory.NameRank (Windows) and name_rank (sorter). */
let TYPED = { t: null };                                                // the typed text's forms: the same for thousands of names in a row
// Gets the names of a big list ready while nothing else is going on, so the first letter typed in its search box doesn't wait for 7,000 of them.
function warmNames(names) {
  let i = 0; const idle = window.requestIdleCallback || (f => setTimeout(() => { const end = performance.now() + 6; f({ timeRemaining: () => end - performance.now() }); }, 60));
  const step = d => { while (i < names.length && d.timeRemaining() > 2) nameForms(names[i++]); if (i < names.length) idle(step); };
  idle(step);
}
function nameRank(t, name) {
  if (TYPED.t !== t) { const tight = tightName(t); TYPED = { t, norm: normName(t), tight, run: tight.replace(/ /g, "") }; }
  const f = nameForms(name), run = TYPED.run, rank = (t, [nm, faces]) => {
    if (nm === t) return 0; if (faces.includes(t)) return 0.5;
    if (faces.some(f => f.startsWith(t + " "))) return 1; if (faces.some(f => f.startsWith(t))) return 2;
    if ((" " + nm + " ").includes(" " + t + " ")) return 3; if ((" " + nm).includes(" " + t)) return 4;
    return nm.includes(t) ? 5 : 6;
  };
  const best = Math.min(rank(TYPED.norm, f.norm), rank(TYPED.tight, f.tight));
  if (best <= 0.5 || run.length < 5) return best;
  return Math.min(best, f.starts[0] === run ? 0 : f.run.includes(run) ? 0.5 : f.run.some(x => x.startsWith(run)) ? 2 : f.starts.some(x => x.startsWith(run)) ? 4 : 6);
}
/** Alternate names by printing ("LTC|358" -> Barrow-Downs), filled in by Cards.alts(). */
const ALT_AT = new Map();
const altKey = (set, num) => `${(set || "").toUpperCase()}|${String(num ?? "").toLowerCase()}`;
function setAlts(rows) {
  Cards._alts = rows.map(([alt, name, setCode, number, id]) => ({ alt, name, setCode, number, id }));
  ALT_AT.clear(); for (const a of Cards._alts) ALT_AT.set(altKey(a.setCode, a.number), a.alt);
}
/** The alternate name printed on a card or collection line ("Barrow-Downs" on the LTC Bojuka Bog), or "". */
const altOf = x => x ? x.altName || ALT_AT.get(altKey(x.setCode || x.set_code, x.number)) || "" : "";
/** How well a card or collection line fits typed text, by its real name or the alternate one printed on it. */
const cardRank = (q, x) => { const r = nameRank(q, x.name), alt = r && altOf(x); return alt ? Math.min(r, nameRank(q, alt)) : r; };
/** Did the typed text mean this printing's alternate name, more than the card's real one? */
const altMeant = (q, x) => { const alt = altOf(x); return !!alt && nameRank(q, alt) < nameRank(q, x.name); };
/** "Printed as Barrow-Downs", under a card's real name. */
const altTag = x => { const alt = altOf(x); return alt ? `<div class="altn">Printed as <b>${esc(alt)}</b></div>` : ""; };
/** Typing mistakes between two words: letters missing, added, wrong, or two swapped. Stops counting past max. */
function typos(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = null, p = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const c = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
      c.push(v); if (v < low) low = v;
    }
    if (low > max) return max + 1;
    p2 = p; p = c;
  }
  return p[b.length];
}
/** Names that almost match typed text, closest first, for when nothing has it as typed: "gaeas youch" -> Gaea's Touch.
    Every typed word must be in the name with at most 1 mistake (2 from 8 letters on, none under 3). Empty when some name
    does match as typed: then it's a real card that's just not in this list. Same rules as CloseNames (Windows) and
    close_names (sorter): change them together. */
function closeNames(q, names, limit = 30) {
  const words = tightName(q).split(" ").filter(Boolean); if (normName(q).length < 3 || names.some(n => nameRank(q, n) < 6)) return [];
  const known = words.map(() => new Map()), out = [];
  const cost = (w, i, x) => {                                           // mistakes between a typed word and a word in a name
    let c = known[i].get(x); if (c !== undefined) return c;
    const max = w.length >= 8 ? 2 : w.length >= 4 || (w.length === 3 && words.length > 1 && w[0] === x[0]) ? 1 : 0, last = i === words.length - 1;
    c = x === w ? 0 : x.startsWith(w) ? 0.1 : max ? typos(w, x, max) : 9;
    if (c > max && max && last && x.length > w.length) c = typos(w, x.slice(0, w.length), max) + 0.5;      // still typing the last word
    if (c > max + 0.5) c = 9; known[i].set(x, c); return c;
  };
  for (const n of names) {
    const parts = nameForms(n).tight[0].split(" "); let sum = 0;
    for (let i = 0; i < words.length && sum < 9; i++) { let c = 9; for (const x of parts) c = Math.min(c, cost(words[i], i, x)); sum += c; }
    if (sum <= (words.length > 2 ? 3 : 2.5)) out.push([sum, n]);
  }
  if (!out.length) {                                                    // spaces in the wrong place too: "lightnigbolt"
    const run = words.join(""), max = run.length > 8 ? 2 : run.length > 5 ? 1 : 0;
    if (max) for (const n of names) { const c = Math.min(...nameForms(n).run.map(x => typos(run, x, max))); if (c <= max) out.push([c, n]); }
  }
  const best = Math.min(...out.map(x => x[0]));
  const far = n => Math.abs(tightName(n).length - words.join(" ").length);
  return out.filter(x => x[0] <= best + 1).sort((a, b) => a[0] - b[0] || far(a[1]) - far(b[1]) || (a[1] < b[1] ? -1 : 1)).slice(0, limit).map(x => x[1]);
}
/** Cards with almost the typed name that pass the other filters (rest), closest first. For a search that found nothing. */
async function closeCards(q, rest = "", opts = {}) {
  const [real, alts] = [await Cards.names().catch(() => []), await Cards.alts()], isReal = new Set(real);
  const names = closeNames(q, [...real, ...new Set(alts.map(a => a.alt).filter(n => !isReal.has(n)))]); if (!names.length) return [];
  const at = new Map(names.map((n, i) => [n, i])), byAlt = await Cards.byAlts(alts.filter(a => at.has(a.alt) && !isReal.has(a.alt)).slice(0, 40), rest, opts).catch(() => []);
  byAlt.forEach(c => ASKED.add(c));                                     // that very printing, not the standard one
  const have = new Set(byAlt.map(c => c.id)), cs = [...byAlt, ...(await Cards.byNames(names.filter(n => isReal.has(n)), rest, opts).catch(() => [])).filter(c => !have.has(c.id))];
  return cs.map((c, i) => [(have.has(c.id) ? at.get(altOf(c)) : at.get(c.name)) ?? 99, i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
/** A search that couldn't be looked up (Scryfall said to slow down, no connection) isn't "0 cards": say so, and ask again
    by itself, less often each time. LOST.is(lost, again) after every search; again() has to check that it's still wanted. */
const LOST = { t: null, n: 0,
  /** Above results kept on screen while a newer search couldn't be looked up. */
  note: q => `<div class="count closenote">Couldn't look up "${esc((q || "").trim())}" just now. Trying again by itself; these are from your last search.</div>`,
  is(lost, again) { clearTimeout(this.t); if (!lost) { this.n = 0; return; }
    const wait = [3, 6, 12, 35][this.n++] || 60; this.t = setTimeout(again, Math.max(wait * 1e3, Cards._blocked - Date.now() + 500)); },
  html: retry => `<div class="empty">${icon("warn")}Couldn't look that up just now. It'll try again by itself.<div style="margin-top:14px"><button class="btn tonal small" onclick="LOST.n=0;${retry}">Try again</button></div></div>` };
/** How long typing has to pause before a search. Longer when Scryfall has to be asked: it only allows a few searches. */
const typeWait = () => Cards.offline() ? 260 : 600;
/** Where a card or line stands in a list of close names, by its real or alternate name. */
const closeAt = (names, x) => Math.min(...[x.name, altOf(x)].map(n => names.indexOf(n)).filter(i => i >= 0), 999);
/** Said above results that only almost match what was typed. */
const closeNote = q => `<div class="count closenote">Nothing matches "${esc((q || "").trim())}". Showing the closest names.</div>`;
/** Best match first. Used by EVERY card search box; works on cards and collection lines. Equal matches keep the order
    they came in, so the chosen sort still decides between them. */
function rankByName(q, cs) {
  if (!normName(q) || !cs?.length) return cs || [];
  return cs.map((c, i) => [cardRank(q, c), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
/** Does a name contain the typed text, ignoring case, accents and punctuation ("witch king" finds Witch-king, "gaeas" Gaea's)? */
const nameHas = (name, q) => !!normName(q) && nameRank(q, name) < 6;
/** Typed text, not search syntax like t:dragon. */
const plainText = q => !!(q || "").trim() && !/[:<>=!]/.test(q);
/** Finish a plain-text search: a page of results is cut off alphabetically or by price, so the exact card and the names
    that start with the text can be missing from it. Fetch those, then rank. rest = the other filters in the query;
    fits(card) = does a card found by name alone pass them; cut = the page was full. */
async function bestMatches(q, res, { rest = "", fits = () => true, cut = false, opts = {} } = {}) {
  if (!normName(q)) return res;
  const add = xs => { const have = new Set(res.map(c => c.id)), names = new Set(res.map(c => c.name)); res = [...res, ...xs.filter(c => !have.has(c.id) && (opts.unique === false || !names.has(c.name)))]; };
  if (cut) add(await Cards.search(`name:/^${normName(q).replace(/ /g, "[^a-z0-9]+")}/ ${rest}`.trim(), { unique: true, ...opts, limit: 175 }).catch(() => []));
  // typed the name printed on a special version (Barrow-Downs for Bojuka Bog): show those printings, all of them
  const have = new Set(res.map(c => altKey(c.setCode, c.number))), most = cut || normName(q).length < 3 ? 2 : 5;
  const alts = (await Cards.alts()).map(a => [nameRank(q, a.alt), a]).filter(([r, a]) => r <= most && r < nameRank(q, a.name) && !have.has(altKey(a.setCode, a.number)));
  if (alts.length) { const ids = new Set(res.map(c => c.id)); res = [...res, ...(await Cards.byAlts(alts.sort((a, b) => a[0] - b[0]).slice(0, 40).map(x => x[1]), rest, opts).catch(() => [])).filter(c => !ids.has(c.id))]; }
  res.forEach(c => { if (altMeant(q, c)) ASKED.add(c); });
  if (!res.some(c => cardRank(q, c) === 0)) await Cards.names().catch(() => []);
  const sure = Cards._names?.length && !Cards._names.some(n => nameRank(q, n) < 1);      // the name list is here and has no such card: don't ask
  if (!sure && !res.some(c => cardRank(q, c) === 0)) { const ex = await Cards.named(q, opts.live).catch(() => null); if (ex && nameRank(q, ex.name) < 1 && fits(ex)) add([ex]); }
  if (Cards.offline()) {                                                // the phone's catalog compares letter by letter: add names that only differ in accents or punctuation
    const have = new Set(res.map(c => c.name)), miss = (await Cards.names()).filter(n => !have.has(n) && nameRank(q, n) < 6);
    add(await Cards.byNames(rankByName(q, miss.map(name => ({ name }))).slice(0, 100).map(x => x.name), rest, opts));
  }
  return rankByName(q, res);
}
/** Printings that fit typed text: every word is a set code, the start of a word in the set's name or in its alternate name, a collector number, or
    how it looks ("ltr", "star trek", "trk 562", "#562", "ltr surge foil", "borderless"). Exact codes and numbers come first; otherwise the order stays. */
function filterPrints(q, ps) {
  const words = normName(q).split(" ").filter(Boolean); if (!words.length) return ps;
  const num = s => normName(s).replace(/^0+(?=.)/, "");
  const score = p => { const code = normName(p.setCode), n = num(p.number), name = " " + normName(p.setName) + " " + normName(altOf(p)); let far = 0;
      const look = " " + normName([...(p.looks || []), ...(p.finishes || []).filter(f => f !== "nonfoil"), p.finishes?.includes("nonfoil") ? "normal nonfoil" : ""].join(" ")), run = look.replace(/ /g, "");
    for (const w of words) { if (w === code || num(w) === n) continue;
      if (!name.includes(" " + w) && !look.includes(" " + w) && !(w.length > 5 && run.includes(w)) && !code.startsWith(w) && !(/^\d/.test(w) && n.startsWith(num(w)))) return -1; far++; }
    return far; };
  return ps.map((p, i) => [score(p), i, p]).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
/** Ways to read typed text as a card name followed by a set and/or number: "island ltr", "island star trek", "island trk 562". */
function setReadings(q, sets) {
  const w = q.trim().split(/\s+/), out = [];
  for (let i = 1; i < w.length; i++) {
    const tail = w.slice(i), last = tail.at(-1), number = /^#?\d+[a-z]?$/i.test(last) ? last.replace("#", "") : "";
    const find = t => { const n = normName(t); if (n.length < 3) return []; const exact = sets.filter(s => normName(s.code) === n);
      return exact.length ? exact : sets.filter(s => n.split(" ").every(x => (" " + normName(s.name)).includes(" " + x))).slice(0, 12); };
    const whole = find(tail.join(" ")), part = number && tail.length > 1 ? find(tail.slice(0, -1).join(" ")) : [];      // "Magic 2010" is a set, "trk 562" a set and a number
    if (part.length) out.push({ name: w.slice(0, i).join(" "), sets: part.map(s => s.code), number });
    if (whole.length) out.push({ name: w.slice(0, i).join(" "), sets: whole.map(s => s.code), number: "" });
    else if (number && tail.length === 1) out.push({ name: w.slice(0, i).join(" "), sets: [], number });
  }
  return out;
}
/** Search results that are the very printing the text asked for, so picking one must not swap in the standard printing. */
const ASKED = new WeakSet();
/** The printings meant by "island ltr" or "island trk 562", or [] when the text is only a name. */
async function askedPrints(q, rest = "", live = null) {
  if (!/\S\s+\S/.test(q.trim())) return [];
  const [text, look] = splitLook(q);
  if (look && text) {                                                    // "mountain ltr surge foil"; without a set only the card database can tell
    const name = Cards.offline() && (await Cards.names().catch(() => [])).filter(n => nameRank(text, n) < 1).sort((a, b) => (normName(b) === normName(text)) - (normName(a) === normName(text)))[0];      // Lightning Bolt before Emeritus of Conflict // Lightning Bolt
    let res = name ? (await Cards.printings(name).catch(() => [])).filter(c => !rest || cardMatches(c, rest)) : await askedPrints(text, rest, live);      // a real name first: "sol ring" isn't Sol… from The Lord of the Rings
    res = filterPrints(look, res); if (res.length) { res.forEach(c => ASKED.add(c)); return res; }
  }
  for (const r of setReadings(q, await Cards.sets().catch(() => [])).slice(0, 3)) {
    const codes = r.sets.map(s => s.toLowerCase()), set = !codes.length ? "" : Cards.local(rest) ? `set:${codes.join(",")}` : `(${codes.map(s => "set:" + s).join(" or ")})`;
    const res = await Cards.search([r.name, set, r.number && `cn:${r.number}`, rest].filter(Boolean).join(" "), { unique: false, sort: "set", limit: 175, live }).catch(() => []);
    if (res.length) { res.forEach(c => ASKED.add(c)); return rankByName(r.name, res); }
  }
  const mid = /^(.*\S)\s+#?(\d+[a-z]?)\s+(\S.*)$/i.exec(q.trim());             // "island 715 ltr" = "island ltr 715"
  return mid && !/\d$/.test(mid[3]) ? askedPrints(`${mid[1]} ${mid[3]} ${mid[2]}`, rest, live) : [];
}
/** "mountain surge foil" -> ["mountain", "surge foil"]: words at the end that say how a printing looks. */
const LOOK_WORDS = new Set([...Object.values(LOOKS), "Borderless", "White border", "Full art", "Retro frame", "foil"].map(normName));
function splitLook(q) {
  let w = q.trim().split(/\s+/), look = "";
  const is = t => t && (LOOK_WORDS.has(t) || LOOK_WORDS.has(t + " foil") || [...LOOK_WORDS].some(l => l.replace(/ /g, "") === t));
  for (let i = 0; i < w.length; i++) { const t = normName(w.slice(i).join(" ")); if (is(t)) { look = `${t} ${look}`.trim(); w = w.slice(0, i); i = -1; } }      // "surge foil full art" is two
  return [w.join(" "), look];
}
/** Every printing in one set that fits: part of a name, and/or a number, and/or how it looks ("mountain", "715", "mountain surge foil"). */
async function setSearch(q, code, live = null) {
  const [text, look] = plainText(q) ? splitLook(q) : [q.trim(), ""], num = plainText(text) && /^(.*?)\s*#?(\d+[a-z]?)$/i.exec(text), set = `set:${code.toLowerCase()}`;
  let lost = false; const find = (name, more = "") => Cards.search([name, set, more].filter(Boolean).join(" "), { unique: false, sort: "set", limit: look ? 1000 : 175, live }).catch(() => { lost = true; return []; });
  let res = num ? await find(num[1], `cn:${num[2]}`) : [], name = num?.[1] || "", close = false;
  if (!res.length && !lost) { name = text; res = await find(text); }
  if (look && !lost) { const some = filterPrints(look, res); res = some.length ? some : q.trim() === look ? [] : await find(q.trim()); }      // a card can be called that too
  if (!res.length && !lost && plainText(text) && text) { res = await closeCards(text, set, { live, unique: false }).catch(() => []); close = res.length > 0; if (look) res = filterPrints(look, res); }
  res = [...(close ? res : rankByName(name, res))]; res.forEach(c => ASKED.add(c)); res.close = close && res.length > 0; res.lost = lost && !res.length; return res;
}
/** Name search for pickers, ranked best match first. A set or number after the name finds that printing. fmt: only cards legal in that format (deck searches). */
async function cardNameSearch(q, limit = 40, fmt = "", extra = "", live = null) {
  const rest = [fmt ? `f:${fmt}` : "", extra].filter(Boolean).join(" "), legal = c => !fmt || !c.legal?.length || c.legal.includes(fmt);
  let lost = false, close = false, res = await Cards.search([q, rest].filter(Boolean).join(" "), { unique: true, limit: 175, live }).catch(() => { lost = true; return []; });
  if (plainText(q)) res = await bestMatches(q, res, { rest, cut: res.length >= 175, fits: c => (!fmt || c.legal?.includes(fmt)) && (!extra || cardMatches(c, extra)), opts: { live } });
  if (plainText(q) && !res.some(c => cardRank(q, c) < 2)) res = [...await askedPrints(q, rest, live), ...res];
  if (plainText(q) && !res.length && !lost) { res = await closeCards(q, rest, { live }); close = res.length > 0; }
  res = res.filter(legal).slice(0, limit); res.close = close;           // close: only almost what was typed
  res.lost = lost && !res.length;                                       // lost: the lookup failed, so nothing is known
  return res;
}
/** A search that asks for specific printings (set, number, frame, artist…): keep the printing it found. */
const wantsPrint = q => /(^|\s)-?(s|set|e|edition|in|cn|number|prefer|frame|border|a|artist)[:=<>]/i.test(q || "") || /\bis:(promo|showcase|borderless|full|extendedart|etched|foil)\b/i.test(q || "");
/** The printing to add for a picked search result: the standard one, unless the search asked for specific printings. */
const pickPrint = (c, q) => wantsPrint(q) || ASKED.has(c) ? Promise.resolve(c) : Cards.standard(c);

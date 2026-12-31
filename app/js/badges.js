/* Set badges: finish part of a set and its symbol lights up. Up to seven for each set, depending on what it was printed with:
     main     the main numbered cards, in any finish           mainf   the same cards, all in foil
     art      extended art, borderless, full and alternate art artf    the same cards, all in foil
     show     showcase frames      special   posters and special foils      serial   every serialized card
   Which cards each one needs comes from data/setbadges.json (tools/fetch_setbadges.py, refreshed weekly). Only the exact
   printing counts (set + number, any language). A card never printed in foil counts in normal for a foil badge. Serialized
   cards are never needed for any other badge. The Windows app's Home counts the same way from the same data: SetBadges.cs,
   change together (shared cases: tools/app-check/badge_cases.json). Wishlists and lists don't count. */
"use strict";

const BADGES = { serial: ["Serialized", "Every serialized card"], artf: ["Extended & full art, foil", "Every extended, borderless and full art card, in foil"], mainf: ["Main set, foil", "Every main numbered card, in foil"],
  special: ["Special foils", "Every card that only comes in a special foil"], show: ["Showcase", "Every showcase card"], art: ["Extended & full art", "Every extended, borderless and full art card"], main: ["Main set", "Every main numbered card"] };
const BADGE_ORDER = ["main", "mainf", "art", "artf", "show", "special", "serial"], BADGE_RANK = Object.keys(BADGES);      // on a set's page; best first
const badgeName = b => b.key === "special" && b.code === "LTR" ? "Posters & surge foils" : BADGES[b.key][0];
const badgeWhat = b => b.key === "special" && b.code === "LTR" ? "Every movie poster and surge foil card" : BADGES[b.key][1];

const Badges = {
  data: null, _busy: null, _sets: new Map(), _all: null, _ver: -1,
  /** The list of what each badge needs. Asked for once; the page draws again when it arrives. */
  load() {
    return this._busy = this._busy || (async () => {
      for (const u of ["data/setbadges.json", "https://raw.githubusercontent.com/MrWeasel42/mtg-card-scanner/main/app/data/setbadges.json"]) {
        try { const r = await fetch(u, { cache: "no-cache" }); if (r.ok) { this.use(await r.json()); break; } } catch { /* try the next */ }
      }
      if (!this.data) setTimeout(() => { this._busy = null; }, 30e3);        // no connection: allow another try later
      return this.data;
    })();
  },
  use(d) { this.data = d; this._sets.clear(); this._ver = -1; },
  /** "1-3,7a" -> ["1", "2", "3", "7a"]. A few promos are really numbered "2027-10": never a range, it counts down. */
  numbers(s) {
    const out = [];
    for (const x of (s || "").split(",")) { const m = /^(\d+)-(\d+)$/.exec(x); if (m && +m[2] > +m[1]) for (let n = +m[1]; n <= +m[2]; n++) out.push(String(n)); else if (x) out.push(x); }
    return out;
  },
  /** A set's badges before counting what you own: [{ key, need, never }], never = numbers with no foil version. */
  plan(code) {
    if (this._sets.has(code)) return this._sets.get(code);
    const d = this.data?.[code]; if (!d) return null;
    const p = { released: d[0], list: [], all: new Set() };
    for (const [k, [need, never, foil]] of Object.entries(d[1])) {
      const xs = this.numbers(need); xs.forEach(n => p.all.add(n));
      p.list.push({ key: k, need: xs, never: null }); if (foil) p.list.push({ key: k + "f", need: xs, never: new Set(this.numbers(never)) });
    }
    p.list.sort((a, b) => BADGE_ORDER.indexOf(a.key) - BADGE_ORDER.indexOf(b.key));
    this._sets.set(code, p); return p;
  },
  /** What you own, set by set: "LTR" -> Map of number -> true when one is foil. Counted again only after a change. */
  own() {
    if (this._ver === Store.ver) return this._own;
    const m = new Map();
    for (const i of Store.rows("items")) {
      if (!i.set_code || !i.number || isWant(i)) continue;
      const code = i.set_code.toUpperCase(), n = String(i.number).toLowerCase(), foil = (i.finish || "nonfoil") !== "nonfoil";
      const s = m.get(code) || m.set(code, new Map()).get(code); s.set(n, s.get(n) || foil);
    }
    this._own = m; this._ver = Store.ver; this._all = null; return m;
  },
  /** A set's badges with your progress: [{ code, key, of, have, miss: [numbers], done, soon }]. soon = not released yet, so not earned. */
  of(code) {
    const p = this.plan(code); if (!p) return [];
    const own = new Map(this.own().get(code) || []), soon = !!p.released && p.released > localDay();
    // foils that older sets numbered with a star (7ED 1★) are the foil of the plain number
    for (const n of [...own.keys()]) if (n.endsWith("★") && !p.all.has(n)) own.set(n.slice(0, -1), true);
    return p.list.map(({ key, need, never }) => {
      const miss = need.filter(n => !own.has(n) || never && !never.has(n) && !own.get(n));
      return { code, key, of: need.length, have: need.length - miss.length, miss, soon, done: !miss.length && !soon };
    });
  },
  /** Every badge of every set you own a card from. */
  all() { const own = this.own(); return this._all = this._all || [...own.keys()].flatMap(c => this.of(c)); },
  earned() { return this.all().filter(b => b.done).sort((a, b) => BADGE_RANK.indexOf(a.key) - BADGE_RANK.indexOf(b.key) || b.of - a.of || (a.code < b.code ? -1 : 1)); },
  /** The ones nearest to done, one per set. */
  next(n = 12) {
    const sets = new Set();
    return this.all().filter(b => !b.done && !b.soon && b.have).sort((a, b) => b.have / b.of - a.have / a.of || a.miss.length - b.miss.length || (a.code < b.code ? -1 : a.code > b.code ? 1 : BADGE_ORDER.indexOf(a.key) - BADGE_ORDER.indexOf(b.key))).filter(b => !sets.has(b.code) && sets.add(b.code)).slice(0, n);
  },
};
/** Data here yet? Asks for it if not, then draws the page again. */
function badgesReady() {
  if (Badges.data) return true;
  if (!Badges._busy) Badges.load().then(d => { if (d && ["home", "collection", "badges", "set", "search", "settings", "friends"].includes(route.v) && !document.activeElement?.matches("input,textarea,select") && !$("#sheet")) redraw(); });
  return false;
}

const badgeSet = code => (SETS_LIST || []).find(s => s.code === code)?.name || Store.rows("items").find(i => (i.set_code || "").toUpperCase() === code)?.set_name || code;
const badgeCount = b => b.soon ? "Not out yet" : b.done ? "Complete" : `${b.have.toLocaleString()} of ${b.of.toLocaleString()}`;
const medal = b => `<span class="medal m-${b.key} ${b.done ? "won" : ""}">${setIcon(b.code)}</span>`;
const badgeTip = b => `${badgeWhat(b)}: ${b.soon ? "this set isn't out yet" : b.done ? "complete" : `${b.have} of ${b.of}, ${b.miss.length} to go`}`;
/** One badge as a tile. set: name the set too (pages that mix sets). */
const badgeTile = (b, { set = false, on = false, click = `badgeOpen('${b.code}','${b.key}')` } = {}) => `<button class="bdg ${b.done ? "won" : ""} ${on ? "on" : ""}" onclick="${esc(click)}" title="${esc((set ? badgeSet(b.code) + ". " : "") + badgeTip(b))}">${medal(b)}
    ${set ? `<b>${esc(badgeSet(b.code))}</b>` : ""}<span class="bn">${esc(badgeName(b))}</span><span class="bc">${badgeCount(b)}</span>${b.done || b.soon ? "" : `<span class="pbar"><i style="width:${setPct(b.have, b.of)}%"></i></span>`}</button>`;
/** From a page of badges: the set's page, showing what that badge still needs. */
function badgeOpen(code, key) { BADGE_WANT = { code, key }; go("set", code); }
let BADGE_WANT = null;
/** On a set's page: tap a badge to see only the cards it still needs, tap again for all of them. */
function badgePick(key) { SV.badge = SV.badge === key ? null : key; redraw(); }
const badgeRow = code => {
  if (BADGE_WANT?.code === code) { SV.badge = BADGE_WANT.key; } BADGE_WANT = null;
  if (Sync.partial() || !badgesReady()) return "";
  const bs = Badges.of(code); if (!bs.length) return "";
  const on = bs.find(b => b.key === SV.badge);
  return `<div class="section">Badges<span class="grow"></span><button class="btn text" onclick="go('badges')">All my badges</button></div><div class="bdgs slide">${bs.map(b => badgeTile(b, { on: b === on, click: `badgePick('${b.key}')` })).join("")}</div>
    ${on ? `<div class="count">${on.done ? `<span class="warn">${esc(badgeName(on))} is complete.</span>` : `Showing the ${on.miss.length.toLocaleString()} card${on.miss.length === 1 ? "" : "s"} you still need for ${esc(badgeName(on))}${on.key.endsWith("f") ? " (in foil, where it comes in foil)" : ""}`} <button class="btn text" onclick="badgePick('${on.key}')">Show all cards</button></div>` : ""}`;
};
/** The set page's cards, cut down to what the picked badge still needs. */
function badgeFilter(code, list) {
  const b = SV.badge && !Sync.partial() && Badges.data && Badges.of(code).find(x => x.key === SV.badge); if (!b || b.done) return list;
  const miss = new Set(b.miss); return list.filter(c => miss.has(String(c.number).toLowerCase()));
}
/** The badges a set has already earned, small, for lists of sets. */
const badgeMini = code => Sync.partial() || !Badges.data || !Badges.own().has(code) ? "" : Badges.of(code).filter(b => b.done).map(b => `<span title="${esc(badgeTip(b))}">${medal(b)}</span>`).join("");

/** #badge/LTR~mainf: a badge clicked on the Windows app's own Home page. */
V.badge = () => `<div class="empty"><span class="spinner"></span></div>`;
V.badge.after = arg => { const [code, key] = (arg || "").split("~"); BADGE_WANT = { code, key }; go("set", code, false); };

/** Home (and the Library in the Windows app, which has its own Home): what you've earned, else what's nearest. */
function badgeHome() {
  if (Sync.partial() || !Store.data.items.size || !badgesReady()) return "";
  const won = Badges.earned(), xs = [...won.slice(0, 12), ...Badges.next(won.length ? 4 : 8)]; if (!xs.length) return "";
  return `<div class="row" style="margin-top:8px"><div class="hd grow">Badges <span class="muted small">${won.length ? `${won.length.toLocaleString()} earned` : "closest to finishing"}</span></div><button class="btn text" onclick="go('badges')">All</button></div>
    <div class="hscroll">${xs.map(b => badgeTile(b, { set: true })).join("")}</div>`;
}
V.badges = () => {
  if (Sync.partial()) return `<div class="empty">${partialNote().replace('class="row"', 'class="row center"')}</div>`;
  if (!badgesReady()) return `<div class="empty">${navigator.onLine === false ? "Badges need a connection the first time." : `<span class="spinner"></span>`}</div>`;
  if (!SETS_LIST) Cards.sets().then(s => { SETS_LIST = s; if (route.v === "badges") redraw(); }).catch(() => {});
  const won = Badges.earned(), next = Badges.next(24);
  return `<div class="hd">Earned <span class="muted small">${won.length.toLocaleString()}</span></div>
    ${won.length ? `<div class="bdgs">${won.map(b => badgeTile(b, { set: true })).join("")}</div>` : `<p class="muted">None yet. Finish part of a set and its badge lights up here.</p>`}
    ${next.length ? `<div class="hd">Closest to finishing</div><div class="bdgs">${next.map(b => badgeTile(b, { set: true })).join("")}</div>` : ""}
    <div class="hd">What you can earn</div><div class="card-s bkey">${BADGE_ORDER.map(k => `<div class="row"><span class="medal won m-${k}">${icon("star")}</span><div class="grow"><b>${BADGES[k][0]}</b><div class="muted small">${BADGES[k][1]}${k === "serial" ? ". The rarest badge there is; no other badge ever needs a serialized card" : k.endsWith("f") ? ". Cards never printed in foil count in normal" : ""}.</div></div></div>`).join("")}
      <p class="muted small" style="margin:12px 0 0">Every set has the badges its cards allow. Only the exact printing counts, in any language. Badges follow your collection: sell a card and the badge goes dark until you replace it.</p></div>`;
};
TITLES.badges = "Badges";

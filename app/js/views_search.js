/* Search, modeled on ManaBox: a pill search bar with live results as you type, Cards | Sets tabs, and a filter page
   (language, sort, group printings, legalities, colors, number of colors, type line, oracle text, mana cost, sets,
   rarity, price, stats, finishes, artist, layout, miscellaneous) with a search FAB. Filters turn into Scryfall syntax
   online, or SQL on the phone's offline catalog. Saved filters can be loaded again. Set pages list a set's cards. */
"use strict";

let SR = { q: "", tab: "cards", res: null, busy: false, view: "grid", showRes: false, seq: 0, setq: "", open: {} };
const FS_DEFAULT = () => ({ lang: "en", sort: "name", dir: "asc", unique: true, legalOnly: false, legal: [], moreFmt: false, cmode: "=", ident: false,
  colors: [], ncol: [0, 5], adv: "", advOpen: false, added: [], join: {}, pend: {}, op: { price: "=", stat: "=" }, stat: "mv", setop: "=" });
let FS = FS_DEFAULT(), SEARCH_FS = FS;
/** The filter page edits FS: the card search's filters, or the collection's while you're on "Filter collection". */
function setFS(x) { FS = x; if (route.v === "cfilter") IB.fs = x; else if (route.v === "dsearch") DV.fs = x; else SEARCH_FS = x; }
const LANGS = [["en", "English"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["it", "Italian"], ["pt", "Portuguese"], ["ja", "Japanese"], ["ko", "Korean"], ["ru", "Russian"], ["zhs", "Chinese (Simplified)"], ["zht", "Chinese (Traditional)"], ["any", "Any language"]];
const SORTS_S = [["name", "Name"], ["usd", "Price"], ["cmc", "Mana value"], ["released", "Release date"], ["rarity", "Rarity"], ["set", "Set number"]];
const FMTS_MAIN = ["standard", "pioneer", "modern", "legacy", "vintage", "commander", "oathbreaker", "brawl", "timeless", "historic", "pauper"];
const FMTS_MORE = ["alchemy", "explorer", "penny", "duel", "oldschool", "premodern", "predh", "paupercommander", "standardbrawl", "gladiator", "future"];
const cap = s => s[0].toUpperCase() + s.slice(1);
const RARITY = [["common", "Common", "#ffffff"], ["uncommon", "Uncommon", "#6fa7c8"], ["rare", "Rare", "#c9a85a"], ["mythic", "Mythic", "#e0662d"], ["special", "Special", "#a64ed8"], ["bonus", "Bonus", "#c8202b"]];
const star = c => `<svg class="i" viewBox="0 0 24 24" style="color:${c}"><path d="${IC.star}"/></svg>`;
const OPS2 = [["=", "="], ["<", "<"], [">", ">"], ["<=", "≤"], [">=", "≥"], ["!=", "≠"]];
const STATS = [["mv", "Mana value"], ["pow", "Power"], ["tou", "Toughness"], ["loy", "Loyalty"]];
const LAYOUTS = [["normal", "Normal"], ["transform", "Transform"], ["modal_dfc", "Modal double-faced"], ["split", "Split"], ["flip", "Flip"], ["adventure", "Adventure"], ["saga", "Saga"], ["class", "Class"], ["meld", "Meld"], ["leveler", "Leveler"], ["prepare", "Prepare"], ["case", "Case"], ["mutate", "Mutate"], ["prototype", "Prototype"], ["token", "Token"], ["emblem", "Emblem"]];
const MISC = [["reserved", "Reserved list"], ["gamechanger", "Game Changer"], ["commander", "Can be your commander"], ["dfc", "Double-faced"], ["promo", "Promo"], ["token", "Token"]];
const COLOR_MODES = [["=", "Exactly these"], ["<=", "At most these"], [">=", "Including these"], ["cmd", "Commander colors"]];

/** Is anything on this filter page set? Typed but not added yet counts too, and so do the collection's own filters. */
const anyFilters = () => { const d = FS_DEFAULT(), on = k => JSON.stringify(FS[k]) !== JSON.stringify(d[k]);
  return ["lang", "legalOnly", "legal", "colors", "ncol", "added"].some(on) || !!FS.adv.trim() || Object.values(FS.pend || {}).some(v => v.trim()) || (route.v === "cfilter" && JSON.stringify(IB.f) !== JSON.stringify(IF_DEFAULT())); };
/** Back to no filters. The sort and "Group printings" stay: they aren't filters. */
function clearFilters() {
  const { sort, dir, unique } = FS; setFS({ ...FS_DEFAULT(), sort, dir, unique }); SR.res = null; if (route.v === "cfilter") IB.f = IF_DEFAULT();
  document.querySelectorAll("main input").forEach(i => { if (i.id !== "sq" && !/^(range|checkbox)$/.test(i.type)) i.value = ""; });      // redraw puts back what was in the box you were typing in
}
/** Next to Apply, there as soon as something is set. */
const clearFab = () => `<button class="fab wide clear" id="fclear" onclick="clearFilters();redraw()" title="Remove every filter" ${anyFilters() ? "" : "hidden"}>${icon("close")} Clear filters</button>`;
document.addEventListener("input", () => setTimeout(() => { const b = $("#fclear"); if (b) b.hidden = !anyFilters(); }, 0));
/** The whole filter page as one Scryfall query. */
function searchQuery(F = FS, text = SR.q) {
  const FS = F; const p = [];
  if ((text || "").trim()) p.push(text.trim());
  if (FS.adv.trim()) p.push(FS.adv.trim());
  if (FS.lang !== "en") p.push(`lang:${FS.lang}`);
  if (FS.legalOnly) p.push("is:legal");
  for (const f of FS.legal) p.push(`f:${f}`);
  if (FS.colors.length) { const key = FS.ident || FS.cmode === "cmd" ? "id" : "c", op = FS.cmode === "cmd" ? "<=" : FS.cmode; const cs = FS.colors.filter(c => c !== "C"); p.push(cs.length ? `${key}${op}${cs.join("").toLowerCase()}` : `${key}=c`); }      // colorless
  const [lo, hi] = FS.ncol; if (lo === hi) p.push(`c=${lo}`); else { if (lo > 0) p.push(`c>=${lo}`); if (hi < 5) p.push(`c<=${hi}`); }
  const tags = tagQuery(FS); if (tags) p.push(tags);
  return p.join(" ");
}
function addFilter(sec, label, q) { tagPut(sec, label, q); redraw(); }

V.search = () => {
  if (FS !== SEARCH_FS) FS = SEARCH_FS; if (typeof DSR !== "undefined" && SR === DSR && MAIN_SR) SR = MAIN_SR;
  const sets = SR.tab === "sets", val = sets ? SR.setq : SR.q, res = !sets && showingResults();
  const bar = `<div class="sticky"><div class="sbar"><div class="searchbar">${icon("search")}<input id="sq" placeholder="${sets ? "Search sets" : "Search cards"}" value="${esc(val)}" autocomplete="off" enterkeyhint="search">
        ${val ? `<button class="ib" onclick="${sets ? "$('#sq').value=SR.setq='';redraw()" : "clearName()"}" title="Clear the search">${icon("close")}</button>` : ""}</div>
        ${sets ? "" : filterBtn()}${res ? `<button class="ib" onclick="SR.view=SR.view==='grid'?'list':'grid';redraw()" title="${SR.view === "grid" ? "Show as a list" : "Show as a grid"}">${icon(SR.view === "grid" ? "list" : "grid")}</button>` : ""}</div>
      <div class="tabbar"><button class="${!sets ? "on" : ""}" onclick="SR.tab='cards';redraw()">${icon("decks")} Cards</button><button class="${sets ? "on" : ""}" onclick="SR.tab='sets';redraw()">${icon("box")} Sets</button></div></div>`;
  if (sets) return bar + setsTab() + `<div class="fabs"><button class="fab" onclick="$('#sq').focus()" title="Back to the search box">${icon("search")}</button></div>`;
  return bar + (res ? resultsBlock() : filterPage()) + searchFabs();
};
V.search.after = () => {
  const i = $("#sq"), T = V.search;                                      // one timer for the page: drawing it again makes a new box while the old one's timer runs
  i.oninput = () => { clearTimeout(T.t); if (SR.tab === "sets") { SR.setq = i.value; T.t = setTimeout(redraw, 150); return; } SR.q = i.value; SR.seq++; T.t = setTimeout(() => { if (!showingResults() && !pendAll()) return; if (SR.q.trim()) SR.filt = false; if (SR.q.trim() || (SR.showRes && !SR.filt)) runSearch(); else { SR.res = null; redraw(); } }, typeWait()); };
  i.onkeydown = e => { if (e.key === "Enter") { clearTimeout(T.t); i.blur(); if (SR.tab !== "sets") applyFilters(); } };
  if (SR.tab === "sets" && !SETS_LIST) Cards.sets().then(s => { SETS_LIST = s; redraw(); });
  fsWire();
};
function fsWire() { const r = $(".range2"); if (r) r.querySelectorAll("input").forEach(x => x.oninput = () => { const [a, b] = [...r.querySelectorAll("input")].map(y => +y.value); FS.ncol = [Math.min(a, b), Math.max(a, b)]; ncolPaint(); }); ncolPaint(); }
function resultsBlock() {
  const r = SR.res, fl = searchChips();
  if (!r) return fl + `<div class="empty"><span class="spinner"></span></div>`;
  const head = `<div class="row rhead"><div class="count grow">${SR.busy ? `<span class="spinner" style="width:16px;height:16px;border-width:2px"></span> ` : ""}${r.length}${SR.cut ? "+" : ""} card${r.length === 1 ? "" : "s"}</div>${r.length && !plainText(SR.q.trim()) ? sortChip() : ""}</div>` + (SR.close && r.length ? closeNote(SR.close) : "") + (r.length && SR.view === "grid" ? ownKey() : "");
  if (!r.length && SR.lost) return fl + LOST.html("runSearch()");
  if (SR.lost) return fl + LOST.note(SR.q) + resCards(r);
  if (!r.length) return fl + noneFound();
  return fl + head + resCards(r) + moreBtn();
}
/** Sorting right from the results. Not shown for a typed name: there the best match always comes first. */
const sortChip = () => `<button class="chip" onclick="fsSort()" title="Sort the results by">${icon(FS.dir === "asc" ? "up" : "down", "s")} ${SORTS_S.find(s => s[0] === FS.sort)[1]}</button>`;
/** No results: is it the name, or the filters? */
function noneFound() {
  const clear = `<div class="row center" style="margin-top:16px;gap:10px"><button class="btn tonal" onclick="toggleFilters()">Change filters</button><button class="btn outline" onclick="clearFilters();runSearch()">Clear filters</button></div>`;
  return `<div class="empty">${icon("search")}${SR.misfit ? `There are cards named "${esc(SR.misfit)}", but none of them fit your filters.` : anyFilters() ? "No cards fit your filters." : "No cards found."}${anyFilters() ? clear : ""}</div>`;
}
function resCards(r) {
  return (SR.view === "grid" ? `<div class="grid">${r.map(c => cardTile(c, { own: true })).join("")}</div>`
    : `<div class="list plain">${r.map(c => resultRow(c)).join("")}</div>`);
}
/** ManaBox list row: image with price, name, type, mana cost on the right, oracle text in a box. */
function resultRow(c) {
  const pr = Cards.price(c);
  return `<div class="dline res" onclick="go('card','${c.id}')">
      <div class="rimg"><div class="gc"><div class="img" style="background-image:url('${esc(c.image)}')">${pr != null ? `<span class="badge p" style="height:26px;font-size:15px">${moneyK(pr)}</span>` : ""}</div></div><div style="margin-top:4px">${setIcon(c.setCode)}</div></div>
      <div class="grow"><div class="row"><div class="grow" style="font-size:18px">${esc(c.name)}</div><div style="flex:none">${mana(c.manaCost)}</div></div>
        ${altTag(c)}<div class="muted">${esc(c.typeLine)}</div><div style="margin-top:6px">${ownMark(c)}</div>${c.oracleText ? `<div class="otext" style="margin-top:8px;font-size:15px">${mana(c.oracleText)}</div>` : ""}</div></div>`;
}
/** Copies owned of each exact printing, by set and number: "LTR|293" -> copies. Any language or finish counts. */
const printKey = (set, num) => `${(set || "").toUpperCase()}|${String(num ?? "").toLowerCase()}`;
function ownedPrints() {
  const m = new Map();
  for (const i of Store.rows("items")) if (!isWant(i)) { const k = printKey(i.set_code, i.number); m.set(k, (m.get(k) || 0) + i.qty); }
  return m;
}
/** Set code -> how many different printings of it are owned. */
function ownedBySet() {
  const m = new Map();
  for (const k of ownedPrints().keys()) { const s = k.slice(0, k.indexOf("|")); m.set(s, (m.get(s) || 0) + 1); }
  return m;
}
/** Set completion: 100% only when it's really complete, and never 0% once there's a card. */
const setPct = (n, of) => !of || !n ? 0 : n >= of ? 100 : Math.max(1, Math.min(99, Math.round(n / of * 100)));
const pctText = (n, of) => (n && of && n / of < 0.01 ? "<1" : setPct(n, of)) + "%";
const SEARCH_PAGE = 175;
/** more: the next 175 of the search on screen. */
async function runSearch(more = false) {
  const q = searchQuery(); if (!q) { SR.res = null; SR.showRes = false; redraw(); return; }
  const limit = SR.limit = more === true ? (SR.limit || SEARCH_PAGE) + SEARCH_PAGE : SEARCH_PAGE;
  const seq = ++SR.seq, sr0 = SR, live = () => seq === sr0.seq; SR.busy = true; if (!SR.res || more === true) redraw();
  let res = [], lost = false, close = false, misfit = false;
  const F = { ...FS }, opts = { unique: F.unique, sort: F.sort, dir: F.dir, live };
  try { res = await Cards.search(q, { ...opts, limit }); } catch { lost = true; }
  if (seq !== SR.seq) return;
  const cut = res.length >= limit, txt = (SR.q || "").trim();
  if (plainText(txt)) {                                                 // best match first, whatever the sort: it orders equal matches
    const rest = searchQuery(F, "");
    res = await bestMatches(txt, res, { rest, cut, fits: () => !rest, opts }); if (seq !== SR.seq) return;
    if (!res.length && !lost) {
      misfit = !!rest && (await Cards.names().catch(() => [])).some(n => nameHas(n, txt)); if (seq !== SR.seq) return;      // spelled right, but the filters leave them all out
      if (!misfit) { res = await closeCards(txt, rest, opts); if (seq !== SR.seq) return; close = res.length > 0; }
    }
  }
  SR.lost = lost && !res.length; const at = route.v, sr = SR; LOST.is(SR.lost, () => { if (SR === sr && seq === SR.seq && route.v === at) runSearch(); });
  if (!SR.lost || !SR.res?.length) { SR.close = close ? txt : ""; SR.misfit = misfit ? txt : ""; SR.cut = cut; SR.res = res; } SR.busy = false;      // couldn't look it up: what was on screen stays
  redraw();
}
/** Are results showing, or the filter page? SR.filt: the filter page was asked for, also with a name typed. */
const showingResults = () => !SR.filt && !!(SR.showRes || SR.q.trim());
/** The filter button: open the filters for what's typed, or go back to the results. */
function toggleFilters() { if (SR.filt) return applyFilters(); SR.filt = true; redraw(); window.scrollTo(0, 0); }
function applyFilters() {
  if (!pendAll()) return redraw();
  if (!searchQuery()) return toast("Pick a filter or type a card name first.");
  SR.filt = false; SR.showRes = anyFilters(); SR.res = null; runSearch(); window.scrollTo(0, 0);
}
/** The phone's back button: filters -> the results behind them, filtered results -> their filters. */
function searchBack() { const res = SR.filt && (SR.q.trim() || SR.showRes); SR.filt = false; if (!res) { SR.showRes = false; SR.res = null; } redraw(); window.scrollTo(0, 0); }
/** The X in the search box. With filters on, the results stay: everything that fits them. */
function clearName() {
  const i = $("#sq"); if (i) i.value = ""; clearTimeout(V.search.t); SR.seq++; SR.q = ""; SR.busy = false;
  if (!SR.filt && anyFilters()) { SR.showRes = true; runSearch(); } else { SR.res = null; SR.showRes = false; redraw(); }
}
const filterBtn = () => SR.q.trim() || SR.showRes ? `<button class="ib ${anyFilters() ? "on" : ""}" onclick="toggleFilters()" title="${SR.filt ? "Back to the results" : "Filter by color, type, price…"}">${icon("filter")}</button>` : "";
const searchFabs = () => `<div class="fabs">${showingResults() ? `<button class="fab" onclick="window.scrollTo(0,0);$('#sq').focus()" title="Back to the search box">${icon("search")}</button>` : `${clearFab()}<button class="fab wide" onclick="applyFilters()">${icon("check")} Apply filters</button>`}</div>`;
const moreBtn = () => SR.cut && SR.res?.length ? `<div class="row center" style="margin:16px 0">${SR.busy ? `<span class="spinner"></span>` : `<button class="btn tonal" onclick="runSearch(true)">Show more</button>`}</div>` : "";

/** What's set on a filter page, as [words, how to take it off], for the chips above the results. */
function filterWords(F) {
  if (!F) return []; const d = FS_DEFAULT(), [lo, hi] = F.ncol;
  return [...(F.lang !== "en" ? [[LANGS.find(l => l[0] === F.lang)?.[1] || F.lang, () => F.lang = "en"]] : []),
    ...(F.legalOnly ? [["Legal cards only", () => F.legalOnly = false]] : []),
    ...F.legal.map(f => [cap(f), () => F.legal = F.legal.filter(x => x !== f)]),
    ...(F.colors.length ? [[`${COLOR_MODES.find(m => m[0] === F.cmode)[1]} ${F.colors.join("")}${F.ident && F.cmode !== "cmd" ? " (identity)" : ""}`, () => { F.colors = []; F.autoColors = false; }]] : []),
    ...(lo > 0 || hi < 5 ? [[lo === hi ? `${lo} color${lo === 1 ? "" : "s"}` : `${lo} to ${hi} colors`, () => F.ncol = d.ncol]] : []),
    ...(F.adv.trim() ? [[F.adv.trim(), () => F.adv = ""]] : []),
    ...[...tagGroups(F)].map(([, tags], i) => [tagWords(F)[i], () => F.added = F.added.filter(t => !tags.includes(t))])];
}
const chipRow = (words, drop, clear) => words.length ? `<div class="chips fchips">${words.map(([l], i) => `<button class="chip on" onclick="${drop}(${i})" title="Take this filter off">${esc(l)} <span class="x">✕</span></button>`).join("")}<button class="chip" onclick="${clear}">Clear filters</button></div>` : "";
const searchChips = () => chipRow(filterWords(FS), "chipOff", "clearFilters();runSearch()");
function chipOff(i) { filterWords(FS)[i]?.[1](); SR.showRes = anyFilters(); runSearch(); }

// ------------------------------------------------------------------------------------------------ the filter page
function filterPage(coll = false) {
  const opPill = k => `<button class="opbtn" onclick="fsOp('${k}')" title="Equal, less than, more than…">${OPS2.find(o => o[0] === FS.op[k])[1]}</button>`;
  const fmt = f => `<button class="${FS.legal.includes(f) ? "on" : ""}" onclick="fsToggle(FS.legal,'${f}')">${cap(f.replace("paupercommander", "pauper EDH").replace("standardbrawl", "std. brawl"))}</button>`;
  return `${coll ? "" : `<div class="row srow">${dropBtn(LANGS.find(l => l[0] === FS.lang)[1], "fsLang()", { icon: icon("globe"), tip: "Card language" })}
      ${dropBtn(SORTS_S.find(s => s[0] === FS.sort)[1], "fsSort()", { icon: icon(FS.dir === "asc" ? "up" : "down"), tip: "Sort the results by" })}<span class="grow"></span><button class="ib" onclick="syntaxHelp()" title="Search shortcuts you can type">${icon("book")}</button></div>
    <div class="togrow"><span>Group printings</span>${sw(FS.unique, "FS.unique=!FS.unique;redraw()")}</div>
    <div class="togrow"><span>Ignore not legal cards <small>(tokens, un-cards, ...)</small></span>${sw(FS.legalOnly, "FS.legalOnly=!FS.legalOnly;redraw()")}</div>`}
    <div class="row" style="margin-top:22px"><div class="hd teal grow" style="margin:0">Filters</div><button class="btn text" onclick="loadFilters()">${icon("filter")} Load</button></div>
    <div style="margin:18px 0 0 20px"><button class="btn text" style="font-size:18px" onclick="FS.advOpen=!FS.advOpen;redraw()">${icon(FS.advOpen ? "remove" : "add")} Advanced</button></div>
    ${FS.advOpen ? `<div class="flt"><input id="f_adv" placeholder="Scryfall syntax, e.g. o:&quot;draw a card&quot; pow>=4 -t:legendary" value="${esc(FS.adv)}" oninput="FS.adv=this.value"><div class="hint">Anything Scryfall understands. Combined with the filters below.</div></div>` : ""}
    <div class="flt"><div class="lbl">Legalities</div><div class="legal-grid">${FMTS_MAIN.map(fmt).join("")}<button class="more" onclick="FS.moreFmt=!FS.moreFmt;redraw()">${FS.moreFmt ? "▴ Less" : "▾ More"}</button>${FS.moreFmt ? FMTS_MORE.map(fmt).join("") : ""}</div></div>
    <div class="flt"><div class="lbl">Colors</div><div class="row" style="gap:20px">${dropBtn(COLOR_MODES.find(m => m[0] === FS.cmode)[1], "fsColorMode()")}
        <label class="row" style="font-size:18px;gap:14px">Color identity: ${cb(FS.ident, "FS.ident=!FS.ident;redraw()")}</label></div>
      <div class="pips6">${["W", "U", "B", "R", "G", "C"].map(k => `<button class="${FS.colors.includes(k) ? "on" : ""}" onclick="fsColor('${k}')" title="${COLOR_NAMES[k][0]}"><i class="ms ms-${k.toLowerCase()} ms-cost"></i></button>`).join("")}</div></div>
    <div class="flt" style="margin-top:8px"><div class="lbl">Number of colors</div><div class="rangewrap"><b>0</b><div class="range2 grow" style="margin:0 10px"><div class="track"></div><div class="fill"></div>
        <input type="range" min="0" max="5" step="1" value="${FS.ncol[0]}"><input type="range" min="0" max="5" step="1" value="${FS.ncol[1]}"></div><b>5</b></div>
      <div class="hint center" id="ncolhint" style="text-align:center"></div></div>
    <div class="flt"><div class="lbl">Type line</div>${tagSug("type", "f_t", "Legendary, Creature, Angel")}${tagList("type")}</div>
    <div class="flt"><div class="lbl">Oracle text</div><div class="line"><div class="plus-in">${pendBox("oracle", "f_o", "Draw a card, Flying")}<button class="pb" onclick="manaPad('f_o')" title="Insert a mana or tap symbol">${icon("add")}</button></div>${pendBtn("oracle")}</div>${tagList("oracle")}</div>
    <div class="flt"><div class="lbl">Mana cost</div><div class="line"><div class="plus-in">${pendBox("mana", "f_m", "2{G}{W}")}<button class="pb" onclick="manaPad('f_m')" title="Insert a mana symbol">${icon("add")}</button></div>${pendBtn("mana")}</div>${tagList("mana")}</div>
    <div class="flt"><div class="lbl">Sets</div><div class="line" style="align-items:flex-start">${dropBtn((SET_OPS.find(o => o[0] === FS.setop) || SET_OPS[0])[2], "void fsSetOp()", { tip: "Only these sets, or every set but these" })}<div class="grow">${setSug()}<div class="hint">${(SET_OPS.find(o => o[0] === FS.setop) || SET_OPS[0])[3]}</div></div></div>${tagList("set")}</div>
    <div class="flt"><div class="lbl">Rarity</div><div class="line">${pickAdd("rarity")}</div>${tagList("rarity")}</div>
    <div class="flt"><div class="lbl">Price</div><div class="line">${opPill("price")}${pendBox("price", "f_p", "from 0 to ∞", 'class="grow" inputmode="decimal"')}${pendBtn("price")}</div>${tagList("price")}</div>
    <div class="flt"><div class="lbl">Stats <small>(Power, Toughness...)</small></div>${dropBtn(STATS.find(s => s[0] === FS.stat)[1], "fsStat()")}
      <div class="line" style="margin-top:14px">${opPill("stat")}${pendBox("stat", "f_sv", "from 0 to ∞", 'class="grow" inputmode="decimal"')}${pendBtn("stat")}</div>${tagList("stat")}</div>
    <div class="flt"><div class="lbl">Available finishes</div><div class="line">${pickAdd("finish")}</div>${tagList("finish")}</div>
    <div class="flt"><div class="lbl">Artist</div><div class="line">${pendBox("artist", "f_a", "Artist", 'class="grow"')}${pendBtn("artist")}</div>${tagList("artist")}</div>
    <div class="flt"><div class="lbl">Layout</div><div class="line">${pickAdd("layout")}</div>${tagList("layout")}</div>
    <div class="flt"><div class="lbl">Miscellaneous</div><div class="line">${pickAdd("misc")}</div>${tagList("misc")}</div>
    <div class="row" style="margin:26px 0 90px;gap:12px"><button class="btn outline grow" onclick="clearFilters();redraw()">${icon("trash")} Clear filters</button><button class="btn tonal grow" onclick="saveFilter()">${icon("save")} Save filter</button></div>`;
}
function ncolPaint() {
  const r = $(".range2"); if (!r) return; const [a, b] = FS.ncol;
  r.querySelector(".fill").style.left = a / 5 * 100 + "%"; r.querySelector(".fill").style.width = (b - a) / 5 * 100 + "%";
  const h = $("#ncolhint"); if (h) h.textContent = a === 0 && b === 5 ? "Any combination of colors" : a === b ? `Exactly ${a} color${a === 1 ? "" : "s"}` : `${a} to ${b} colors`;
}
/** Colorless goes alone: a card can't be white and colorless. */
function fsColor(k) { const on = FS.colors.includes(k); FS.colors = on ? FS.colors.filter(c => c !== k) : k === "C" ? ["C"] : [...FS.colors.filter(c => c !== "C"), k]; FS.autoColors = false; redraw(); }
function fsToggle(arr, v) { const i = arr.indexOf(v); i >= 0 ? arr.splice(i, 1) : arr.push(v); redraw(); }
async function fsLang() { const v = await pick("Language", LANGS, FS.lang); if (v) { FS.lang = v; redraw(); } }
async function fsSort() {
  const v = await pick("Sort by", [["__dir", FS.dir === "asc" ? "Ascending ↑ (tap for descending)" : "Descending ↓ (tap for ascending)", icon(FS.dir === "asc" ? "up" : "down")], ...SORTS_S], FS.sort);
  if (!v) return; if (v === "__dir") FS.dir = FS.dir === "asc" ? "desc" : "asc"; else { FS.sort = v; FS.dir = v === "usd" || v === "released" ? "desc" : "asc"; } if (route.v !== "cfilter" && showingResults()) runSearch(); else redraw();
}
async function fsColorMode() { const v = await pick("Colors", COLOR_MODES, FS.cmode); if (v) { FS.cmode = v; redraw(); } }
async function fsStat() { const v = await pick("Stats", STATS, FS.stat); if (v) { FS.stat = v; redraw(); } }
async function fsOp(k) { const v = await pick("Compare", OPS2.map(([o, l]) => [o, { "=": "Equal to (or a range: 2-5)", "<": "Less than", ">": "More than", "<=": "At most", ">=": "At least", "!=": "Not equal to" }[o]]), FS.op[k]); if (v) { FS.op[k] = v; redraw(); } }
/** "5", "2-10", "10+" or ">=4" with the chosen comparison. false when it isn't a number. */
function rangeFilter(sec, key, label, v, op, fmt = x => x) {
  v = v.trim().replace(/[$\s]|,(?=\d{3})/g, "").replace(/≤/g, "<=").replace(/≥/g, ">="); const N = "(\\d+(?:\\.\\d+)?|\\.\\d+)";
  const typed = v.match(/^(<=|>=|!=|<|>|=)(.*)$/); if (typed) [, op, v] = typed;
  const m = v.match(new RegExp(`^${N}(?:-|–|to)${N}$`, "i"));
  if (m) { const [a, b] = [m[1], m[2]].sort((x, y) => x - y); tagPut(sec, `${label} ${fmt(a)}–${fmt(b)}`, `${key}>=${a} ${key}<=${b}`, op === "!="); return true; }
  const n = v.replace(/\+$/, ""), o = v.endsWith("+") ? ">=" : op;
  if (!new RegExp(`^${N}$`).test(n)) { toast(`${label}: type a number, like 5, 2-10 or 10+.`); return false; }
  tagPut(sec, `${label} ${OPS2.find(x => x[0] === o)[1]} ${fmt(n)}`, `${key}${o}${n}`); return true;
}
/** Filters with a fixed list of values: picking one adds it. */
const PICK_ADD = {
  rarity: ["Add a rarity", () => RARITY.map(([k, l, c]) => [`r:${k}`, l, star(c)])], finish: ["Add a finish", () => FINISHES.map(([k, l]) => [`is:${k}`, l])],
  layout: ["Add a layout", () => LAYOUTS.map(([k, l]) => [`layout:${k}`, l])], misc: ["Add one of these", () => MISC.map(([k, l]) => [`is:${k}`, l])] };
const pickAdd = sec => dropBtn(PICK_ADD[sec][0], `fsAdd('${sec}')`);
async function fsAdd(sec) {
  const [title, list] = PICK_ADD[sec], items = list(), have = q => FS.added.some(t => t.sec === sec && t.q === q);
  const q = await pick(title, items.map(([q, l, ic]) => [q, l + (have(q) ? ` <small class="muted">added</small>` : ""), ic]), ""); if (q) addFilter(sec, items.find(x => x[0] === q)[1], q);
}
// saved filters (kept on this device)
const savedFilters = () => { try { return JSON.parse(localStorage.getItem("savedFilters") || "[]"); } catch { return []; } };
function keepFilters(all) { try { localStorage.setItem("savedFilters", JSON.stringify(all)); return true; } catch { toast("Couldn't save on this device."); return false; } }
async function saveFilter() {
  if (!pendAll()) return; redraw(); if (!anyFilters()) return toast("Nothing to save yet: pick some filters first.");
  const n = (await ask("Save these filters as", "", "e.g. Cheap green ramp"))?.trim(); if (!n) return;
  const all = savedFilters().filter(f => f.name !== n); all.push({ name: n, fs: { ...FS, advOpen: false }, ...(route.v === "cfilter" ? { own: IB.f } : {}) });
  if (keepFilters(all)) toast("Saved. Load brings them back.");
}
function loadFilters() {
  if (!savedFilters().length) return toast("No saved filters yet: set some up, then Save filter.");
  const body = () => `<div class="shead">Load filters</div><div class="pick" style="padding:8px 0">${savedFilters().map((f, i) => `<div class="pi" data-load="${i}">${icon("filter")}<span class="grow">${esc(f.name)}</span><button class="ib" data-del="${i}" title="Delete ${esc(f.name)}">${icon("trash", "s")}</button></div>`).join("")}</div>`;
  const d = sheet(body(), e => {
    const del = e.target.closest("[data-del]"), load = e.target.closest("[data-load]");
    if (del) { const all = savedFilters(), [f] = all.splice(+del.dataset.del, 1); keepFilters(all); toast(`Deleted "${f.name}".`); if (all.length) d.querySelector(".box").innerHTML = body(); else closeSheet(); return; }
    if (load) { closeSheet(); useSaved(savedFilters()[+load.dataset.load]); }
  });
}
function useSaved(f) {
  const coll = route.v === "cfilter", F = oldFilters(f.fs);
  if (coll) { F.lang = "en"; F.legalOnly = false; if (f.own) IB.f = { ...IF_DEFAULT(), ...structuredClone(f.own) }; } else F.added = F.added.filter(t => t.sec !== "mytag");      // what this page has no switch for stays out
  setFS(F); redraw();
}
function syntaxHelp() {
  sheet(`<div class="shead">Search syntax</div><div style="padding:6px 4px 10px;font-size:15.5px;line-height:1.6">Type these in the search bar, mixed with names:<br>
    <b>t:</b>dragon · <b>o:</b>"draw a card" · <b>c:</b>rg (colors) · <b>id&lt;=</b>esper · <b>mv&lt;=</b>3 · <b>pow&gt;=</b>4 · <b>r:</b>mythic · <b>s:</b>ltr · <b>usd&lt;</b>5 · <b>f:</b>commander · <b>is:</b>gamechanger · <b>a:</b>"artist"<br>
    Put <b>-</b> in front to exclude (<b>-t:legendary</b>), and quotes around phrases.</div>`);
}
let SETS_LIST = null;
function setSug() { return `<div class="sug" data-onpick="setPick">${pendBox("set", "f_s", "Set name or code", "data-setin")}<div class="drop" hidden></div></div>`; }
/** Sets that fit typed text: the exact code, then the exact name, then names starting with it. */
function setHits(text, sets = SETS_LIST || []) {
  const q = text.trim().toLowerCase(); if (!q) return []; const at = s => s.code.toLowerCase() === q ? 0 : s.name.toLowerCase() === q ? 1 : s.name.toLowerCase().startsWith(q) ? 2 : 3;
  return sets.filter(s => s.code.toLowerCase().startsWith(q) || s.name.toLowerCase().includes(q) || nameHas(s.name, q)).sort((a, b) => at(a) - at(b) || (at(a) === 2 ? a.name.length - b.name.length : 0)).slice(0, 10);      // Bloomburrow before Bloomburrow Promos
}
document.addEventListener("input", async e => {
  const inp = e.target.closest?.("[data-setin]"); if (!inp) return;
  if (!SETS_LIST) { const list = await Cards.sets().catch(() => []); SETS_LIST = SETS_LIST || (list.length ? list : null); }
  const drop = inp.parentElement.querySelector(".drop"), hits = setHits(inp.value);
  drop.innerHTML = hits.map(s => `<div data-pick="${esc(s.code)}">${setIcon(s.code)}<span>${esc(s.name)} <span class="code">(${esc(s.code)})</span></span></div>`).join("");
  drop.hidden = !hits.length;
});
/** ManaBox's set modes: [key, label, button symbol, hint]. */
const SET_OPS = [["=", "Exact print", "=", "Exact cards in the set"], ["in", "Reprint", "↺", "Cards that appeared in the set (any version)"], ["!=", "Not in the set", "≠", "Leave out this set's printings"]];
async function fsSetOp() {
  const v = await pick("Sets", SET_OPS.map(([k, l, sym, h]) => [k, `${l}<br><small class="muted">${h}</small>`, `<b style="font-size:20px;width:24px;text-align:center;display:inline-block">${sym}</b>`]), FS.setop);
  if (v) { FS.setop = v; redraw(); }
}
function setPut(code) {
  const nm = (SETS_LIST || []).find(s => s.code === code)?.name || code, c = code.toLowerCase();
  if (FS.setop === "in") tagPut("set", `Any version: ${nm}`, `in:${c}`); else tagPut("set", nm, `s:${c}`, FS.setop === "!=");
}
function setPick(code) { FS.pend.set = ""; setPut(code); redraw(); $("#f_s")?.focus(); }
/** ManaBox's symbol picker: tap symbols to type them into the field. */
function manaPad(target) {
  const syms = ["W", "U", "B", "R", "G", "C", "X", "T", "Q", "W/U", "W/B", "B/R", "B/G", "U/B", "U/R", "R/G", "R/W", "G/W", "G/U", "2/W", "2/U", "2/B", "2/R", "2/G",
    "W/P", "U/P", "B/P", "R/P", "G/P", "B/G/P", "B/R/P", "G/U/P", "G/W/P", "R/G/P", "R/W/P", "U/B/P", "U/R/P", "W/B/P", "W/U/P", "C/W", "C/U", "C/B", "C/R", "C/G", "S", "E", "TK", "P", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];
  const bg = document.createElement("div"); bg.className = "fabmenu"; bg.style.zIndex = 64;
  const pop = document.createElement("div"); pop.className = "manapop";
  pop.innerHTML = syms.map(s => `<button data-s="${s}">${mana(`{${s}}`)}<span${s.length > 3 ? ' style="font-size:13px"' : ""}>{${s}}</span></button>`).join("");
  const close = () => { pop.remove(); bg.remove(); };
  bg.onclick = close;
  pop.onclick = e => { const b = e.target.closest("[data-s]"); if (!b) return; const inp = $("#" + target); if (inp) { inp.value += `{${b.dataset.s}}`; inp.dispatchEvent(new Event("input", { bubbles: true })); } close(); };
  document.body.append(bg, pop);
}

// ------------------------------------------------------------------------------------------------ sets tab + set page
const isSpoiler = s => s.released && s.released.slice(0, 10) > new Date().toISOString().slice(0, 10);
function setRow(s, kids, kid = false, own = null) {
  const n = own?.get(s.code) || 0;
  const open = SR.open[s.code];
  return `<div class="setrow" onclick="go('set','${esc(s.code)}')"><div class="si">${s.icon && navigator.onLine !== false ? `<img src="${esc(s.icon)}" alt="" onerror="this.outerHTML='${setIcon(s.code).replace(/"/g, "&quot;")}'">` : setIcon(s.code)}</div>
      <div class="grow"><div class="nm">${esc(s.name)} <span>(${esc(s.code)})</span> <span class="minis">${badgeMini(s.code)}</span></div><div class="meta"><span>${s.n || 0} card${s.n === 1 ? "" : "s"}</span>${isSpoiler(s) ? `<span class="spoiler">SPOILER</span>` : ""}<span class="d">${usDate(s.released)}</span></div>
        ${own ? `<div class="sprog ${n && n >= s.n ? "full" : ""}"><div class="pbar"><i style="width:${setPct(n, s.n)}%"></i></div><span>${n.toLocaleString()} of ${(s.n || 0).toLocaleString()} · ${pctText(n, s.n)}</span></div>` : ""}</div>
      <div class="ex">${!kid && kids.length ? `<button class="ib" onclick="event.stopPropagation();SR.open['${esc(s.code)}']=!SR.open['${esc(s.code)}'];redraw()" title="${open ? "Hide" : "Show"} the sets that go with it">${icon(open ? "exless" : "exmore")}</button>` : ""}</div></div>
    ${!kid && open && kids.length ? `<div class="setkids">${kids.map(k => setRow(k, [], true, own)).join("")}</div>` : ""}`;
}
function setsTab() {
  if (!SETS_LIST) return `<div class="empty"><span class="spinner"></span></div>`;
  const q = SR.setq.trim().toLowerCase(), m = s => !q || s.name.toLowerCase().includes(q) || nameHas(s.name, q) || s.code.toLowerCase() === q;
  const byParent = new Map(); for (const s of SETS_LIST) if (s.parent) (byParent.get(s.parent) || byParent.set(s.parent, []).get(s.parent)).push(s);
  const codes = new Set(SETS_LIST.map(s => s.code));
  const tops = SETS_LIST.filter(s => !s.parent || !codes.has(s.parent)).filter(s => m(s) || (q && (byParent.get(s.code) || []).some(m))).slice(0, 250);
  const on = lsGet("setProg", "") === "1", own = on && !Sync.partial() ? ownedBySet() : null;
  badgesReady();
  return `<div class="togrow"><span>Badges I've earned</span><button class="btn tonal small" onclick="go('badges')">See my badges</button></div><div class="togrow"><span>Show my progress <small>(exact printings you own)</small></span>${sw(on, "setOpt('setProg')")}</div>${on && Sync.partial() ? partialNote() : ""}`
    + (tops.map(s => setRow(s, byParent.get(s.code) || [], false, own)).join("") || `<div class="empty">No sets match.</div>`);
}
/** An on/off choice for the set pages, remembered on this device. */
function setOpt(k) { try { localStorage.setItem(k, lsGet(k, "") === "1" ? "" : "1"); } catch { /* full */ } redraw(); }
let SV = { code: null, res: null, q: "", owned: false, sort: "set" };
V.set = code => {
  if (SV.code !== code) { SV = { code, res: null, q: "", owned: false, sort: "set" }; Cards.search(`s:${code.toLowerCase()}`, { unique: false, sort: "set", limit: 3000 }).then(r => { SV.res = r; if (route.v === "set") redraw(); }); }
  if (!SETS_LIST) Cards.sets().then(s => { SETS_LIST = s; if (route.v === "set") redraw(); });
  const kids = (SETS_LIST || []).filter(s => s.parent === code), me = (SETS_LIST || []).find(s => s.code === code);
  const pw = new Set((me?.name || "").toLowerCase().split(/\W+/));
  const short = n => n.split(/\s+/).filter(w => !pw.has(w.toLowerCase().replace(/\W/g, ""))).join(" ") || n;
  const owned = ownedPrints(), mine = c => owned.get(printKey(c.setCode, c.number)) || 0, gray = lsGet("setGray", "") === "1", part = Sync.partial();
  let list = SV.res || [], close = null;
  if (SV.q) { const q = SV.q.toLowerCase(), full = list; list = full.filter(c => c.name.toLowerCase().includes(q) || nameHas(c.name, q) || nameHas(altOf(c), q) || (c.typeLine || "").toLowerCase().includes(q));
    if (!list.length) { const at = closeNames(SV.q, [...new Set(full.map(c => c.name))]); if (at.length) { close = at; list = full.filter(c => at.includes(c.name)); } } }
  if (SV.owned) list = list.filter(mine);
  const badges = badgeRow(code); list = badgeFilter(code, list);
  if (SV.sort === "usd") list = [...list].sort((a, b) => (Cards.price(b) || 0) - (Cards.price(a) || 0));
  if (SV.sort === "name") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
  list = close ? [...list].sort((a, b) => close.indexOf(a.name) - close.indexOf(b.name)) : rankByName(SV.q, list);
  const all = SV.res || [], have = all.filter(mine).length;
  return `${kids.length || me?.parent ? `<div class="chips center" style="margin:6px 0 12px">${me?.parent ? `<button class="chip" onclick="go('set','${esc(me.parent)}')">${setIcon(me.parent)} Main set</button>` : ""}${kids.map(k => `<button class="chip" onclick="go('set','${esc(k.code)}')">${esc(short(k.name))}</button>`).join("")}</div>` : ""}
    <div class="sbar"><div class="searchbar">${icon("search")}<input id="svq" placeholder="Search cards" value="${esc(SV.q)}" autocomplete="off">${SV.q ? `<button class="ib" onclick="SV.q='';redraw()" title="Clear the search">${icon("close")}</button>` : ""}
      <button class="ib f" onclick="setSort()" title="Sort by number, name or price">${icon("filter")}</button></div><button class="ib sq ${SV.owned ? "on" : ""}" onclick="SV.owned=!SV.owned;redraw()" title="Only cards I own: ${SV.owned ? "on" : "off"}">${icon("inbox")}</button></div>
    <div class="togrow setgray"><span>Gray out cards I don't own</span>${sw(gray, "setOpt('setGray')")}</div>
    ${SV.res ? part ? `<div class="count">${partialNote()}</div>` : `<div class="sprog ${have && have >= all.length ? "full" : ""}"><div class="pbar"><i style="width:${setPct(have, all.length)}%"></i></div></div>
      <div class="count">${list.length === all.length ? "" : `Showing ${list.length} · `}You own ${have.toLocaleString()} of ${all.length.toLocaleString()} (${pctText(have, all.length)})</div>${badges}` : ""}
    ${SV.res ? ownKey() + `<div class="grid">${list.map(c => { const n = mine(c); return cardTile(c, { own: true, miss: gray && !part && !n }); }).join("")}</div>` : `<div class="empty"><span class="spinner"></span></div>`}`;
};
V.set.title = code => { const s = (SETS_LIST || []).find(x => x.code === code); return `${setIcon(code)} ${esc(s?.name || code)}<span class="sub">${s ? `${s.n} cards &nbsp; ${usDate(s.released)}` : ""}</span>`; };
V.set.after = () => { const i = $("#svq"); if (i) { let t; i.oninput = () => { clearTimeout(t); t = setTimeout(() => { SV.q = i.value; redraw(); }, 200); }; } };
async function setSort() { const v = await pick("Sort by", [["set", "Set number"], ["name", "Name"], ["usd", "Price"]], SV.sort); if (v) { SV.sort = v; redraw(); } }

// ------------------------------------------------------------------------------------------------ card page
let CP = { id: null, c: null, prints: null, rulings: null, tab: "versions", q: "", set: null };
let CP_LOAD = null;
const cpChip = () => setChip(CP.set?.code, CP.set?.name, `onclick="cpSet()"`, `onclick="cpSet('')"`);
/** Only one set's versions: picked from the sets this card is in. */
async function cpSet(code) {
  if (code === "") CP.set = null;
  else {
    const ps = CP.prints, sets = async () => { cpMore(); if (ps.busy) await CP_LOAD; const m = new Map(); for (const p of ps) { const s = m.get(p.setCode) || { code: p.setCode, name: p.setName || p.setCode, n: 0 }; s.n++; m.set(s.code, s); } return [...m.values()]; };
    if (!ps) return; const s = await pickSet(sets(), CP.set?.code, { count: n => `${n} version${n === 1 ? "" : "s"}` }); if (!s || CP.prints !== ps) return; CP.set = s;
  }
  const el = $("#cpset"); if (el) el.innerHTML = cpChip(); cpShow(); cpMore(true);
}
/** The Versions list, narrowed to what's typed above it. */
function cpVersions() {
  const ps = CP.prints, q = CP.q.trim(); if (!ps) return `<div class="empty"><span class="spinner"></span></div>`;
  const hits = filterPrints(q, CP.set ? ps.filter(p => p.setCode === CP.set.code) : ps), narrow = q || CP.set, more = Cards._more.has(ps);
  const row = p => `<div class="li" onclick="go('card','${p.id}')"><div class="thumb" style="background-image:url('${esc(p.image)}')"></div>
        <div class="grow"><div class="t1">${setIcon(p.setCode)} ${esc(p.setName || p.setCode)}</div><div class="t2">${esc(p.setCode)} · #${esc(p.number)} · ${esc(p.rarity)}${printLooks(p)}${p.lang && p.lang !== "en" ? " · " + esc(p.lang) : ""}</div>${ownPrint(p).here ? `<div style="margin-top:4px">${ownMark(p)}</div>` : ""}</div>
        <div class="end"><div class="price">${money(p.prices.usd)}</div>${p.prices.usd_foil ? `<div class="price f small">${money(p.prices.usd_foil)}</div>` : ""}</div><button class="ib" title="Add this printing to…" aria-label="Add this printing to…" onclick="event.stopPropagation();quickMenu(CP.prints.find(x=>x.id==='${p.id}'))">${icon("more")}</button></div>`;
  return (narrow && hits.length ? `<div class="count">Showing ${hits.length} of ${ps.length}${more ? "+" : ""} versions</div>` : "") + (hits.length ? `<div class="list vers">${hits.map(row).join("")}</div>` : "")
    + (more ? CP.lost ? `<div class="empty">Couldn't load every version. <button class="btn tonal small" onclick="cpMore()">Try again</button></div>` : narrow ? `<div class="empty"><span class="spinner"></span> Checking every version…</div>` : `<div class="row center" style="margin:12px 0"><button class="btn tonal small" onclick="cpMore()">Load more versions</button></div>`
      : hits.length ? "" : `<div class="empty">${narrow ? `No version matches${q ? ` "${esc(q)}"` : ""}${CP.set ? ` in ${esc(CP.set.name)}` : ""}.` : "No versions found."}</div>`);
}
const cpShow = () => { const el = $("#cpv"); if (el) el.innerHTML = cpVersions(); };
function cpFind(q) { CP.q = q; const i = $("#cpq"), x = $("#cpx"); if (i && i.value !== q) i.value = q; if (x) x.hidden = !q; cpShow(); cpMore(true); }
/** Without the card database a basic land's versions come 175 at a time: get the rest once someone searches them. */
function cpMore(auto = false) {
  const ps = CP.prints; if (!ps || ps.busy || !Cards._more.has(ps) || (auto && (CP.lost || !(CP.q.trim() || CP.set)))) return;
  ps.busy = true; CP.lost = false; cpShow();
  return CP_LOAD = Cards.morePrintings(ps, () => { if (route.v !== "card" || CP.prints !== ps) return false; redraw(); }).catch(() => { if (CP.prints === ps) CP.lost = true; }).then(() => { ps.busy = false; if (route.v === "card" && CP.prints === ps) cpShow(); });
}
V.card = id => {
  if (CP.id !== id) {
    // another version of the card that was open: its list of versions and what was typed there stay
    const ps = CP.prints?.some(p => p.id === id) ? CP.prints : null, now = CP = { id, c: null, prints: ps, rulings: null, tab: CP.tab || "versions", q: ps ? CP.q : "", set: ps ? CP.set : null };
    Cards.get(id).then(c => { if (CP !== now) return; CP.c = c; redraw(); if (c) { if (!ps) Cards.printings(c).then(p => { now.prints = p; if (route.v === "card" && CP === now) redraw(); }); Cards.rulings(c).then(r => { now.rulings = r; if (route.v === "card" && CP === now) redraw(); }); } });
  }
  const c = CP.c; if (!c) return `<div class="empty" style="padding-top:120px"><span class="spinner"></span></div>`;
  const own = Store.rows("items").filter(i => i.name === c.name);
  const ownC = own.filter(i => Store.get("folders", i.folder_id)?.kind !== "wishlist"), wish = own.filter(i => Store.get("folders", i.folder_id)?.kind === "wishlist");
  const inDecks = Store.rows("deck_cards").filter(d => d.name === c.name && Store.get("decks", d.deck_id));
  const fm = ["standard", "pioneer", "modern", "legacy", "vintage", "commander", "pauper", "brawl", "historic", "timeless", "oathbreaker", "premodern"];
  const tabBody = CP.tab === "versions" ? `${!CP.prints || CP.prints.length > 5 ? `<div class="searchbar">${icon("search")}<input id="cpq" value="${esc(CP.q)}" placeholder="Set, number or surge foil…" aria-label="Search the versions" autocomplete="off" enterkeyhint="search"><button class="ib" id="cpx" title="Clear" onclick="cpFind('');$('#cpq')?.focus()" ${CP.q ? "" : "hidden"}>${icon("close")}</button></div><div id="cpset">${cpChip()}</div>` : ""}<div id="cpv">${cpVersions()}</div>`
    : CP.tab === "rulings" ? (CP.rulings ? (CP.rulings.length ? `<div class="list divs" style="padding:4px 14px">${CP.rulings.map(r => `<p><span class="muted small">${esc(r.date)}</span><br>${mana(r.text)}</p>`).join("")}</div>` : `<div class="empty">No rulings.</div>`) : `<div class="empty"><span class="spinner"></span></div>`)
    : `<div class="card-s legal">${fm.filter(f => !c.legalPart || CATALOG_FMTS.includes(f)).map(f => { const s = c.legal.includes(f) ? ["Legal", "good"] : c.banned.includes(f) ? ["Banned", "bad"] : ["Not legal", "muted"]; return `<div><span>${f[0].toUpperCase() + f.slice(1)}</span><span class="${s[1]}">${s[0]}</span></div>`; }).join("")}</div>`;
  const face = CP.flip && c.imageBack || c.image || "";                  // the side being shown
  return `<div class="hero" style="background-image:url('${esc(artCrop(face))}')"><div class="bar"><button class="ib" onclick="back()" title="Back">${icon("back")}</button><button class="ib" onclick="cardMenu()" title="Add to…, trade, share">${icon("more")}</button></div>
      <div class="zoom" style="background-image:url('${esc(face.replace("/normal/", "/large/"))}')" onclick="viewCard(CP.c)" title="See it bigger">${c.imageBack ? `<button class="pk-flip" onclick="event.stopPropagation();CP.flip=!CP.flip;redraw()" title="${CP.flip ? "Show the front" : "Show the back"}">${icon("flip")}</button>` : ""}</div></div>
    <div class="cname"><h1>${esc(c.name)}</h1><div style="margin-top:6px">${mana(c.manaCost)}</div></div>
    <div class="ctype"><span>${esc(c.typeLine)}</span>${c.power != null ? `<span class="pt">${esc(c.power)}/${esc(c.toughness)}</span>` : c.loyalty ? `<span class="pt">◆${esc(c.loyalty)}</span>` : ""}</div>
    ${c.oracleText ? `<div class="otext">${mana(c.oracleText)}</div>` : ""}
    <div style="margin-top:10px">${c.gameChanger ? `<span class="tag gold">Game Changer</span>` : ""}${c.reserved ? `<span class="tag">Reserved List</span>` : ""}${copyText(c.name, c) ? `<span class="tag teal">${copyText(c.name, c)}</span>` : ""}${c.banned.includes("commander") ? `<span class="tag red">Banned in Commander</span>` : ""}</div>
    <div class="section">Pricing <span class="grow"></span>${c.tcgplayerId ? `<a class="btn text small" href="https://www.tcgplayer.com/product/${esc(c.tcgplayerId)}" target="_blank">TCGplayer</a>` : ""}</div>
    <div class="pricing"><div class="pc"><div class="k">MARKET</div><div class="v">${money(c.prices.usd)}</div></div><div class="pc"><div class="k">FOIL</div><div class="v warn">${money(c.prices.usd_foil)}</div></div>${c.prices.usd_etched ? `<div class="pc"><div class="k">ETCHED</div><div class="v">${money(c.prices.usd_etched)}</div></div>` : ""}</div>
    ${quickBar()}
    <div class="list" style="margin-top:12px"><div class="li" onclick="viewCard(CP.c)"><div class="thumb lg" style="background-image:url('${esc(c.image)}')"></div><div class="grow"><div class="t1">${setIcon(c.setCode)} ${esc(c.setName || c.setCode)}</div><div class="t2">${esc(c.setCode)} · #${esc(c.number)} · ${esc(c.rarity)}</div><div style="margin-top:6px">${ownMark(c)}</div></div>${icon("chev")}</div></div>
    ${ownC.length || wish.length || inDecks.length ? `<div class="section">In your library</div><div class="list">${ownC.map(i => `<div class="li" data-item="${i.id}" onclick="itemTap(this)" oncontextmenu="return itemHold(this,event)"><span class="qty">${i.qty}</span><div class="grow"><div class="t1">${esc(folderName(i.folder_id) || "Collection")}</div><div class="t2">${esc(i.set_code)} · ${FINISHES.find(f => f[0] === i.finish)?.[1] || i.finish} · ${COND_SHORT[i.condition] || ""}</div></div><div class="price">${money(i.price)}</div></div>`).join("")}
      ${wish.map(i => `<div class="li" data-item="${i.id}" onclick="itemTap(this)" oncontextmenu="return itemHold(this,event)"><span class="qty">${i.qty}</span><div class="grow"><div class="t1">${icon("wish", "s")} ${esc(folderName(i.folder_id))}</div></div></div>`).join("")}
      ${inDecks.map(dc => `<div class="li" onclick="go('deck','${dc.deck_id}')"><span class="qty">${dc.qty}</span><div class="grow"><div class="t1">${icon("decks", "s")} ${esc(Store.get("decks", dc.deck_id).name)}</div></div></div>`).join("")}</div>` : ""}
    ${c.tokens.length ? `<div class="section">Makes tokens</div><div class="chips">${c.tokens.map(t => `<button class="chip" onclick="go('card','${t.id}')">${esc(t.name)}</button>`).join("")}</div>` : ""}
    <div class="tabbar" style="margin-top:14px">${[["versions", `Versions${CP.prints ? ` (${CP.prints.length}${Cards._more.has(CP.prints) ? "+" : ""})` : ""}`], ["rulings", "Rulings"], ["legality", "Legality"]].map(([k, l]) => `<button class="${CP.tab === k ? "on" : ""}" onclick="CP.tab='${k}';redraw()">${l}</button>`).join("")}</div>
    <div style="margin-top:12px">${tabBody}</div>
    <div class="fabs"><button class="fab" onclick="cardMenu()" title="Add to…, trade, share">${icon("menu")}</button></div>`;
};
V.card.after = () => {
  const i = $("#cpq"); if (!i) return; let t; cpMore(true);
  i.oninput = () => { clearTimeout(t); CP.q = i.value; t = setTimeout(() => cpFind(i.value), 150); };
  i.onkeydown = e => { if (e.key !== "Enter") return; clearTimeout(t); cpFind(i.value); const rows = $("#cpv").querySelectorAll(".li"); if (rows.length === 1) rows[0].click(); else i.blur(); };
};
async function cardMenu() {
  const c = CP.c; if (!c) return;
  const k = await menu(c.name, [["add", "libadd", "Add to collection"], ["wish", "wish", "Add to wishlist"], ["deck", "decks", "Add to a deck"], ["trade", "swap", "Add to trade"], ["view", "flip", "View card"], ["share", "share", "Share"]]);
  if (k === "add") addSheet(c); else if (k === "wish") addSheet(c, { dest: "wishlist" }); else if (k === "deck") addSheet(c, { dest: "deck" });
  else if (k === "trade") { const s = TR.active || 0; tradePush(s, c); toast(`Added to the trade: ${TR.names[s]}`); }
  else if (k === "view") viewCard(c);
  else if (k === "share") { const url = `https://scryfall.com/card/${c.setCode.toLowerCase()}/${c.number}`; if (navigator.share) navigator.share({ title: c.name, url }).catch(() => {}); else { navigator.clipboard?.writeText(url); toast("Link copied"); } }
}

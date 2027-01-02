/* Binders like the real thing: page 1 by itself on the right, then two pages side by side, turned like paper. A pocket
   can hold several cards (foil in front, the rest peeking out behind), and each binder is laid out one of three ways:
   set   every collector number of a set has its own pocket, with gaps for the cards you don't have
   sort  sorted, one after the other, no gaps
   hand  cards stay in the pocket you put them in; new ones take the next empty pocket
   In all three, a card put in a chosen pocket (items.pocket, see pkSlot in ui.js) stays in it.
   The layout is folders.page_opts: { layout, set, sort, dir, split, kept }; split = every copy gets a pocket of its own;
   kept = { set, at }: the pockets picked by hand in a set binder, remembered while it's set to any cards (bkSave). */
"use strict";

/** A trade binder is a mix of everything, so its cards stay where you put them unless you pick another layout. */
const bkOpts = f => ({ layout: f.kind === "trade" ? "hand" : "sort", sort: "set", dir: "asc", ...(f.page_opts || {}) });
const pkNumber = i => { const n = parseInt(String(i.number || "").replace(/^\D+/, ""), 10); return n > 0 ? n : null; };
const setInfo = code => (SETS_LIST || []).find(s => s.code === (code || "").toUpperCase());
/** Which card is in front: the one you put there, then foils, then the most valuable. */
const pkOrder = (a, b) => (a.pocket_pos || 0) - (b.pocket_pos || 0) || (a.finish === "nonfoil") - (b.finish === "nonfoil") || (b.price || 0) - (a.price || 0) || a.id.localeCompare(b.id);
/** Where every card of a binder goes. rows: its lines, sorted. -> { at: Map(pocket from 0 -> [lines, front first]), slots:
    Map(line id -> its first pocket), n: pockets in use or kept free }. A line of 3 copies is in the list 3 times. */
function bkPlace(f, rows) {
  const o = bkOpts(f), per = f.pockets, at = new Map(), slots = new Map(), home = new Map();
  const put = (s, i, n = i.qty) => { const xs = at.get(s) || at.set(s, []).get(s); for (let k = 0; k < Math.min(n, 200); k++) xs.push(i); if (!slots.has(i.id)) slots.set(i.id, s); };
  let auto = [], end = 0;
  for (const i of rows) { const s = pkSlot(i); if (s == null) auto.push(i); else { put(s, i); if (!home.has(i.card_id)) home.set(i.card_id, s); } }
  let next = 0;
  if (o.layout === "set") {
    const code = (o.set || "").toUpperCase(), rest = [];
    for (const i of auto) { const n = (i.set_code || "").toUpperCase() === code && pkNumber(i); if (n) { put(n - 1, i); end = Math.max(end, n); } else rest.push(i); }
    end = Math.max(end, setInfo(code)?.n || 0); next = Math.ceil(end / per) * per; auto = rest;      // cards from other sets: on their own pages after the set
  }
  if (o.layout === "hand") auto = [...auto].sort((a, b) => (a.added_at || a.created_at || a.updated_at || "").localeCompare(b.added_at || b.created_at || b.updated_at || ""));
  const free = () => { while (at.has(next)) next++; return next; };
  for (const i of auto) {
    if (o.split) { for (let k = 0; k < Math.min(i.qty, 200); k++) put(free(), i, 1); continue; }
    const s = home.has(i.card_id) ? home.get(i.card_id) : free(); home.set(i.card_id, s); put(s, i);
  }
  for (const xs of at.values()) xs.sort(pkOrder);
  return { at, slots, n: Math.max(end, 0, ...[...at.keys()].map(k => k + 1)) };
}
/** Every line of a binder in its own order, whatever is being searched or filtered. */
function bkRows(f) {
  const o = bkOpts(f), was = [IB.q, IB.f, IB.fs, IB.sort, IB.dir, IB.close];
  IB.q = ""; IB.f = IF_DEFAULT(); IB.fs = null; IB.sort = o.sort; IB.dir = o.dir;
  const rows = ibRows(f.id); [IB.q, IB.f, IB.fs, IB.sort, IB.dir, IB.close] = was; return rows;
}
const bkMap = f => bkPlace(f, bkRows(f));
const bkWhere = (f, s) => `page ${Math.floor(s / f.pockets) + 1}, pocket ${s % f.pockets + 1}`;
/** The pocket a line is in, or null when it isn't in a page binder. */
function pkOf(i) { const f = Store.get("folders", i.folder_id); return f?.pockets ? bkMap(f).slots.get(i.id) ?? null : null; }

// ------------------------------------------------------------------------------------------------ drawing the pages
/** Two pages when there's room for two with cards you can make out. */
const BK_GAP = 6, BK_PAD = 12;
const bkPageW = (cols, w) => cols * w + (cols - 1) * BK_GAP + 2 * BK_PAD;
const bkRoom = () => ($("main")?.clientWidth || innerWidth) - 24;
const bkTwo = f => bkRoom() >= 700 && bkRoom() >= 2 * bkPageW(POCKET_COLS[f.pockets], 84) + 28;
const bkSpread = p => (p + 1) >> 1;                                         // page 1 is spread 0, pages 2 and 3 are spread 1
function bkState(f, matches) {
  const m = bkMap(f), per = f.pockets; let pages = Math.max(1, Math.ceil(m.n / per) + (m.n % per === 0 && bkOpts(f).layout === "hand" ? 1 : 0));
  if (pkOpen()) pages = Math.max(pages, Math.floor(PF.s / per) + 1);
  if (IB.show) { const s = m.slots.get(IB.show); if (s != null) IB.page = Math.floor(s / per); IB.show = null; }
  const total = new Set([...m.at.values()].flat().map(i => i.id)).size, filtering = !!IB.q || matches.length !== total, hit = new Set(matches.map(i => i.id));
  const found = filtering ? [...new Set([...m.at].filter(([, xs]) => xs.some(i => hit.has(i.id))).map(([s]) => Math.floor(s / per)))].sort((a, b) => a - b) : [];
  if (filtering && found.length && IB.pageJump) IB.page = found[0]; IB.pageJump = false;
  IB.page = Math.max(0, Math.min(IB.page || 0, pages - 1));
  const two = IB.two = bkTwo(f), s = bkSpread(IB.page);
  return { f, m, per, pages, filtering, hit, found, two, shown: two ? [2 * s - 1, 2 * s] : [IB.page] };
}
function pkCards(xs, S) {
  const k = Math.min(xs.length, 4), d = [0, 0, .1, .075, .06][k], w = 1 - (k - 1) * d;
  return xs.slice(0, 4).map((i, j) => `<div class="cp ${i.finish === "nonfoil" ? "" : "foil"} ${IB.sel?.has(i.id) ? "picked" : ""} ${S.filtering ? S.hit.has(i.id) ? "hit" : "dim" : ""}" style="background-image:url('${cardImg(i.card_id)}');width:${w * 100}%;left:${j * d * 100}%;bottom:${j * d * 100}%;z-index:${9 - j}" data-item="${i.id}" oncontextmenu="return itemHold(this,event)" title="${esc(i.name)}${i.finish === "nonfoil" ? "" : ` (${i.finish})`}">${i.finish === "nonfoil" ? "" : `<span class="fl">${i.finish === "etched" ? "E" : "F"}</span>`}</div>`).join("")
    + (xs.length > 2 ? `<span class="pkn">×${xs.length}</span>` : "");
}
function bkPage(p, S) {
  if (p < 0 || p >= S.pages) return `<div class="bpage lining"></div>`;
  const o = bkOpts(S.f), inSet = o.layout === "set" && setInfo(o.set)?.n || 0, cols = POCKET_COLS[S.per] || 3;
  return `<div class="bpage" style="grid-template-columns:repeat(${cols},1fr)">${Array.from({ length: S.per }, (_, k) => { const s = p * S.per + k, xs = S.m.at.get(s);
    return `<div class="pk ${xs ? "f" : ""} ${pkOpen() && PF.s === s ? "aim" : ""}" data-pk="${s}" onclick="pkTap(event,${s})" ${xs ? "" : `title="${IB.place ? "Put it here" : "Add a card to this pocket"}"`}>${xs ? pkCards(xs, S) + (IB.place || IB.sel ? "" : `<button class="pka" title="Add more cards to this pocket">${icon("add")}</button>`) : `<span class="pke">${s < inSet ? "#" + (s + 1) : ""}<b>+</b></span>`}</div>`; }).join("")}
    <div class="pno">Page ${p + 1}</div></div>`;
}
const bkSides = S => S.shown.map((p, k) => `<div class="bkp ${S.two ? k ? "r" : "l" : "one"}">${bkPage(p, S)}</div>`).join("");
function bkInner(S) {
  const { f, m, pages, shown, found, two } = S, o = bkOpts(f), real = shown.filter(p => p >= 0 && p < pages), first = two ? bkSpread(IB.page) <= 0 : IB.page <= 0, last = two ? bkSpread(IB.page) >= bkSpread(pages - 1) : IB.page >= pages - 1;
  const filled = m.at.size;
  const how = o.layout === "set" ? `${esc((o.set || "").toUpperCase())} set` : o.layout === "hand" ? "Any cards" : `Any cards, by ${esc((IB_SORTS.find(s => s[0] === o.sort) || ["", "set"])[1].toLowerCase())}`;
  const mv = IB.place && Store.get("items", IB.place);
  return `${mv ? `<div class="bkmove">${icon("collection", "s")}<span class="grow">Tap the pocket for <b>${esc(mv.name)}</b>. Turn pages if you need to.</span><button class="btn text small" onclick="IB.place=null;bkPaint()">Cancel</button></div>` : ""}
    ${S.filtering ? `<div class="chips center" style="margin:4px 0 8px">${found.length ? `<span class="muted small" style="align-self:center">Found on page${found.length > 1 ? "s" : ""}:</span>${found.slice(0, 30).map(p => `<button class="chip ${shown.includes(p) ? "on" : ""}" onclick="bkGo(${p})">${p + 1}</button>`).join("")}` : `<span class="muted">No pockets match.</span>`}</div>` : ""}
    <div class="bk ${two ? "two" : ""}" id="bk"><button class="bkturn prev" ${first ? "disabled" : ""} onclick="bkTurn(-1)" title="Previous page (←)">${icon("chev")}</button><div class="bki">${bkSides(S)}</div><button class="bkturn next" ${last ? "disabled" : ""} onclick="bkTurn(1)" title="Next page (→)">${icon("chev")}</button></div>
    <div class="pnav"><span class="bkcap"><button class="chip" onclick="bkLayout()" title="A specific set, or any card in any pocket">${icon("book", "s")} ${how} <span class="caret"></span></button></span><input type="range" min="0" max="${two ? bkSpread(pages - 1) : pages - 1}" value="${two ? bkSpread(IB.page) : IB.page}" aria-label="Page" oninput="bkSlide(+this.value)"><span class="muted small bkcap">${real.length > 1 ? "Pages" : "Page"} ${real.map(p => p + 1).join("–")} of ${pages} · ${filled.toLocaleString()} filled</span></div>`;
}
/** The binder view of a folder, called while the page is drawn. */
function pagesView(key, f, matches) {
  if (!SETS_LIST && bkOpts(f).layout === "set") Cards.sets().then(s => { SETS_LIST = s; if ($("#bkwrap")) bkPaint(); }).catch(() => {});
  return `<div id="bkwrap" data-pages>${bkInner(bkState(f, matches))}</div>`;
}
/** Draw just the binder again (page turns, moves), leaving the search box and the rest of the page alone. */
function bkPaint() {
  const f = Store.get("folders", IB.key), w = $("#bkwrap"); if (!f?.pockets || !w) return;
  w.innerHTML = bkInner(bkState(f, ibRows(IB.key))); bkFit();
}
/** Size the pages to the window: as big as fits top to bottom, but never so small you can't read the cards. */
function bkFit() {
  const bk = $("#bk"), f = Store.get("folders", IB.key); if (!bk || !f?.pockets) return;
  if (bkTwo(f) !== IB.two) return bkPaint();
  if (bkFit.on !== $("main") && typeof ResizeObserver === "function") { bkFit.ro?.disconnect(); bkFit.on = $("main"); (bkFit.ro = new ResizeObserver(() => bkFit())).observe(bkFit.on); }      // an open side panel narrows the page
  const cols = POCKET_COLS[f.pockets] || 3, rows = f.pockets / cols, n = IB.two ? 2 : 1, wide = innerWidth >= 900;
  const nav = wide ? 0 : $("nav.tabs")?.offsetHeight || 0, top = bk.getBoundingClientRect().top + scrollY;
  const byW = ((bkRoom() - 28) / n - (cols - 1) * BK_GAP - 2 * BK_PAD) / cols;
  const byH = (innerHeight - top - nav - 74 - (rows - 1) * BK_GAP - 2 * BK_PAD - 40) / rows * 63 / 88;
  bk.style.setProperty("--cw", Math.floor(Math.min(byW, Math.max(byH, n === 2 ? 118 : 104), 330)) + "px");
}
let bkSized = 0; window.addEventListener("resize", () => { clearTimeout(bkSized); bkSized = setTimeout(bkFit, 60); });

// ------------------------------------------------------------------------------------------------ turning pages
const bkGo = p => { IB.page = p; bkPaint(); };
/** The slider: straight to that page. Only the pages are redrawn, so the slider stays under your finger. */
function bkSlide(v) {
  IB.page = IB.two ? Math.max(0, 2 * v - 1) : v; const f = Store.get("folders", IB.key), t = document.createElement("div"); t.innerHTML = bkInner(bkState(f, ibRows(IB.key)));
  $("#bk .bki").replaceWith(t.querySelector(".bki")); $$("#bk .bkturn").forEach((b, k) => { b.disabled = t.querySelectorAll(".bkturn")[k].disabled; });
  $$("#bkwrap .bkcap").forEach((c, k) => { c.innerHTML = t.querySelectorAll(".bkcap")[k].innerHTML; });
}
/** Turn one page: a sheet with the old page on one side and the new page on the other swings over the spine. */
function bkTurn(d) {
  const f = Store.get("folders", IB.key), old = $("#bk .bki"); if (!f || !old) return;
  const S = bkState(f, ibRows(IB.key)), two = S.two, now = two ? bkSpread(IB.page) : IB.page, to = now + d;
  if (to < 0 || to > (two ? bkSpread(S.pages - 1) : S.pages - 1)) return;
  const side = (root, c) => { const n = root.querySelector(`.bkp.${c}:not(.over)`)?.cloneNode(true); n?.querySelectorAll("[data-item]").forEach(e => e.removeAttribute("data-item")); return n; };
  const was = two ? { l: side(old, "l"), r: side(old, "r") } : { one: side(old, "one") };
  IB.page = two ? Math.max(0, 2 * to - 1) : to; bkPaint();
  if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = $("#bk .bki"), fresh = c => side(box, c), leaf = document.createElement("div"), face = (n, c) => { const e = document.createElement("div"); e.className = "face " + c; if (n) e.append(...n.childNodes); return e; };
  leaf.className = `leaf ${two ? "half" : ""} ${d > 0 ? "fwd" : "bwd"}`;
  leaf.append(face(two ? d > 0 ? was.r : fresh("r") : d > 0 ? was.one : fresh("one"), "front"), face(two ? d > 0 ? fresh("l") : was.l : null, "rear"));
  const under = two ? d > 0 ? was.l : was.r : d > 0 ? null : was.one;      // the page that stays until the turning one covers it
  if (under) { under.classList.add("over"); box.append(under); }
  box.append(leaf); const done = () => { leaf.remove(); under?.remove(); }; leaf.addEventListener("animationend", e => { if (e.target === leaf) done(); }); setTimeout(done, 1200);
}
document.addEventListener("keydown", e => {
  if (!$("#bk") || $("#sheet") || $(".peek") || e.target.closest?.("input:not([type=range]),textarea,select") || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); bkTurn(e.key === "ArrowRight" ? 1 : -1); }
  else if (e.key === "Escape" && IB.place) { IB.place = null; bkPaint(); }
});

// ------------------------------------------------------------------------------------------------ pockets
/** A tap on a pocket: open the card you tapped, add one to an empty pocket, or drop the card you're moving. */
function pkTap(e, s) {
  if (IB.place) return pkDrop(s);
  if (pkOpen()) return pkFill(s);
  if (e.target.closest(".pka")) return pkFill(s);
  const c = e.target.closest("[data-item]"); if (c) return itemTap(c);
  if (IB.sel || Date.now() - DSEL.endedAt < 500) return;
  pkFill(s);
}
/** Where a line would be if you hadn't picked its pocket: in a set binder, its number. */
const pkAuto = (f, i) => { const o = bkOpts(f), n = pkNumber(i); return o.layout === "set" && n && (i.set_code || "").toUpperCase() === (o.set || "").toUpperCase() ? n - 1 : null; };
/** What to save so line i sits in pocket s (nothing, when that's its own place anyway). */
const pkFor = (f, i, s) => s == null || pkAuto(f, i) === s ? null : pkVal(f.id, s);
/** Cards the layout put in pocket s stay there when another one joins them (a sorted binder would move them along). */
function pkHold(f, s, but = null) { for (const x of new Set(bkMap(f).at.get(s) || [])) if (x.id !== but && pkSlot(x) == null && pkAuto(f, x) !== s) Store.save("items", { ...x, pocket: pkVal(f.id, s) }); }
/** A line about to be saved with a chosen pocket: makes room for it, and returns what to save as its pocket. */
function pkPut(i) { const f = Store.get("folders", i.folder_id), s = f?.pockets ? pkSlot(i) : null; if (s == null) return null; pkHold(f, s, i.id); return pkFor(f, i, s); }
// ---- filling a pocket: a panel beside the pages that stays open while you add card after card
/** What the panel shows. s: the pocket; src: "new" cards or "own" ones moved here; q, res: the search; prints: one card's
    printings { c, ps, q }; pick: the line tapped in the pocket; undo: takes back the last add. */
const PF = { s: null, src: "new", q: "", res: [], tip: [], prints: null, pick: null, undo: null, said: "", seq: 0 };
const pkMouse = () => !!window.matchMedia?.("(hover: hover)").matches;
const pkOpen = () => !!$("#sheet.tray");
const pkLines = (f, s) => [...new Set(bkMap(f).at.get(s) || [])];
/** The next pocket with nothing in it after s. */
function pkNextFree(f, s = -1) { const at = bkMap(f).at; do s++; while (at.has(s)); return s; }
/** One new copy of card c in pocket s of binder f. Returns its line. */
function pkNew(f, s, c, finish = quickFinish(c)) {
  const at = window.wishMark?.(), wish = isWish({ folder_id: f.id }), line = addCopies(c, { finish, folder_id: f.id, pocket: pkPut(itemFromCard(c, { folder_id: f.id, pocket: pkVal(f.id, s) })) });
  PF.undo = () => { const now = Store.get("items", line.id); if (now) now.qty > 1 ? Store.save("items", { ...now, qty: now.qty - 1 }) : Store.remove("items", now.id); if (took?.length) wishBack(took); };
  const took = window.wishSince?.(at); PF.said = `${c.name}${finish === "nonfoil" ? "" : ` (${finish})`} added${wish ? " to the wishlist" : ""}`; return line;
}
/** One copy you already have, moved to pocket s of binder f. The rest of its line stays where it is. */
function pkTake(f, s, i) {
  const from = { folder_id: i.folder_id || null, prev_folder_id: i.prev_folder_id || null, pocket: i.pocket || null, pocket_pos: i.pocket_pos ?? null }, same = i.folder_id === f.id;
  pkHold(f, s, i.id);
  const line = itemSet(i, { folder_id: f.id, prev_folder_id: same ? from.prev_folder_id : from.folder_id, pocket: pkFor(f, { ...i, folder_id: f.id }, s), pocket_pos: null }, 1);
  PF.undo = () => { const now = Store.get("items", line.id); if (now) itemSet(now, from, 1); };
  PF.said = `${i.name} moved here from ${same ? "another pocket" : folderName(from.folder_id) || "your collection"}`; return line;
}
/** Cards you own that match q, best match first, cards in decks last. */
function pkOwned(f, s, q) {
  if (q.trim().length < 2) return [];
  const was = [IB.q, IB.f, IB.fs, IB.sort, IB.dir, IB.close]; IB.q = q; IB.f = IF_DEFAULT(); IB.fs = null; IB.sort = "price"; IB.dir = "desc";
  const here = new Set(pkLines(f, s).map(i => i.id)), deck = i => Store.get("folders", i.folder_id)?.kind === "deckbox", rows = ibRows("all").filter(i => !here.has(i.id));
  [IB.q, IB.f, IB.fs, IB.sort, IB.dir, IB.close] = was;
  return [...rows.filter(i => !deck(i)), ...rows.filter(deck)].slice(0, 60);
}
/** Open the panel on pocket s, or point it at another pocket. */
function pkFill(s) {
  const f = Store.get("folders", IB.key); if (!f?.pockets || s < 0) return;
  const wish = isWish({ folder_id: f.id }), moved = PF.s !== s || PF.f !== f.id;
  if (PF.f !== f.id) try { PF.src = localStorage.getItem("pkSrc") === "own" ? "own" : "new"; } catch { /* private window */ }
  if (wish) PF.src = "new";
  if (moved) Object.assign(PF, { f: f.id, s, q: "", res: [], tip: [], lost: false, prints: null, pick: null, undo: null, said: "" });
  IB.page = Math.floor(s / f.pockets); PF.seq++;
  let d = $("#sheet.tray");
  if (!d) {
    d = sheet(`<div id="pf"></div>`, pkClick, { dock: true, back: pkDone }); d.classList.add("tray");
    d.addEventListener("input", e => { if (e.target.id === "pfq") { PF.q = e.target.value; pkSearch(); } if (e.target.id === "pfp") { PF.prints.q = e.target.value; pkList(); } });
    d.addEventListener("keydown", e => { if (e.key !== "Enter" || !e.target.matches("#pfq,#pfp")) return; e.preventDefault(); if (PF.src !== "own" && !PF.prints && PF.q.trim().length >= 2 && PF.done !== PF.q.trim()) pkSearch(true); PF.enter = e.shiftKey ? "foil" : "any"; pkEnter(); });
  }
  pkDraw(); bkPaint(); pkSee(); if (moved) pkTips(f, s);
}
function pkDone() { closeSheet(); PF.s = null; redraw(); }
/** On a phone the panel covers the bottom half: bring the pocket up from under it. */
function pkSee() {
  const el = $(".pk.aim"), box = $("#sheet.tray .box"); if (!el || !box || innerWidth >= 900) return;
  const r = el.getBoundingClientRect(), top = ($("header.appbar")?.offsetHeight || 0) + 8, end = box.getBoundingClientRect().top - 8;
  if (r.bottom > end) scrollBy(0, r.bottom - end); else if (r.top < top) scrollBy(0, r.top - top);
}
/** Before you type: the card this pocket is for in a set binder, or another copy of what's in it. */
async function pkTips(f, s) {
  const o = bkOpts(f), ids = [...new Set(pkLines(f, s).map(i => i.card_id))].slice(0, 6), inSet = o.layout === "set" && s < (setInfo(o.set)?.n || 0);
  const cs = await Promise.all([...(inSet && !ids.length ? [Cards.printingAt(o.set, String(s + 1))] : []), ...ids.map(id => Cards.get(id))].map(p => p.catch(() => null)));
  if (PF.s !== s || PF.f !== f.id) return; PF.tip = cs.filter(Boolean); if (pkOpen() && !PF.q && !PF.prints) pkList();
}
const pkBtns = c => FINISHES.filter(([k]) => !c.finishes?.length ? k !== "etched" : c.finishes.includes(k)).map(([k, l]) => `<button class="pfa ${k}" data-add="${esc(c.id)}" data-fin="${k}" title="Add a ${k === "nonfoil" ? "normal" : k} copy to this pocket">${icon("add", "s")}<span>${k === "nonfoil" ? "" : `${l} `}${Cards.price(c, k) == null ? k === "nonfoil" ? "Add" : "" : money(Cards.price(c, k))}</span></button>`).join("");
const pkRow = c => `<div class="li pfr" data-c="${esc(c.id)}"><div class="thumb" style="background-image:url('${esc(c.image || cardImg(c.id))}')"></div>
  <div class="grow"><div class="t1">${esc(c.name)}</div>${altTag(c)}<div class="t2">${setIcon(c.setCode)} ${esc((c.setCode || "").toUpperCase())} #${esc(c.number)} ${ownMark(c)}</div>
    <div class="pfl"><button class="chip" data-prints="${esc(c.id)}">Printings</button><button class="chip" data-more="${esc(c.id)}" title="Condition, how many, what you paid, the day you got it…">Details</button></div></div><div class="pfb">${pkBtns(c)}</div></div>`;
const pkTile = c => `<div class="pft"><div class="img" style="background-image:url('${esc(c.image || cardImg(c.id))}')" title="${esc(c.setName || c.setCode)}"></div><div class="t2">${setIcon(c.setCode)} ${esc((c.setCode || "").toUpperCase())} #${esc(c.number)}</div><div class="pfb">${pkBtns(c)}</div><button class="chip" data-more="${esc(c.id)}">Details</button></div>`;
function pkOwnRow(i) {
  const f = Store.get("folders", i.folder_id), at = i.folder_id === PF.f ? bkWhere(f, pkOf(i)) : f ? f.name : "Not in a binder";
  return `<div class="li pfr" data-take="${i.id}"><div class="thumb" style="background-image:url('${cardImg(i.card_id)}')"></div><div class="grow"><div class="t1">${esc(i.name)}${i.finish === "nonfoil" ? "" : ` <span class="fbadge">${i.finish === "etched" ? "E" : "F"}</span>`}</div>
    <div class="t2">${setIcon(i.set_code)} ${esc((i.set_code || "").toUpperCase())} #${esc(i.number)} · ${COND_SHORT[i.condition] || ""} · ${money(i.price)}</div><div class="t2">${i.qty > 1 ? `${i.qty} ` : ""}in ${esc(at)}${f?.kind === "deckbox" ? " (deck)" : ""}</div></div><button class="btn tonal small">Move here</button></div>`;
}
/** The whole panel. The search box is drawn again only here, so typing is never interrupted. */
function pkDraw() {
  const box = $("#pf"), f = Store.get("folders", PF.f); if (!box || !f) return;
  const w = bkWhere(f, PF.s), wish = isWish({ folder_id: f.id });
  box.innerHTML = `<div class="pfh"><div class="row" style="gap:4px"><button class="ib" data-step="-1" ${PF.s ? "" : "disabled"} title="The pocket before this one"><span class="flipx">${icon("chev")}</span></button><b class="grow" style="text-align:center">${w[0].toUpperCase() + w.slice(1)}</b><button class="ib" data-step="1" title="The next pocket">${icon("chev")}</button></div>
      <div id="pfin"></div>
      ${PF.prints ? `<div class="row" style="gap:6px;margin-top:8px"><button class="ib" data-unprint="1" title="Back to the search">${icon("back")}</button><b class="grow">${esc(PF.prints.c.name)}</b></div><div class="searchbar"><input id="pfp" placeholder="Set, number or surge foil…" autocomplete="off" value="${esc(PF.prints.q)}"></div>`
        : `${wish ? "" : `<div class="seg pfs"><button class="${PF.src === "new" ? "on" : ""}" data-src="new">Add new cards</button><button class="${PF.src === "own" ? "on" : ""}" data-src="own">Move cards I own</button></div>`}
      <div class="searchbar">${icon("search")}<input id="pfq" placeholder="Card name" autocomplete="off" enterkeyhint="search" value="${esc(PF.q)}"><button class="ib" data-clear="1" title="Clear">${icon("close")}</button></div>`}</div>
    <div id="pfr"></div>
    <div class="pff"><button class="btn tonal grow" data-free="1">Next empty pocket ${icon("chev", "s")}</button><button class="btn primary" data-done="1">Done</button></div>`;
  pkStrip(); pkList();
  if (pkMouse()) setTimeout(() => { const i = $("#pfp") || $("#pfq"); i?.focus(); i?.select(); }, 30);
}
/** What's in the pocket now, front first. */
function pkStrip() {
  const el = $("#pfin"), f = Store.get("folders", PF.f); if (!el || !f) return;
  const xs = pkLines(f, PF.s), on = xs.find(i => i.id === PF.pick);
  el.innerHTML = `<div class="pfin">${xs.map(i => `<button class="pfi ${i.id === PF.pick ? "on" : ""}" data-line="${i.id}" title="${esc(i.name)}" style="background-image:url('${cardImg(i.card_id)}')">${i.finish === "nonfoil" ? "" : `<span class="fl">${i.finish === "etched" ? "E" : "F"}</span>`}${i.qty > 1 ? `<span class="n">×${i.qty}</span>` : ""}</button>`).join("") || `<span class="muted small">Nothing in this pocket yet.</span>`}</div>
    ${on ? `<div class="row pfact"><span class="grow small">${esc(on.name)}</span>${xs[0] !== on ? `<button class="chip" data-front="1">Put in front</button>` : ""}<button class="chip" data-edit="1">Edit</button></div>`
      : PF.undo ? `<div class="row pfact"><span class="grow small good">${esc(PF.said)}</span><button class="chip" data-undo="1">Undo</button></div>` : ""}`;
  const h = $(".pfh"); h.style.setProperty("--pfh", h.offsetHeight + "px");      // on a phone only the search box stays put while the list scrolls
}
function pkList() {
  const el = $("#pfr"), f = Store.get("folders", PF.f); if (!el || !f) return;
  const p = PF.prints;
  if (p) { const hits = p.ps ? filterPrints(p.q.trim(), p.ps) : [];
    el.innerHTML = !p.ps || (!hits.length && Cards._more.has(p.ps)) ? `<div class="empty"><span class="spinner"></span></div>` : hits.length ? `<div class="pftiles">${hits.slice(0, 120).map(pkTile).join("")}</div>${hits.length > 120 ? `<div class="muted small" style="padding:10px 4px">${hits.length - 120} more. Type a set to narrow it down.</div>` : ""}` : `<div class="empty">No printing found.</div>`; return; }
  const q = PF.q.trim();
  if (PF.src === "own") { const rows = pkOwned(f, PF.s, q); el.innerHTML = rows.length ? `<div class="divs">${rows.map(pkOwnRow).join("")}</div>` : q.length < 2 ? `<div class="muted small pfhint">Type a card's name to find it in your boxes and binders. Moving a card takes one copy and leaves the rest.</div>` : `<div class="empty">You don't have a card like that.</div>`; return; }
  const cs = q.length < 2 ? PF.tip : PF.res;
  el.innerHTML = PF.wait && q.length >= 2 && !cs.length ? `<div class="empty"><span class="spinner"></span></div>` : cs.length ? `${PF.lost && q.length >= 2 ? LOST.note(q) : ""}<div class="divs">${cs.map(pkRow).join("")}</div>`
    : q.length < 2 ? `<div class="muted small pfhint">Type a card name, then tap a price to add it. Add a set or number for one printing, like <b>sol ring c21</b>.${!pkMouse() ? "" : `<br><br>On a keyboard, Enter adds the first card and Shift+Enter adds it in foil.`}</div>`
    : PF.lost ? LOST.html("pkSearch()") : `<div class="empty">No cards found.</div>`;
}
/** Look up what's typed. Every row shows the printing its buttons add. */
function pkSearch(now = false) {
  clearTimeout(PF.t); PF.enter = null; const my = ++PF.seq, q = PF.q.trim();
  if (PF.src === "own") { PF.t = setTimeout(() => { if (my === PF.seq) { pkList(); PF.done = q; pkEnter(); } }, 120); return; }
  if (q.length < 2) { PF.res = []; return pkList(); }
  PF.wait = true;
  PF.t = setTimeout(async () => {
    const live = () => my === PF.seq && pkOpen(); let res = await cardNameSearch(q, 30, "", "", live); if (!live()) return;
    const lost = res.lost, usual = c => !wantsPrint(q) && !ASKED.has(c);
    await Cards.standards(res.filter(usual).slice(0, 15)).catch(() => {}); if (!live()) return;
    PF.wait = false; PF.lost = lost; LOST.is(lost, () => { if (live()) pkSearch(true); });
    if (lost && PF.res.length) return pkList();                           // couldn't look it up: what was on screen stays
    PF.res = res.map(c => usual(c) && Cards.stdKnown(c) || c); PF.done = q; pkList(); pkEnter();
  }, now ? 0 : typeWait());
  if (!PF.res.length) pkList();
}
/** Enter adds the first result, once the results are for what's typed. */
function pkEnter() {
  if (!PF.enter || !pkOpen()) return; const foil = PF.enter === "foil", el = $("#pfr");
  if (!PF.prints && PF.q.trim().length >= 2 && PF.done !== PF.q.trim()) return;
  PF.enter = null; const first = PF.src === "own" && !PF.prints ? el.querySelector("[data-take]") : foil ? el.querySelector(".pfb")?.querySelector(".foil,.etched") : el.querySelector("[data-add]"); first?.click();
}
const pkCard = id => [...(PF.prints?.ps || []), ...PF.res, ...PF.tip].find(c => c.id === id);
function pkClick(e) {
  const t = e.target.closest("button,[data-take]"), f = Store.get("folders", PF.f); if (!t || !f) return; const a = t.dataset;
  const put = line => { PF.pick = null; IB.show = line?.id || null; redrawBehind(); pkStrip(); pkSee(); const i = $("#pfp") || $("#pfq"); if (document.activeElement === i || pkMouse()) { i?.focus(); i?.select(); } };
  if (a.done) return pkDone();
  if (a.step) return pkFill(PF.s + +a.step);
  if (a.free) return pkFill(pkNextFree(f, PF.s));
  if (a.add) { const c = pkCard(a.add); if (!c) return; put(pkNew(f, PF.s, c, a.fin)); t.classList.add("did"); setTimeout(() => t.classList.remove("did"), 700); return; }
  if (a.take) { const i = Store.get("items", a.take); if (i) { put(pkTake(f, PF.s, i)); pkList(); } return; }
  if (a.undo) { PF.undo?.(); PF.undo = null; put(null); if (PF.src === "own") pkList(); return; }
  if (a.line) { PF.pick = PF.pick === a.line ? null : a.line; return pkStrip(); }
  if (a.front) { pkFront(f, PF.s, PF.pick); return put(Store.get("items", PF.pick)); }
  if (a.edit) { const s = PF.s; return editItem(PF.pick, null, () => { PF.pick = null; PF.undo = null; pkFill(s); }); }
  if (a.src) { PF.src = a.src; try { localStorage.setItem("pkSrc", a.src); } catch { /* full */ } pkDraw(); if (PF.q) pkSearch(); return; }
  if (a.clear) { PF.q = ""; PF.res = []; PF.seq++; return pkDraw(); }
  if (a.unprint) { PF.prints = null; return pkDraw(); }
  if (a.more) { const c = pkCard(a.more), s = PF.s; return addSheet(c, { folder: f.id, dest: isWish({ folder_id: f.id }) ? "wishlist" : "collection", pocket: s, dock: true, back: () => pkFill(s), added: i => { IB.show = i.id; PF.undo = null; } }); }
  if (a.prints) { const c = pkCard(a.prints), p = PF.prints = { c, ps: null, q: "" }, draw = () => { if (PF.prints !== p || !pkOpen()) return false; pkList(); };
    pkDraw(); Cards.printings(c).catch(() => []).then(ps => { p.ps = ps; draw(); if (Cards._more.has(ps)) Cards.morePrintings(ps, draw).catch(() => {}); }); }
}
/** Line id goes in front of the others in pocket s. */
function pkFront(f, s, id) { const i = Store.get("items", id); if (i) Store.save("items", { ...i, pocket_pos: Math.min(...pkLines(f, s).map(x => x.pocket_pos || 0)) - 1 }); }
/** Drop the card being moved in pocket s: one copy, on top of whatever is there. */
function pkDrop(s) {
  const i = Store.get("items", IB.place), f = Store.get("folders", IB.key); IB.place = null; if (!i || !f) return bkPaint();
  const m = bkMap(f);
  if (m.slots.get(i.id) === s) return bkPaint();
  pkHold(f, s, i.id);
  const to = { pocket: pkFor(f, i, s), pocket_pos: null };
  itemOne(i, to, `Moved ${i.name} to ${bkWhere(f, s)}`, () => bkPaint());
  bkPaint();
}
/** The Pocket button on a card's popup. */
async function pkMenu(id) {
  const i = Store.get("items", id), f = Store.get("folders", i?.folder_id); if (!i || !f?.pockets) return;
  const m = bkMap(f), s = m.slots.get(id), xs = m.at.get(s) || [i], lines = [...new Set(xs)];
  const k = await menu(`${bkWhere(f, s)[0].toUpperCase() + bkWhere(f, s).slice(1)}`, [["add", "add", "Add a card to this pocket"], ...(lines.length > 1 && lines[0].id !== id ? [["front", "up", "Put it in front"]] : []), ["move", "swap", "Move it to another pocket"], ...(pkSlot(i) != null && bkOpts(f).layout !== "hand" ? [["auto", "sync", "Back to its usual pocket"]] : [])]);
  if (!k) return; cardPopClose(true);
  if (route.v !== "folder" || IB.key !== f.id) { go("folder", f.id); IB.mode = "pages"; IB.show = id; redraw(); }
  if (k === "add") return pkFill(s);
  if (k === "front") pkFront(f, s, id);
  else if (k === "auto") Store.save("items", { ...i, pocket: null, pocket_pos: null });
  else if (k === "move") IB.place = id;
  IB.show = k === "move" ? null : id; redraw();
}
/** "Stay where I put them": cards that came in some other way (scans, imports) keep the empty pocket they landed in. */
function bkPin() {
  const f = Store.get("folders", IB.key); if (IB.mode !== "pages" || !f?.pockets || bkOpts(f).layout !== "hand" || Sync.busy || Sync.partial()) return;
  const m = bkMap(f); for (const i of new Set([...m.at.values()].flat())) if (pkSlot(i) == null && !(bkOpts(f).split && i.qty > 1)) Store.save("items", { ...i, pocket: pkVal(f.id, m.slots.get(i.id)) });
}

// ------------------------------------------------------------------------------------------------ how the binder is laid out
/** The set most of a binder's cards are from. */
function bkMainSet(f) { const n = new Map(); for (const i of Store.rows("items")) if (i.folder_id === f.id && i.set_code) { const k = i.set_code.toUpperCase(); n.set(k, (n.get(k) || 0) + i.qty); } return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || ""; }
const bkOpt = (on, k, t, sub) => `<button class="bkopt ${on ? "on" : ""}" data-l="${k}"><b>${t}</b><span>${sub}</span></button>`;
const bkSetBox = v => `<label class="f" style="margin:4px 0 12px"><span>Set</span><input id="bl_set" list="bl_sets" autocomplete="off" value="${esc(v)}" placeholder="Set code or name"><datalist id="bl_sets">${(SETS_LIST || []).map(s => `<option value="${esc(s.code)}">${esc(s.name)}</option>`).join("")}</datalist></label>`;
/** What a binder is for: one set, or anything. */
const bkKinds = (layout, set) => `${bkOpt(layout === "set", "set", "A specific set", "Every number has its own pocket, with gaps for the cards you're missing. You can still put any card in any pocket.")}
    ${layout === "set" ? bkSetBox(set) : ""}
    ${bkOpt(layout === "hand", "hand", "Any cards", "You choose what goes in each pocket, and it stays there.")}`;
/** The set code typed as a code or a name; "" when there's no such set. */
function bkSetRead(v) { const q = v.trim().toLowerCase(), l = SETS_LIST || []; if (!q) return "";
  return (l.find(x => x.code.toLowerCase() === q) || l.find(x => x.name.toLowerCase() === q) || l.find(x => x.name.toLowerCase().includes(q)))?.code || (SETS_LIST ? "" : v.trim().toUpperCase()); }
async function bkLayout(id = IB.key) {
  const f0 = Store.get("folders", id); if (!f0) return;
  if (!SETS_LIST) SETS_LIST = await Cards.sets().catch(() => null);
  const st = { ...bkOpts(f0), pockets: f0.pockets || 9 }; st.set = st.set || bkMainSet(f0);
  const body = () => `<div class="shead" style="margin:-14px -18px 14px">What this binder is for</div>
    ${st.pockets ? `${bkKinds(st.layout, st.set)}
    ${bkOpt(st.layout === "sort", "sort", "Any cards, kept sorted", "One after the other with no gaps; everything shifts over when you add a card.")}
    ${st.layout === "sort" ? `<div class="chips" style="margin:4px 0 12px">${IB_SORTS.filter(([k]) => !["edited", "printed", "change"].includes(k)).map(([k, l]) => `<button class="chip ${st.sort === k ? "on" : ""}" data-s="${k}">${l}${st.sort === k ? st.dir === "asc" ? " ↑" : " ↓" : ""}</button>`).join("")}</div>` : ""}
    ${st.layout === "set" ? "" : `<label class="row" style="gap:10px;margin-top:12px;cursor:pointer"><input type="checkbox" style="width:auto" id="bl_split" ${st.split ? "" : "checked"}><span>Copies of the same card share a pocket</span></label>`}` : ""}
    <div class="hd" style="margin-top:16px">Pockets on a page</div><div class="chips">${POCKETS.map(([n, l]) => `<button class="chip ${st.pockets === +n ? "on" : ""}" data-p="${n}">${+n ? l : "No pages"}</button>`).join("")}</div>
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn text" data-a="x">Cancel</button><button class="btn primary" data-a="ok">Save</button></div>`;
  const read = () => { const s = $("#bl_set"), c = $("#bl_split"); if (s) st.set = s.value.trim(); if (c) st.split = !c.checked; };
  const d = sheet(body(), async e => {
    const t = e.target.closest("button"); if (!t) return; read(); const { l, p, s, a } = t.dataset;
    if (a === "x") return closeSheet();
    if (l) st.layout = l; if (p) st.pockets = +p;
    if (s) { if (st.sort === s) st.dir = st.dir === "asc" ? "desc" : "asc"; else { st.sort = s; st.dir = ["name", "number", "set", "color", "mv"].includes(s) ? "asc" : "desc"; } }
    if (a !== "ok") { d.querySelector(".box").innerHTML = body(); return; }
    if (!st.pockets) { closeSheet(); Store.save("folders", { ...Store.get("folders", id), pockets: null }); IB.key = null; return redraw(); }
    const set = st.layout === "set" ? bkSetRead(st.set) : null; if (set === "") return toast("Which set? Type its code, like LTR, or its name.");
    const opts = { layout: st.layout, ...(set ? { set } : {}), sort: st.sort, dir: st.dir, ...(st.split && !set ? { split: true } : {}) }, n = bkStray(id, opts); closeSheet();
    let tidy = false;
    if (n) { const v = await pick(`${n} card${n === 1 ? " is" : "s are"} in ${n === 1 ? "a pocket" : "pockets"} you picked`, [["tidy", set ? `Move the ${esc(set)} cards to their numbers <small class="muted">· other cards go on pages after the set</small>` : "Sort them in with the rest"], ["keep", "Leave them where they are"]], "", { back: true }); if (!v) return bkLayout(id); tidy = v === "tidy"; }
    bkSave(id, opts, st.pockets, tidy);
  });
}
/** Cards that sit in a pocket somebody picked, that the new layout would put somewhere else. Nothing to ask when only the
    page size or the same layout is saved again. */
function bkStray(id, opts) {
  const f = Store.get("folders", id), o = bkOpts(f); if (!f.pockets || opts.layout === "hand" || (o.layout === opts.layout && (o.set || "") === (opts.set || o.set || ""))) return 0;
  const to = { ...f, page_opts: opts }; return bkPicked(f).filter(i => !bkKept(o, opts, i) && pkAuto(to, i) !== pkSlot(i)).length;
}
const bkPicked = f => Store.rows("items").filter(i => i.folder_id === f.id && pkSlot(i) != null);
/** Was this card's pocket picked by hand the last time the binder was for this set? */
const bkKept = (o, opts, i) => opts.layout === "set" && o.kept?.set === opts.set && o.kept.at?.[i.id] === pkSlot(i);
/** Change what a binder is for. No card leaves it. To "any cards": everything stays in the pocket it's in now. To a set, or
    sorted: cards in picked pockets stay in them, or with tidy they go where the new layout puts them. Offers Undo. */
function bkSave(id, opts, pockets, tidy = false) {
  const f = Store.get("folders", id), o = bkOpts(f), was = new Map(), move = (i, pocket) => { was.set(i.id, [i.pocket ?? null, i.pocket_pos ?? null]); Store.save("items", { ...i, pocket }); };
  if (o.kept && opts.layout !== "set") opts = { ...opts, kept: o.kept };
  if (o.layout === "set" && opts.layout !== "set") opts = { ...opts, kept: { set: o.set, at: Object.fromEntries(bkPicked(f).slice(0, 500).map(i => [i.id, pkSlot(i)])) } };
  if (opts.layout === "hand" && f.pockets && o.layout !== "hand") { const m = bkMap(f); for (const i of new Set([...m.at.values()].flat())) if (pkSlot(i) == null && !(opts.split && i.qty > 1)) move(i, pkVal(id, m.slots.get(i.id))); }
  else if (opts.layout !== "hand") { const to = { ...f, page_opts: opts }; for (const i of bkPicked(f)) if (pkAuto(to, i) === pkSlot(i) || (tidy && !bkKept(o, opts, i))) move(i, null); }
  Store.save("folders", { ...f, pockets, page_opts: opts }); IB.paged = true; IB.mode = "pages"; IB.page = 0; redraw();
  if (o.layout !== opts.layout || (o.set || "") !== (opts.set || o.set || "")) toastAct(opts.layout === "set" ? `This binder is for ${opts.set} now.` : "This binder takes any cards now.", "Undo", () => {
    for (const [k, [pocket, pocket_pos]] of was) { const i = Store.get("items", k); if (i) Store.save("items", { ...i, pocket, pocket_pos }); }
    const now = Store.get("folders", id); if (now) Store.save("folders", { ...now, pockets: f.pockets ?? null, page_opts: f.page_opts ?? null }); redraw(); });
}

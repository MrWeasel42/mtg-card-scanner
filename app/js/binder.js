/* Binders like the real thing: page 1 by itself on the right, then two pages side by side, turned like paper. A pocket
   can hold several cards (foil in front, the rest peeking out behind), and each binder is laid out one of three ways:
   set   every collector number of a set has its own pocket, with gaps for the cards you don't have
   sort  sorted, one after the other, no gaps
   hand  cards stay in the pocket you put them in; new ones take the next empty pocket
   In all three, a card put in a chosen pocket (items.pocket, see pkSlot in ui.js) stays in it.
   The layout is folders.page_opts: { layout, set, sort, dir, split }; split = every copy gets a pocket of its own. */
"use strict";

const bkOpts = f => ({ layout: "sort", sort: "set", dir: "asc", ...(f.page_opts || {}) });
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
  const m = bkMap(f), per = f.pockets, pages = Math.max(1, Math.ceil(m.n / per) + (m.n % per === 0 && bkOpts(f).layout === "hand" ? 1 : 0));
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
    return `<div class="pk ${xs ? "f" : ""}" onclick="pkTap(event,${s})" ${xs ? "" : `title="${IB.place ? "Put it here" : "Add a card to this pocket"}"`}>${xs ? pkCards(xs, S) : `<span class="pke">${s < inSet ? "#" + (s + 1) : ""}<b>+</b></span>`}</div>`; }).join("")}
    <div class="pno">Page ${p + 1}</div></div>`;
}
const bkSides = S => S.shown.map((p, k) => `<div class="bkp ${S.two ? k ? "r" : "l" : "one"}">${bkPage(p, S)}</div>`).join("");
function bkInner(S) {
  const { f, m, pages, shown, found, two } = S, o = bkOpts(f), real = shown.filter(p => p >= 0 && p < pages), first = two ? bkSpread(IB.page) <= 0 : IB.page <= 0, last = two ? bkSpread(IB.page) >= bkSpread(pages - 1) : IB.page >= pages - 1;
  const filled = m.at.size;
  const how = o.layout === "set" ? `${esc((o.set || "").toUpperCase())}: a pocket for every number` : o.layout === "hand" ? "Cards stay where you put them" : `Sorted by ${esc((IB_SORTS.find(s => s[0] === o.sort) || ["", "set"])[1].toLowerCase())}`;
  const mv = IB.place && Store.get("items", IB.place);
  return `${mv ? `<div class="bkmove">${icon("collection", "s")}<span class="grow">Tap the pocket for <b>${esc(mv.name)}</b>. Turn pages if you need to.</span><button class="btn text small" onclick="IB.place=null;bkPaint()">Cancel</button></div>` : ""}
    ${S.filtering ? `<div class="chips center" style="margin:4px 0 8px">${found.length ? `<span class="muted small" style="align-self:center">Found on page${found.length > 1 ? "s" : ""}:</span>${found.slice(0, 30).map(p => `<button class="chip ${shown.includes(p) ? "on" : ""}" onclick="bkGo(${p})">${p + 1}</button>`).join("")}` : `<span class="muted">No pockets match.</span>`}</div>` : ""}
    <div class="bk ${two ? "two" : ""}" id="bk"><button class="bkturn prev" ${first ? "disabled" : ""} onclick="bkTurn(-1)" title="Previous page (←)">${icon("chev")}</button><div class="bki">${bkSides(S)}</div><button class="bkturn next" ${last ? "disabled" : ""} onclick="bkTurn(1)" title="Next page (→)">${icon("chev")}</button></div>
    <div class="pnav"><span class="muted small bkcap">${how}</span><input type="range" min="0" max="${two ? bkSpread(pages - 1) : pages - 1}" value="${two ? bkSpread(IB.page) : IB.page}" aria-label="Page" oninput="bkSlide(+this.value)"><span class="muted small bkcap">${real.length > 1 ? "Pages" : "Page"} ${real.map(p => p + 1).join("–")} of ${pages} · ${filled.toLocaleString()} filled</span></div>`;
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
  $$("#bkwrap .bkcap").forEach((c, k) => { c.textContent = t.querySelectorAll(".bkcap")[k].textContent; });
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
  const c = e.target.closest("[data-item]"); if (c) return itemTap(c);
  if (IB.sel || Date.now() - DSEL.endedAt < 500) return;
  pkAdd(s);
}
/** Where a line would be if you hadn't picked its pocket: in a set binder, its number. */
const pkAuto = (f, i) => { const o = bkOpts(f), n = pkNumber(i); return o.layout === "set" && n && (i.set_code || "").toUpperCase() === (o.set || "").toUpperCase() ? n - 1 : null; };
/** What to save so line i sits in pocket s (nothing, when that's its own place anyway). */
const pkFor = (f, i, s) => s == null || pkAuto(f, i) === s ? null : pkVal(f.id, s);
/** Cards the layout put in pocket s stay there when another one joins them (a sorted binder would move them along). */
function pkHold(f, s, but = null) { for (const x of new Set(bkMap(f).at.get(s) || [])) if (x.id !== but && pkSlot(x) == null && pkAuto(f, x) !== s) Store.save("items", { ...x, pocket: pkVal(f.id, s) }); }
/** A line about to be saved with a chosen pocket: makes room for it, and returns what to save as its pocket. */
function pkPut(i) { const f = Store.get("folders", i.folder_id), s = f?.pockets ? pkSlot(i) : null; if (s == null) return null; pkHold(f, s, i.id); return pkFor(f, i, s); }
/** Add a card to pocket s. In a set binder an empty pocket already knows its card. */
async function pkAdd(s, any = false) {
  const f = Store.get("folders", IB.key); if (!f) return;
  const o = bkOpts(f), here = bkMap(f).at.get(s), title = `Add to ${bkWhere(f, s)}`;
  const added = i => { IB.show = i.id; bkPaint(); };
  const form = (c, back) => addSheet(c, { folder: f.id, dest: isWish({ folder_id: f.id }) ? "wishlist" : "collection", pocket: s, back, added, dock: true, top: `<div class="row" style="margin:0 0 12px;gap:8px"><span class="muted grow">${title[0].toUpperCase() + title.slice(1)}</span><button class="btn text small" data-a="other">A different card</button></div>`, other: () => pkAdd(s, true) });
  if (!any) {
    const known = here?.[0]?.card_id, inSet = o.layout === "set" && s < (setInfo(o.set)?.n || 0);
    if (known || inSet) { const c = await (known ? Cards.get(known) : Cards.printingAt(o.set, String(s + 1))).catch(() => null); if (route.v !== "folder" || IB.key !== f.id) return; if (c) return form(c); if (inSet) toast(`Couldn't look up ${o.set.toUpperCase()} #${s + 1}. Pick the card yourself.`); }
  }
  cardFind({ title, dock: true, onPick: c => form(c), more: (c, back) => form(c, back) });
}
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
  if (k === "add") return pkAdd(s);
  if (k === "front") Store.save("items", { ...i, pocket_pos: Math.min(...lines.map(x => x.pocket_pos || 0)) - 1 });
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
async function bkLayout(id = IB.key) {
  const f0 = Store.get("folders", id); if (!f0) return;
  if (!SETS_LIST) SETS_LIST = await Cards.sets().catch(() => null);
  const st = { ...bkOpts(f0), pockets: f0.pockets || 9 }; st.set = st.set || bkMainSet(f0);
  const opt = (k, t, sub) => `<button class="bkopt ${st.layout === k ? "on" : ""}" data-l="${k}"><b>${t}</b><span>${sub}</span></button>`;
  const body = () => `<div class="shead" style="margin:-14px -18px 14px">Binder pages</div>
    <div class="chips">${POCKETS.map(([n, l]) => `<button class="chip ${st.pockets === +n ? "on" : ""}" data-p="${n}">${+n ? l : "No pages"}</button>`).join("")}</div>
    ${st.pockets ? `<div class="hd" style="margin-top:16px">Which pocket a card goes in</div>
    ${opt("set", "A pocket for every collector number", "For collecting a set: cards you don't have leave a gap.")}
    ${st.layout === "set" ? `<label class="f" style="margin:4px 0 12px"><span>Set</span><input id="bl_set" list="bl_sets" autocomplete="off" value="${esc(st.set)}" placeholder="Set code or name"><datalist id="bl_sets">${(SETS_LIST || []).map(s => `<option value="${esc(s.code)}">${esc(s.name)}</option>`).join("")}</datalist></label>` : ""}
    ${opt("hand", "Where I put it", "Cards stay in their pocket. New ones take the next empty pocket, or the one you tap.")}
    ${opt("sort", "Sorted, no gaps", "One after the other; everything shifts over when you add a card.")}
    ${st.layout === "sort" ? `<div class="chips" style="margin:4px 0 12px">${IB_SORTS.filter(([k]) => !["edited", "printed", "change"].includes(k)).map(([k, l]) => `<button class="chip ${st.sort === k ? "on" : ""}" data-s="${k}">${l}${st.sort === k ? st.dir === "asc" ? " ↑" : " ↓" : ""}</button>`).join("")}</div>` : ""}
    ${st.layout === "set" ? "" : `<label class="row" style="gap:10px;margin-top:12px;cursor:pointer"><input type="checkbox" style="width:auto" id="bl_split" ${st.split ? "" : "checked"}><span>Copies of the same card share a pocket</span></label>`}` : ""}
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn text" data-a="x">Cancel</button><button class="btn primary" data-a="ok">Save</button></div>`;
  const read = () => { const s = $("#bl_set"), c = $("#bl_split"); if (s) st.set = s.value.trim(); if (c) st.split = !c.checked; };
  const d = sheet(body(), e => {
    const t = e.target.closest("button"); if (!t) return; read(); const { l, p, s, a } = t.dataset;
    if (a === "x") return closeSheet();
    if (l) st.layout = l; if (p) st.pockets = +p;
    if (s) { if (st.sort === s) st.dir = st.dir === "asc" ? "desc" : "asc"; else { st.sort = s; st.dir = ["name", "number", "set", "color", "mv"].includes(s) ? "asc" : "desc"; } }
    if (a !== "ok") { d.querySelector(".box").innerHTML = body(); return; }
    if (!st.pockets) { closeSheet(); Store.save("folders", { ...Store.get("folders", id), pockets: null }); IB.key = null; return redraw(); }
    let set = null;
    if (st.layout === "set") { const q = st.set.toLowerCase(), hit = (SETS_LIST || []).find(x => x.code.toLowerCase() === q) || (SETS_LIST || []).find(x => x.name.toLowerCase() === q) || (q && (SETS_LIST || []).find(x => x.name.toLowerCase().includes(q)));
      set = hit?.code || (!SETS_LIST && st.set.toUpperCase()); if (!set) return toast("Which set? Type its code, like LTR, or its name."); }
    closeSheet(); bkSave(id, { layout: st.layout, ...(set ? { set } : {}), sort: st.sort, dir: st.dir, ...(st.split && !set ? { split: true } : {}) }, st.pockets);
  });
}
/** Switching to "where I put it" starts from how the binder looks now. */
function bkSave(id, opts, pockets) {
  const f = Store.get("folders", id);
  if (opts.layout === "hand" && f.pockets && bkOpts(f).layout !== "hand") { const m = bkMap(f); for (const i of new Set([...m.at.values()].flat())) if (pkSlot(i) == null && !(opts.split && i.qty > 1)) Store.save("items", { ...i, pocket: pkVal(id, m.slots.get(i.id)) }); }
  Store.save("folders", { ...f, pockets, page_opts: opts }); IB.paged = true; IB.mode = "pages"; IB.page = 0; redraw();
}

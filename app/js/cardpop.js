/* The one card popup used everywhere (ManaBox style): the card big, swipe left/right through the list it came from,
   and a panel underneath. Every screen uses it; only what's in the panel and the buttons change.
   Decks: deckPeek · collection/binders/wishlists: itemPop · scan list: scanPop · any other card: viewCard. */
"use strict";

let CPOP = null;
/** o: { list: [{ key, img, back }], index, panel: key => html, act: (action, value, key) => void, onClose } */
function cardPop(o) {
  cardPopClose(true);
  const list = o.list.filter(x => x && x.key); if (!list.length) return;
  CPOP = { ...o, list, i: Math.max(0, Math.min(o.index || 0, list.length - 1)), t: null, flipped: false };
  const el = document.createElement("div"); el.className = "peek"; el.setAttribute("data-noswipe", "");
  el.innerHTML = `<div class="pk-strip">${list.map(x => `<div class="pk-c" data-k="${esc(x.key)}"><img src="${esc(x.img || "")}" alt="" loading="lazy">${x.back ? `<button class="pk-flip" data-flip="1">${icon("flip")}</button>` : ""}</div>`).join("")}</div><div class="pk-panel"></div>`;
  document.body.appendChild(el);
  const strip = el.querySelector(".pk-strip");
  requestAnimationFrame(() => { cardPopCenter(false); cardPopPanel(); });
  strip.addEventListener("scroll", () => { clearTimeout(CPOP?.t); if (!CPOP) return; CPOP.t = setTimeout(() => {
    const mid = strip.scrollLeft + strip.clientWidth / 2; let best = 0, bd = 1e9;
    [...strip.children].forEach((n, k) => { const dd = Math.abs(n.offsetLeft + n.clientWidth / 2 - mid); if (dd < bd) { bd = dd; best = k; } });
    if (CPOP && best !== CPOP.i) { CPOP.i = best; cardPopPanel(); } }, 70); }, { passive: true });
  el.addEventListener("click", e => {
    if (!CPOP) return;
    if (e.target === el || e.target === strip) return cardPopClose();
    const fl = e.target.closest("[data-flip]");
    if (fl) { const c = fl.closest(".pk-c"), x = CPOP.list.find(y => y.key === c.dataset.k), img = c.querySelector("img"); c.classList.toggle("back"); img.src = c.classList.contains("back") ? x.back : x.img; return; }
    const c = e.target.closest(".pk-c"); const k = c ? [...strip.children].indexOf(c) : -1;
    if (c && k !== CPOP.i) { CPOP.i = k; cardPopCenter(true); cardPopPanel(); return; }
    const a = e.target.closest("[data-a]"); if (a) CPOP.act?.(a.dataset.a, a.dataset.v, CPOP.list[CPOP.i].key);
  });
}
function cardPopCenter(smooth) { const s = $(".peek .pk-strip"), n = s?.children[CPOP.i]; if (n) s.scrollTo({ left: n.offsetLeft - (s.clientWidth - n.clientWidth) / 2, behavior: smooth ? "smooth" : "auto" }); }
const cardPopKey = () => CPOP?.list[CPOP.i]?.key;
function cardPopPanel() { const p = $(".peek .pk-panel"); if (p && CPOP) p.innerHTML = CPOP.panel(cardPopKey()) || ""; }
/** Close; onClose lets the screen behind refresh (redrawing while it's open would wipe it). */
function cardPopClose(silent = false) { const had = !!$(".peek"); $(".peek")?.remove(); const o = CPOP; CPOP = null; if (had && !silent) o?.onClose?.(); }
/** Drop the current card (deleted): moves to the next one, or closes when none are left. */
function cardPopDrop(key) {
  if (!CPOP) return; const k = CPOP.list.findIndex(x => x.key === key); if (k < 0) return;
  CPOP.list.splice(k, 1); $(".peek .pk-strip")?.children[k]?.remove();
  if (!CPOP.list.length) return cardPopClose();
  CPOP.i = Math.min(CPOP.i, CPOP.list.length - 1); cardPopCenter(false); cardPopPanel();
}
function cardPopImg(key, img, back = null) { const x = CPOP?.list.find(y => y.key === key); if (!x) return; x.img = img; x.back = back; const n = $(`.peek .pk-c[data-k="${CSS.escape(key)}"] img`); if (n) n.src = img; }
/** Shared pieces so every panel looks the same. */
const popQty = n => `<div class="q"><button class="ib" data-a="qty" data-v="-1">${icon("remove")}</button><b>${n}</b><button class="ib" data-a="qty" data-v="1">${icon("add")}</button></div>`;
const popActs = acts => `<div class="pk-acts">${acts.map(([a, ic, t, cls]) => `<button class="ib ${cls || ""}" data-a="${a}" title="${esc(t)}">${icon(ic)}</button>`).join("")}</div>`;
const popChip = (html, a = "", v = "") => `<button class="pchip" ${a ? `data-a="${a}" data-v="${esc(v)}"` : "disabled"}>${html}</button>`;
function popMoney(now, prev, qty = 1) {
  if (now == null) return `<b style="color:var(--blue)">MARKET</b> –`;
  const d = prev != null ? now - prev : 0, pct = prev ? d / prev * 100 : 0;
  return `<b style="color:var(--blue)">MARKET</b> ${money(now)}${prev != null && Math.abs(d) >= 0.01 ? ` <b style="color:${d > 0 ? "var(--green)" : "var(--red)"}">${d > 0 ? "+" : ""}${(d * qty).toFixed(2)} (${d > 0 ? "+" : ""}${Math.round(pct)}%)</b>` : ""}`;
}

// ------------------------------------------------------------------------------------------------ any card (search, card page, trade)
/** A card that isn't one of yours: the same popup, with share / add to deck / collection / wishlist. */
function viewCard(c, finish = "nonfoil", list = null) {
  const cards = list && list.length ? list : [c], idx = Math.max(0, cards.findIndex(x => x.id === c.id));
  const byKey = new Map(cards.map(x => [x.id, x]));
  cardPop({ list: cards.map(x => ({ key: x.id, img: x.image || cardImg(x.id), back: x.imageBack || null })), index: idx,
    panel: id => { const x = byKey.get(id), own = ownedCount(x.name);
      return `<div class="pk-n">${esc(x.name)}</div><div class="pk-set">${setIcon(x.setCode)} ${esc(x.setName || x.setCode)} <span class="muted">#${esc(x.number || "")}</span></div>
        <div class="pk-chips">${popChip(`${icon("inbox", "s")} ${own}`)}</div>
        <div class="pk-s">${popMoney(Cards.price(x, finish), null)}${x.prices?.usd_foil && finish === "nonfoil" ? ` <span class="warn" style="margin-left:10px">foil ${money(x.prices.usd_foil)}</span>` : ""}</div>
        ${popActs([["share", "share", "Share"], ["deck", "decks", "Add to a deck"], ["add", "libadd", "Add to collection"], ["wish", "wish", "Add to wishlist"], ...(route.v === "card" && route.arg === x.id ? [] : [["card", "info", "Card page"]])])}`; },
    act: (a, v, id) => { const x = byKey.get(id);
      if (a === "share") { const url = `https://scryfall.com/card/${x.setCode.toLowerCase()}/${x.number}`; if (navigator.share) navigator.share({ title: x.name, url }).catch(() => {}); else { navigator.clipboard?.writeText(url); toast("Link copied"); } }
      else if (a === "card") { cardPopClose(true); go("card", id); }
      else { cardPopClose(true); addSheet(x, { dest: a === "deck" ? "deck" : a === "wish" ? "wishlist" : "collection" }); } } });
}
function closeViewer() { $("#viewer")?.remove(); if (CPOP) cardPopClose(true); }

// ------------------------------------------------------------------------------------------------ collection lines
let IB_ORDER = [];
/** A collection line (any binder, box, wishlist): same popup, swipe through the lines on screen. */
function itemPop(id, order = null) {
  const ids = (order || (IB_ORDER.includes(id) ? IB_ORDER : [id])).filter(x => Store.get("items", x));
  cardPop({ list: ids.map(x => ({ key: x, img: cardImg(Store.get("items", x).card_id) })), index: Math.max(0, ids.indexOf(id)),
    panel: itemPanel, act: itemAct, onClose: () => { if (["folder", "collection", "home", "card"].includes(route.v)) redraw(); } });
}
function itemPanel(id) {
  const i = Store.get("items", id); if (!i) return "";
  const f = Store.get("folders", i.folder_id), own = ownedCount(i.name), when = i.created_at || i.added_at;
  const fin = i.finish && i.finish !== "nonfoil" ? `<span class="fbadge">${i.finish === "etched" ? "E" : "F"}</span>` : "";
  return `<div class="row" style="align-items:flex-start"><div class="grow" style="min-width:0">
      <div class="pk-n">${i.qty}× ${esc(i.name)} ${fin}</div>
      <div class="pk-set">${setIcon(i.set_code)} ${esc(i.set_name || (i.set_code || "").toUpperCase())} <span class="muted">#${esc(i.number || "")}</span></div></div>${popQty(i.qty)}</div>
    <div class="pk-chips">${popChip(esc((i.lang || "en").toUpperCase()), "edit")}${popChip(esc(COND_SHORT[i.condition] || "NM"), "cond")}${popChip(`${icon(KIND_ICON[f?.kind] || "inbox", "s")} ${esc(f ? f.name : "No binder")}`, "move")}${popChip(`${icon("inbox", "s")} ${own}`)}${MARKS.filter(([k]) => i[k]).map(([k, l]) => popChip(k === "signed" ? `${icon("edit", "s")} ${esc(signedText(i))}` : l, "edit")).join("")}${(i.tags || []).map(t => popChip("#" + esc(t), "edit")).join("")}</div>
    ${when ? `<div class="muted" style="margin-top:6px">Added on ${new Date(when).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}</div>` : ""}
    <div class="pk-s" style="margin-top:6px">${popMoney(i.price, i.price_prev, i.qty)}</div>
    ${popActs([["edit", "edit", "Edit"], ["move", "folder", "Move to a binder"], ["deck", "decks", "Add to a deck"], ["card", "info", "Card page"], ["sel", "checkc", "Select"], ["del", "trash", "Delete", "danger"]])}`;
}
async function itemAct(a, v, id) {
  const i = Store.get("items", id); if (!i) return;
  if (a === "qty") { const q = i.qty + +v;
    if (q <= 0) { if (!await confirmBox(`Delete ${i.name}?`, "Removes it from your collection.", "Delete")) return; Store.remove("items", id); toast("Deleted."); return cardPopDrop(id); }
    Store.save("items", { ...i, qty: q }); }
  else if (a === "del") { if (!await confirmBox(`Delete ${i.qty > 1 ? i.qty + "× " : ""}${i.name}?`, "Removes it from your collection.", "Delete")) return; Store.remove("items", id); toast("Deleted."); return cardPopDrop(id); }
  else if (a === "cond") { const c = await pick("Condition", CONDITIONS.map(x => [x, x]), i.condition); if (c) Store.save("items", { ...i, condition: c }); }
  else if (a === "move") { const to = await pickFolder("Move to", i.folder_id); if (to !== null) { Store.save("items", { ...i, folder_id: to || null, prev_folder_id: i.folder_id || null }); toast(`Moved to ${to ? folderName(to) : "no binder"}`); } }
  else if (a === "deck") { const c = await Cards.get(i.card_id); if (c) { cardPopClose(true); addSheet(c, { dest: "deck" }); } return; }
  else if (a === "card") { cardPopClose(true); return go("card", i.card_id); }
  else if (a === "edit") { cardPopClose(true); return editItem(id); }
  else if (a === "sel") { cardPopClose(true); if (route.v !== "folder") return; IB.sel = new Set([id]); return redraw(); }
  cardPopPanel();
}
/** Pick a binder/box/list ("" = no binder). Resolves null when cancelled. */
async function pickFolder(title, current) {
  const fs = folders().filter(f => f.kind !== "deckfolder");
  const v = await pick(title, [["-", "No binder", icon("inbox")], ...fs.map(f => [f.id, `${f.name} · ${KIND_LABEL[f.kind]}`, icon(KIND_ICON[f.kind] || "folder")])], current || "-");
  return v == null ? null : v === "-" ? "" : v;
}

// ------------------------------------------------------------------------------------------------ select many + delete
function ibSelToggle(id) { if (!IB.sel) IB.sel = new Set(); IB.sel.has(id) ? IB.sel.delete(id) : IB.sel.add(id); const n = document.querySelector(`[data-item="${id}"]`); if (n) n.classList.toggle("picked", IB.sel.has(id)); ibSelBar(); }
function ibSelAll() { const rows = ibRows(IB.key); const all = rows.every(i => IB.sel?.has(i.id)); IB.sel = all ? new Set() : new Set(rows.map(i => i.id)); redraw(); }
function ibSelBar() { const b = $("#selbar .n"); if (b) b.textContent = `${(IB.sel?.size || 0).toLocaleString()} selected`; }
function ibSelHtml() {
  if (!IB.sel) return "";
  const rows = ibRows(IB.key), all = rows.length && rows.every(i => IB.sel.has(i.id));
  return `<div id="selbar"><button class="ib" onclick="IB.sel=null;redraw()" title="Done">${icon("close")}</button><span class="n grow">${IB.sel.size.toLocaleString()} selected</span>
    <button class="btn text" onclick="ibSelAll()">${all ? "None" : `All ${rows.length.toLocaleString()}`}</button><button class="ib" onclick="ibSelMove()" title="Move to a binder">${icon("folder")}</button><button class="ib danger" onclick="ibSelDelete()" title="Delete">${icon("trash")}</button></div>`;
}
async function ibSelMove() {
  const ids = [...(IB.sel || [])].filter(id => Store.get("items", id)); if (!ids.length) return toast("Nothing selected.");
  const to = await pickFolder(`Move ${ids.length.toLocaleString()} lines to`, null); if (to === null) return;
  for (const id of ids) { const i = Store.get("items", id); Store.save("items", { ...i, folder_id: to || null, prev_folder_id: i.folder_id || null }); }
  toast(`Moved ${ids.length.toLocaleString()} lines to ${to ? folderName(to) : "no binder"}`); IB.sel = null; redraw();
}
async function ibSelDelete() {
  const ids = [...(IB.sel || [])].filter(id => Store.get("items", id)); if (!ids.length) return toast("Nothing selected.");
  const n = ids.reduce((t, id) => t + Store.get("items", id).qty, 0);
  if (!await confirmBox(`Delete ${n.toLocaleString()} cards?`, `${ids.length.toLocaleString()} collection lines are removed everywhere (phone, web and the sorter). This can't be undone.`, "Delete")) return;
  if (ids.length > 200) { const t = await ask(`Type DELETE to remove ${n.toLocaleString()} cards`, "", "DELETE"); if ((t || "").trim().toUpperCase() !== "DELETE") return toast("Not deleted."); }
  bulkRemove(ids); IB.sel = null; toast(`Deleted ${n.toLocaleString()} cards.`); redraw();
}
function bulkRemove(ids) { for (const id of ids) Store.remove("items", id); }
/** Collection ⋮ → Delete all cards: everything that isn't on a wishlist. */
async function clearCollection() {
  const ids = Store.rows("items").filter(i => !isWish(i)).map(i => i.id); if (!ids.length) return toast("Your collection is already empty.");
  const n = ids.reduce((t, id) => t + Store.get("items", id).qty, 0);
  if (!await confirmBox(`Delete your whole collection?`, `All ${n.toLocaleString()} cards (${ids.length.toLocaleString()} lines) are removed everywhere: phone, web and the sorter. Binders, decks and your wishlist stay. Export a CSV first if you might want them back.`, "Continue")) return;
  const t = await ask(`Type DELETE to remove all ${n.toLocaleString()} cards`, "", "DELETE"); if ((t || "").trim().toUpperCase() !== "DELETE") return toast("Not deleted.");
  bulkRemove(ids); toast(`Deleted ${n.toLocaleString()} cards.`); redraw();
}

// ------------------------------------------------------------------------------------------------ scan list
/** "Is this one signed?" for a scanned card. Resolves null when cancelled. */
async function signedAsk(cardId, x) {
  const v = await pick("Signed?", [["artist", "Signed by the artist"], ["other", "Signed by someone else…"], ["no", "Not signed"]], x.signed ? "" : "no");
  if (!v) return null;
  if (v === "no") return { signed: false, signed_by: "" };
  if (v === "artist") { const n = await artistOf(cardId); return { signed: true, signed_by: n ? `${n} (artist)` : "The artist" }; }
  const by = await ask("Who signed it?", x.signed_by || "", "e.g. Elijah Wood"); return by === null ? null : { signed: true, signed_by: by };
}
function scanPop(k) {
  cardPop({ list: SC.list.map((x, j) => ({ key: String(j), img: x.c.image || cardImg(x.c.id), back: x.c.imageBack || null })), index: k,
    panel: key => { const x = SC.list[+key]; if (!x) return "";
      return `<div class="row" style="align-items:flex-start"><div class="grow" style="min-width:0"><div class="pk-n">${x.qty}× ${esc(x.c.name)} ${x.finish !== "nonfoil" ? `<span class="fbadge">F</span>` : ""}</div>
          <div class="pk-set">${setIcon(x.c.setCode)} ${esc(x.c.setName || x.c.setCode)} <span class="muted">#${esc(x.c.number || "")}</span></div></div>${popQty(x.qty)}</div>
        <div class="pk-chips">${popChip(esc((x.lang || "en").toUpperCase()), "fix")}${popChip(esc(COND_SHORT[x.condition] || "NM"), "cond")}${popChip(FINISHES.find(f => f[0] === x.finish)?.[1] || "Normal", "fix")}${popChip(`${icon("inbox", "s")} ${ownedCount(x.c.name)}`)}${popChip(`${icon("edit", "s")} ${x.signed ? esc(signedText(x)) : "Signed?"}`, "signed")}${x.sure ? "" : `<span class="tag gold">check printing</span>`}</div>
        <div class="pk-s" style="margin-top:6px">${popMoney(Cards.price(x.c, x.finish), null)}</div>
        ${popActs([["fix", "edit", "Edit / change printing"], ["card", "info", "Card page"], ["del", "trash", "Remove from the scan list", "danger"]])}`; },
    act: async (a, v, key) => { const j = +key, x = SC.list[j]; if (!x) return;
      if (a === "qty") { x.qty += +v; if (x.qty <= 0) { SC.list.splice(j, 1); cardPopClose(); return; } }
      else if (a === "del") { SC.list.splice(j, 1); cardPopClose(); return; }
      else if (a === "cond") { const c = await pick("Condition", CONDITIONS.map(y => [y, y]), x.condition); if (c) x.condition = c; }
      else if (a === "signed") { const s = await signedAsk(x.c.id, x); if (s) Object.assign(x, s); }
      else if (a === "fix") { cardPopClose(true); return scanFix(j); }
      else if (a === "card") { cardPopClose(true); return go("card", x.c.id); }
      cardPopPanel(); },
    onClose: () => { if (route.v === "scan") redraw(); } });
}
/** Tap a collection card anywhere: the popup, swiping through the cards on screen in order (select mode: toggles). */
function itemTap(el) {
  if (Date.now() - DSEL.endedAt < 500) return;                   // the tap that ends a drag-select
  const id = el.dataset.item;
  if (route.v === "folder" && IB.sel) return ibSelToggle(id);
  const order = [...new Set([...document.querySelectorAll("main [data-item]")].map(e => e.dataset.item))];
  itemPop(id, order);
}
/** Long-press a card in a binder: start selecting. */
function itemHold(el, e) {
  if (Date.now() - DSEL.lastTouch < 2000) { e.preventDefault(); return false; }   // touch: the drag-select handles it
  if (route.v !== "folder") return true;
  e.preventDefault(); if (!IB.sel) { IB.sel = new Set([el.dataset.item]); redraw(); } else ibSelToggle(el.dataset.item);
  return false;
}

// ------------------------------------------------------------------------------------------------ trade lines
function tradePop(side, k) {
  const keys = TR.sides[side].map((x, j) => `${side}:${j}`);
  const get = key => { const [s, j] = key.split(":").map(Number); return TR.sides[s][j]; };
  cardPop({ list: keys.map(key => { const x = get(key); return { key, img: x.c.image || cardImg(x.c.id), back: x.c.imageBack || null }; }), index: k,
    panel: key => { const x = get(key); if (!x) return "";
      return `<div class="row" style="align-items:flex-start"><div class="grow" style="min-width:0"><div class="pk-n">${x.qty}× ${esc(x.c.name)} ${x.finish !== "nonfoil" ? `<span class="fbadge">F</span>` : ""}</div>
          <div class="pk-set">${setIcon(x.c.setCode)} ${esc(x.c.setName || x.c.setCode)} <span class="muted">#${esc(x.c.number || "")}</span></div></div>${popQty(x.qty)}</div>
        <div class="pk-chips">${popChip(x.finish === "nonfoil" ? "Normal" : "Foil", "fin")}${popChip(esc(TR.names[side]))}${popChip(`${icon("inbox", "s")} ${ownedCount(x.c.name)}`)}</div>
        <div class="pk-s" style="margin-top:6px"><b style="color:var(--blue)">TRADE VALUE</b> ${trMoney(trPrice(x))}</div>
        ${popActs([["print", "swap", "Change printing"], ["move", "share", `Move to "${TR.names[1 - side]}"`], ["card", "info", "Card page"], ["rm", "trash", "Remove", "danger"]])}`; },
    act: async (a, v, key) => { const [s, j] = key.split(":").map(Number), x = TR.sides[s][j]; if (!x) return;
      if (a === "qty") { x.qty += +v; if (x.qty <= 0) { TR.sides[s].splice(j, 1); tradeSave(); return cardPopClose(); } }
      else if (a === "rm") { TR.sides[s].splice(j, 1); tradeSave(); return cardPopClose(); }
      else if (a === "move") { TR.sides[s].splice(j, 1); TR.sides[1 - s].push(x); tradeSave(); toast(`Moved to ${TR.names[1 - s]}`); return cardPopClose(); }
      else if (a === "fin") x.finish = x.finish === "nonfoil" ? "foil" : "nonfoil";
      else if (a === "card") { cardPopClose(true); return go("card", x.c.id); }
      else if (a === "print") { const ps = await Cards.printings(x.c.name).catch(() => []); const id = await pickPrinting(ps, x.c.id, p => trMoney(trPrice({ c: p, finish: x.finish }))); const c2 = id && ps.find(p => p.id === id); if (c2) { x.c = c2; cardPopImg(key, c2.image || cardImg(c2.id), c2.imageBack || null); } }
      tradeSave(); cardPopPanel(); },
    onClose: () => { if (route.v === "trade") redraw(); } });
}

// ------------------------------------------------------------------------------------------------ long-press + drag to select (like a phone's photo gallery)
// Hold a card ~0.4 s to start selecting, then slide your finger: everything between the first card and the one under
// your finger gets selected (or unselected, if you started on a selected card). Near the top/bottom edge it scrolls.
const DSEL = { timer: null, active: false, x: 0, y: 0, ids: [], anchor: -1, cur: -1, mode: true, base: null, raf: 0, endedAt: 0, lastTouch: 0 };
function dselItems() { return [...document.querySelectorAll("main [data-item]")]; }
function dselPaint() { for (const n of dselItems()) n.classList.toggle("picked", !!IB.sel?.has(n.dataset.item)); ibSelBar(); }
function dselStart(el) {
  DSEL.timer = null;
  if (!document.body.contains(el)) return;
  if (!IB.sel) { IB.sel = new Set();
    // show the selection bar without redrawing (a redraw would cut off the finger's touch)
    const m = $("main"); if (m && !$("#selbar")) m.insertAdjacentHTML("afterbegin", ibSelHtml()); const f = $("main .fabs"); if (f) f.style.display = "none"; }
  DSEL.ids = dselItems().map(n => n.dataset.item); DSEL.anchor = DSEL.ids.indexOf(el.dataset.item); DSEL.cur = -1;
  DSEL.mode = !IB.sel.has(el.dataset.item); DSEL.base = new Set(IB.sel); DSEL.active = true;
  try { navigator.vibrate?.(15); } catch { /* no vibration */ }
  dselAt(DSEL.x, DSEL.y, el); dselScroll();
}
function dselAt(x, y, el = null) {
  el = el || document.elementFromPoint(x, y)?.closest("main [data-item]"); if (!el) return;
  const i = DSEL.ids.indexOf(el.dataset.item); if (i < 0 || i === DSEL.cur) return; DSEL.cur = i;
  const s = new Set(DSEL.base), [a, b] = [Math.min(DSEL.anchor, i), Math.max(DSEL.anchor, i)];
  for (let k = a; k <= b; k++) DSEL.mode ? s.add(DSEL.ids[k]) : s.delete(DSEL.ids[k]);
  IB.sel = s; dselPaint();
}
function dselScroll() {
  cancelAnimationFrame(DSEL.raf); if (!DSEL.active) return;
  const edge = 90, bottom = innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav")) || 76) - 20;
  const v = DSEL.y < edge + 60 ? -Math.ceil((edge + 60 - DSEL.y) / 6) : DSEL.y > bottom - edge ? Math.ceil((DSEL.y - (bottom - edge)) / 6) : 0;
  if (v) { window.scrollBy(0, v); dselAt(DSEL.x, DSEL.y); }
  DSEL.raf = requestAnimationFrame(dselScroll);
}
document.addEventListener("touchstart", e => {
  if (route.v !== "folder" || e.touches.length !== 1) return;
  const el = e.target.closest("main [data-item]"); if (!el) return;
  const t = e.touches[0]; DSEL.x = t.clientX; DSEL.y = t.clientY; DSEL.lastTouch = Date.now();
  clearTimeout(DSEL.timer); DSEL.timer = setTimeout(() => dselStart(el), 420);
}, { passive: true, capture: true });
document.addEventListener("touchmove", e => {
  const t = e.touches[0]; if (!t) return;
  if (DSEL.timer && !DSEL.active) { if (Math.hypot(t.clientX - DSEL.x, t.clientY - DSEL.y) > 10) { clearTimeout(DSEL.timer); DSEL.timer = null; } return; }
  if (!DSEL.active) return;
  e.preventDefault(); e.stopPropagation(); DSEL.x = t.clientX; DSEL.y = t.clientY; dselAt(t.clientX, t.clientY);
}, { passive: false, capture: true });
const dselEnd = e => { clearTimeout(DSEL.timer); DSEL.timer = null;
  if (DSEL.active) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); DSEL.active = false; DSEL.endedAt = Date.now(); cancelAnimationFrame(DSEL.raf); redraw(); } };
document.addEventListener("touchend", dselEnd, { capture: true });
document.addEventListener("touchcancel", dselEnd, { capture: true });

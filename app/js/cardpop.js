/* The one card popup used everywhere: one card at a time, turned like the pages of a book (the buttons on each side, the
   left / right arrow keys, or a swipe on the phone) through the list it came from, and a panel underneath, together
   in the middle of the screen. Every screen uses it; only what's in the panel and the buttons change.
   Decks: deckPeek · collection/binders/wishlists: itemPop · scan list: scanPop · any other card: viewCard. */
"use strict";

let CPOP = null;
/** o: { list: [{ key, img, back }], index, panel: key => html, act: (action, value, key) => void, onClose } */
function cardPop(o) {
  cardPopClose(true);
  const list = o.list.filter(x => x && x.key); if (!list.length) return;
  CPOP = { ...o, list, i: Math.max(0, Math.min(o.index || 0, list.length - 1)), t: null };
  const el = document.createElement("div"); el.className = "peek"; el.setAttribute("data-noswipe", "");
  el.innerHTML = `<div class="pk-stage"><div class="pk-strip">${list.map(x => `<div class="pk-c" data-k="${esc(x.key)}"><div class="pk-card"><img src="${esc(x.img || "")}" alt="" loading="lazy">${x.back ? `<button class="pk-flip" data-flip="1" title="Other side">${icon("flip")}</button>` : ""}</div></div>`).join("")}</div>
      <button class="pk-turn prev" data-turn="-1" title="Previous card (←)" aria-label="Previous card">${icon("chev")}</button><button class="pk-turn next" data-turn="1" title="Next card (→)" aria-label="Next card">${icon("chev")}</button>
      <div class="pk-count"></div></div><div class="pk-panel"></div>`;
  document.body.appendChild(el);
  const strip = el.querySelector(".pk-strip");
  requestAnimationFrame(() => { if (!CPOP) return; cardPopPanel(); cardPopCenter(); });
  strip.addEventListener("scroll", () => { clearTimeout(CPOP?.t); if (!CPOP) return; CPOP.t = setTimeout(() => {   // a swipe settled on another page
    if (!CPOP || !strip.clientWidth) return;
    const k = Math.max(0, Math.min(CPOP.list.length - 1, Math.round(strip.scrollLeft / strip.clientWidth)));
    if (k !== CPOP.i) { CPOP.i = k; cardPopPanel(); } }, 70); }, { passive: true });
  el.addEventListener("click", e => {
    if (!CPOP) return;
    const turn = e.target.closest("[data-turn]"); if (turn) return cardPopTurn(+turn.dataset.turn);
    const fl = e.target.closest("[data-flip]");
    if (fl) { const c = fl.closest(".pk-c"), x = CPOP.list.find(y => y.key === c.dataset.k), img = c.querySelector("img"); c.classList.toggle("back"); img.src = c.classList.contains("back") ? x.back : x.img; return; }
    if (e.target === el || e.target.closest(".pk-stage") && !e.target.closest(".pk-card")) return cardPopClose();
    const a = e.target.closest("[data-a]"); if (a) CPOP.act?.(a.dataset.a, a.dataset.v, CPOP.list[CPOP.i].key);
  });
}
/** Turn one page: +1 next, -1 previous. The leaving (or returning) card swings on its spine edge. */
function cardPopTurn(d) {
  const strip = $(".peek .pk-strip"); if (!CPOP || !strip) return;
  const k = CPOP.i + d; if (k < 0 || k >= CPOP.list.length) return;
  $$(".peek .pk-leaf").forEach(n => n.remove());
  const leaf = strip.children[d > 0 ? CPOP.i : k].querySelector(".pk-card").cloneNode(true);
  leaf.classList.add("pk-leaf", d > 0 ? "out" : "in"); leaf.querySelector("img").loading = "eager";
  leaf.addEventListener("animationend", () => leaf.remove());
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (d < 0 && !still) {                                   // going back: the old card stays put until the page lands on it
    const under = strip.children[CPOP.i].querySelector(".pk-card").cloneNode(true); under.classList.add("pk-leaf", "stay");
    leaf.addEventListener("animationend", () => under.remove()); strip.parentElement.append(under);
  }
  CPOP.i = k; cardPopCenter(); cardPopPanel();
  if (!still) strip.parentElement.append(leaf);
}
document.addEventListener("keydown", e => {
  if (!CPOP || !$(".peek") || $("#sheet") || e.target.closest?.("input,textarea,select") || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); cardPopTurn(e.key === "ArrowRight" ? 1 : -1); }
  else if (e.key === "Escape") { e.preventDefault(); cardPopClose(); }
});
window.addEventListener("resize", () => { if (!CPOP || !$(".peek")) return; CPOP.ph = 0; $(".peek .pk-panel").style.minHeight = ""; cardPopPanel(); cardPopCenter(); });
function cardPopCenter() { const s = $(".peek .pk-strip"); if (s && CPOP) s.scrollTo({ left: CPOP.i * s.clientWidth, behavior: "instant" }); }
const cardPopKey = () => CPOP?.list[CPOP.i]?.key;
function cardPopPanel() {
  const p = $(".peek .pk-panel"); if (!p || !CPOP) return;
  p.innerHTML = CPOP.panel(cardPopKey()) || "";
  // the panel only ever grows, so the card and the side buttons stay put from page to page; the card fits what's left
  CPOP.ph = Math.max(CPOP.ph || 0, p.offsetHeight); p.style.minHeight = CPOP.ph + "px";
  const el = $(".peek"); el.style.setProperty("--room", el.clientHeight - parseFloat(getComputedStyle(el).paddingTop) - CPOP.ph + "px");
  const n = CPOP.list.length, i = CPOP.i;
  $(".peek .prev").hidden = $(".peek .next").hidden = $(".peek .pk-count").hidden = n < 2;
  $(".peek .prev").disabled = i <= 0; $(".peek .next").disabled = i >= n - 1; $(".peek .pk-count").textContent = `${i + 1} of ${n}`;
  for (const k of [i - 1, i + 1]) if (CPOP.list[k]?.img) new Image().src = CPOP.list[k].img;      // so the next page is ready
}
/** Close; onClose lets the screen behind refresh (redrawing while it's open would wipe it). */
function cardPopClose(silent = false) { const had = !!$(".peek"); $(".peek")?.remove(); const o = CPOP; CPOP = null; if (had && !silent) o?.onClose?.(); }
/** Drop the current card (deleted): moves to the next one, or closes when none are left. */
function cardPopDrop(key) {
  if (!CPOP) return; const k = CPOP.list.findIndex(x => x.key === key); if (k < 0) return;
  CPOP.list.splice(k, 1); $(".peek .pk-strip")?.children[k]?.remove();
  if (!CPOP.list.length) return cardPopClose();
  CPOP.i = Math.min(CPOP.i, CPOP.list.length - 1); cardPopCenter(); cardPopPanel();
}
function cardPopImg(key, img, back = null) { const x = CPOP?.list.find(y => y.key === key); if (!x) return; x.img = img; x.back = back; const n = $(`.peek .pk-c[data-k="${CSS.escape(key)}"] img`); if (n) n.src = img; }
/** Shared pieces so every panel looks the same. */
const popQty = n => `<div class="q"><button class="ib" data-a="qty" data-v="-1" title="One less">${icon("remove")}</button><b>${n}</b><button class="ib" data-a="qty" data-v="1" title="One more">${icon("add")}</button></div>`;
const popActs = acts => `<div class="pk-acts">${acts.map(([a, ic, t, cls]) => `<button class="ib ${cls || ""}" data-a="${a}" title="${esc(t)}">${icon(ic)}</button>`).join("")}</div>`;
const popChip = (html, a = "", v = "", tip = "") => `<button class="pchip" ${tip ? `title="${esc(tip)}"` : ""} ${a ? `data-a="${a}" data-v="${esc(v)}"` : "disabled"}>${html}</button>`;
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
    panel: id => { const x = byKey.get(id);
      return `<div class="pk-n">${esc(x.name)}</div>${altTag(x)}<div class="pk-set">${setIcon(x.setCode)} ${esc(x.setName || x.setCode)} <span class="muted">#${esc(x.number || "")}</span></div>
        <div class="pk-chips">${ownPop(x, finish)}${copyText(x.name, x) ? popChip(copyText(x.name, x)) : ""}</div>
        <div class="pk-s">${popMoney(Cards.price(x, finish), null)}${x.prices?.usd_foil && finish === "nonfoil" ? ` <span class="warn" style="margin-left:10px">foil ${money(x.prices.usd_foil)}</span>` : ""}</div>
        ${popActs([["share", "share", "Share"], ["deck", "decks", "Add to a deck"], ["add", "libadd", "Add to collection"], ["wish", "wish", "Add to wishlist"], ...(route.v === "card" && route.arg === x.id ? [] : [["card", "info", "Card page: every version, rulings and prices"]])])}`; },
    act: (a, v, id) => cardAct(a, byKey.get(id)) });
}
/** What the popup's buttons do for a card that isn't one of yours. */
function cardAct(a, x, finish) {
  if (a === "share") { const url = `https://scryfall.com/card/${x.setCode.toLowerCase()}/${x.number}`; if (navigator.share) navigator.share({ title: x.name, url }).catch(() => {}); else { navigator.clipboard?.writeText(url); toast("Link copied"); } }
  else if (a === "card") { cardPopClose(true); go("card", x.id); }
  else { cardPopClose(true); addSheet(x, { dest: a === "deck" ? "deck" : a === "wish" ? "wishlist" : "collection", finish }); }
}
function closeViewer() { $("#viewer")?.remove(); if (CPOP) cardPopClose(true); }

// ------------------------------------------------------------------------------------------------ quick add (card page and each version line)
/** Adding to the collection (or a binder or box in it) opens the add screen, for what you paid, how you got it and so on. A deck,
    list or wishlist takes one copy of exactly this printing. [key, icon, label, folder kinds, kind of a new one] */
const QUICK = [["coll", "libadd", "Collection"], ["deck", "decks", "Deck"], ["list", "list", "List", ["list"], "list"], ["binder", "collection", "Binder", ["binder", "trade"], "binder"], ["box", "box", "Box", ["box"], "box"], ["wish", "wish", "Wishlist", ["wishlist"], "wishlist"]];
const quickTo = ([k, , l]) => k === "coll" ? "Add to my collection" : `Add to a ${l.toLowerCase()}`;
const quickFinish = c => !c.finishes?.length || c.finishes.includes("nonfoil") ? "nonfoil" : c.finishes[0];
async function quickAdd(c, to) {
  if (!c) return;
  const [, ic, label, kinds, newKind] = QUICK.find(q => q[0] === to);
  if (to === "coll") {
    return addSheet(c);
  } else if (to === "deck") {
    const ds = Store.rows("decks").sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
    let id = await pick("Add to a deck", [...ds.map(d => [d.id, `${esc(d.name)} <small class="muted">· ${fmtLabel(d.format)}</small>`, icon("decks")]), ["new", "New deck…", icon("add")]], ""); if (!id) return;
    if (id === "new") { const n = await ask("New deck name"); if (!n) return; id = Store.save("decks", { name: n, format: "commander" }).id; }
    await quickDeck(c, id);
  } else {
    const fs = folders().filter(f => kinds.includes(f.kind));
    let id = to === "wish" && fs.length < 2 ? wishFolder() : await pick(to === "wish" ? "Add to a wishlist" : `Add to a ${label.toLowerCase()}`, [...fs.map(f => [f.id, esc(f.name), icon(KIND_ICON[f.kind] || ic)]), ["new", `New ${label.toLowerCase()}…`, icon("add")]], ""); if (!id) return;
    if (id === "new") { const n = await ask(`New ${label.toLowerCase()} name`); if (!n) return; id = Store.save("folders", { name: n, kind: newKind }).id; }
    if (to === "binder" || to === "box") return addSheet(c, { folder: id });
    const fin = quickFinish(c); addCopies(c, { finish: fin, folder_id: id });
    toast(`Added ${c.name} (${c.setCode} #${c.number}${fin === "nonfoil" ? "" : ", " + fin}) to ${folderName(id)}`);
  }
  if (route.v === "card") redraw();
}
/** Add this exact printing to a deck. If the deck already runs the card, offer to switch it to this printing. */
async function quickDeck(c, id) {
  const d = Store.get("decks", id), rows = deckCards(id).filter(x => x.name === c.name && x.board !== "maybe"), other = rows.find(x => x.card_id !== c.id), same = rows.find(x => x.card_id === c.id);
  const one = CMD_FMTS.includes(d.format) && copyLimit({ name: c.name, type_line: c.typeLine }, c) === 1;
  if (same && one) return toast(`${c.name} is already in ${d.name}.`);
  if (other && !same) {
    const v = await pick(`${c.name} is already in ${d.name}`, [["swap", "Use this printing instead", icon("swap")], ["add", "Add another copy", icon("add")]], ""); if (!v) return;
    if (v === "swap") { deckOne(other, { card_id: c.id }, `${d.name} now uses ${c.setCode} #${c.number}`); return; }
  }
  if (same) Store.save("deck_cards", { ...same, qty: same.qty + 1 });
  else Store.save("deck_cards", { deck_id: id, card_id: c.id, name: c.name, qty: 1, board: "main", mana_value: c.manaValue ?? null, type_line: c.typeLine || "", colors: c.colorIdentity || c.colors || "" });
  toast(`Added ${c.name} (${c.setCode} #${c.number}) to ${d.name}`);
}
/** The "..." on a version line: the same choices for that exact printing. */
async function quickMenu(c) {
  if (!c) return;
  const k = await menu(`${c.setName || c.setCode} #${c.number}`, [...QUICK.map(q => [q[0], q[1], quickTo(q)]), ["trade", "swap", "Add to trade"], ["view", "flip", "View card"]]);
  if (k === "view") viewCard(c, "nonfoil", CP.prints);
  else if (k === "trade") { const s = TR.active || 0; tradePush(s, c, quickFinish(c)); toast(`Added to the trade: ${TR.names[s]}`); }
  else if (k) quickAdd(c, k);
}
const quickBar = () => `<div class="qadd"><span class="muted small">Add to</span>${QUICK.map(([k, ic, l]) => `<button class="chip" onclick="quickAdd(CP.c,'${k}')" title="${k === "coll" ? "Add this printing to your collection: what you paid, how you got it, condition…" : `Add this printing to a ${l.toLowerCase()}`}">${icon(ic, "s")} ${l}</button>`).join("")}</div>`;

// ------------------------------------------------------------------------------------------------ collection lines
let IB_ORDER = [];
/** A collection line (any binder, box, wishlist): same popup, swipe through the lines on screen. */
function itemPop(id, order = null) {
  const ids = (order || (IB_ORDER.includes(id) ? IB_ORDER : [id])).filter(x => Store.get("items", x));
  cardPop({ list: ids.map(x => ({ key: x, img: cardImg(Store.get("items", x).card_id) })), index: Math.max(0, ids.indexOf(id)),
    panel: itemPanel, act: itemAct, onClose: () => { if (["folder", "collection", "home", "card", "opened"].includes(route.v)) redraw(); } });
}
function itemPanel(id) {
  const i = Store.get("items", id); if (!i) return "";
  const f = Store.get("folders", i.folder_id), pk = f?.pockets ? pkOf(i) : null, when = i.created_at || i.added_at;
  const fin = i.finish && i.finish !== "nonfoil" ? `<span class="fbadge">${i.finish === "etched" ? "E" : "F"}</span>` : "";
  return `<div class="row" style="align-items:flex-start"><div class="grow" style="min-width:0">
      <div class="pk-n">${i.qty}× ${esc(i.name)} ${fin}</div>
      <div class="pk-set">${setIcon(i.set_code)} ${esc(i.set_name || (i.set_code || "").toUpperCase())} <span class="muted">#${esc(i.number || "")}</span></div></div>${popQty(i.qty)}</div>
    <div class="pk-chips">${popChip(esc((i.lang || "en").toUpperCase()), "edit", "", "Language: click to edit")}${popChip(esc(COND_SHORT[i.condition] || "NM"), "cond", "", `Condition: ${i.condition || "Near Mint"}. Click to change`)}${popChip(FINISHES.find(x => x[0] === (i.finish || "nonfoil"))?.[1] || "Normal", "fin", "", "Finish: click to switch between normal and foil")}${popChip(`${icon(KIND_ICON[f?.kind] || "inbox", "s")} ${esc(f ? f.name : "No binder")}`, "move", "", "Where it is: click to move it")}${pk == null ? "" : popChip(`Page ${Math.floor(pk / f.pockets) + 1}, pocket ${pk % f.pockets + 1}`, "pocket", "", "Its place in the binder: click to move it, or to add a card to this pocket")}${ownPop(itemAsCard(i), i.finish, i.id)}${MARKS.filter(([k]) => i[k]).map(([k, l]) => popChip(k === "signed" ? `${icon("edit", "s")} ${esc(signedText(i))}` : l, "edit")).join("")}${(i.tags || []).map(t => popChip("#" + esc(t), "edit", "", "Tag: click to edit")).join("")}</div>
    ${gotLine(i)}
    ${when ? `<div class="muted" style="margin-top:6px">Added on ${new Date(when).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}</div>` : ""}
    <div class="pk-s" style="margin-top:6px">${popMoney(i.price, i.price_prev, i.qty)}</div>${isPlayed(i) ? `<div class="muted small">${esc(condNote(i.card_id, i.finish, i.condition, i.lang))}</div>` : ""}
    ${popActs([["edit", "edit", "Edit"], ["move", "folder", "Move to a binder"], ...(pk == null ? [] : [["pocket", "book", "Its pocket: add a card to it, or move this one to another"]]), ["deck", "decks", "Add to a deck"], ["card", "info", "Card page: every version, rulings and prices"], ["sel", "checkc", "Select it, then pick more to move or delete"], ["del", "trash", "Delete", "danger"]])}`;
}
async function itemAct(a, v, id) {
  const i = Store.get("items", id); if (!i) return;
  if (a === "qty") { const q = i.qty + +v;
    if (q <= 0) { if (!await confirmBox(`Delete ${i.name}?`, "Removes it from your collection.", "Delete")) return; Store.remove("items", id); toast("Deleted."); itemBehind(); return cardPopDrop(id); }
    Store.save("items", { ...i, qty: q }); }
  else if (a === "del" && i.qty > 1) { const gone = await dropCopies("items", i, "Delete"); if (!gone) return; itemBehind(); if (gone >= i.qty) return cardPopDrop(id); }
  else if (a === "del") { if (!await confirmBox(`Delete ${i.name}?`, "Removes it from your collection.", "Delete")) return; Store.remove("items", id); toast("Deleted."); itemBehind(); return cardPopDrop(id); }
  else if (a === "cond") { const c = await pick("Condition", CONDITIONS.map(x => [x, x]), i.condition); if (c && c !== i.condition) return itemOnePop(i, { condition: c }, `${i.name} is now ${COND_SHORT[c]}`); }
  else if (a === "fin") { await finishLoad(i.card_id); const c = IBC.get(i.card_id), fin = nextFin(c, i.finish || "nonfoil"); if (!c) return toast("Couldn't look this card up. Try again in a moment."); if (fin === (i.finish || "nonfoil")) return toast(`This printing only comes in ${finWord(fin)}.`); return itemOnePop(i, { finish: fin }, `${i.name} is now ${finWord(fin)}`); }
  else if (a === "pocket") return pkMenu(id);
  else if (a === "move") { const to = await pickFolder("Move to", i.folder_id); if (to !== null && (to || null) !== (i.folder_id || null)) return itemOnePop(i, { folder_id: to || null, prev_folder_id: i.folder_id || null }, `Moved ${i.name} to ${to ? folderName(to) : "no binder"}`); }
  else if (a === "deck") { const c = await Cards.get(i.card_id); if (c) { cardPopClose(true); addSheet(c, { dest: "deck" }); } return; }
  else if (a === "card") { cardPopClose(true); return go("card", i.card_id); }
  else if (a === "edit") { cardPopClose(true); return editItem(id); }
  else if (a === "from") return gotFrom(i);
  else if (a === "sel") { cardPopClose(true); if (route.v !== "folder") return; IB.sel = new Set([id]); return redraw(); }
  itemBehind(); cardPopPanel();
}
/** One copy of a line changes and the popup follows it. A new finish or condition takes that one's price. */
function itemOnePop(i, to, said) {
  if ("finish" in to || "condition" in to) { const { price, price_prev, price_at } = finishReprice({ ...i, ...to }); to = { ...to, price, price_prev, price_at, ...("finish" in to && i.acquired_value != null ? { acquired_value: price } : {}) }; }
  const order = CPOP?.list.map(x => x.key) || [i.id], fill = l => { if (l && l.price == null) finishFill([l]); };
  const line = itemSet(i, to, 1); fill(line);
  oneDone("items", i, said, now => { fill(itemSet(now, to)); cardPopClose(true); redraw(); });
  itemBehind(); if (line.id === i.id) return cardPopPanel();
  const k = order.indexOf(i.id); if (!order.includes(line.id)) order.splice(k + 1, 0, line.id);
  cardPopClose(true); itemPop(line.id, order);
}
/** Delete one copy of a line, or all of them. Resolves with how many went (0 = cancelled). */
async function dropCopies(table, row, title) {
  const v = row.qty < 2 ? "1" : await pick(`${title}: ${row.name}`, [["1", "Just 1 copy"], ["all", `All ${row.qty} copies`]], ""); if (!v) return 0;
  const n = v === "all" ? row.qty : 1; n >= row.qty ? Store.remove(table, row.id) : Store.save(table, { ...row, qty: row.qty - n });
  toast(`${table === "items" ? "Deleted" : "Removed"} ${n > 1 ? n + "× " : ""}${row.name}`); return n;
}
/** The list behind the popup follows what you change in it, so the two always show the same cards. */
function itemBehind() { if (["folder", "collection", "home", "card", "opened"].includes(route.v)) redrawBehind(); }
/** Pick a binder/box/list ("" = no binder). Resolves null when cancelled. */
async function pickFolder(title, current) {
  const fs = folders().filter(f => f.kind !== "deckfolder");
  const v = await pick(title, [["-", "No binder", icon("inbox")], ...fs.map(f => [f.id, `${f.name} · ${KIND_LABEL[f.kind]}`, icon(KIND_ICON[f.kind] || "folder")])], current || "-");
  return v == null ? null : v === "-" ? "" : v;
}

// ------------------------------------------------------------------------------------------------ select many + delete
function ibSelToggle(id) { if (!IB.sel) IB.sel = new Set(); IB.sel.has(id) ? IB.sel.delete(id) : IB.sel.add(id); document.querySelectorAll(`[data-item="${id}"]`).forEach(n => n.classList.toggle("picked", IB.sel.has(id))); ibSelBar(); }
function ibSelAll() { const rows = ibRows(IB.key); const all = rows.every(i => IB.sel?.has(i.id)); IB.sel = all ? new Set() : new Set(rows.map(i => i.id)); redraw(); }
function ibSelBar() { const b = $("#selbar .n"); if (b) b.textContent = `${(IB.sel?.size || 0).toLocaleString()} selected`; }
function ibSelHtml() {
  if (!IB.sel) return "";
  const rows = ibRows(IB.key), all = rows.length && rows.every(i => IB.sel.has(i.id));
  return `<div id="selbar"><button class="ib" onclick="IB.sel=null;redraw()" title="Stop selecting">${icon("close")}</button><span class="n grow">${IB.sel.size.toLocaleString()} selected</span>
    <button class="btn text" onclick="ibSelAll()" title="${all ? "Unselect every card" : "Select every card here"}">${all ? "None" : `All ${rows.length.toLocaleString()}`}</button><button class="ib" onclick="ibSelMove()" title="Move to a binder">${icon("folder")}</button><button class="ib danger" onclick="ibSelDelete()" title="Delete">${icon("trash")}</button></div>`;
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
        <div class="pk-chips">${popChip(esc((x.lang || "en").toUpperCase()), "fix", "", "Language: click to edit")}${popChip(esc(COND_SHORT[x.condition] || "NM"), "cond", "", `Condition: ${x.condition || "Near Mint"}. Click to change`)}${popChip(FINISHES.find(f => f[0] === x.finish)?.[1] || "Normal", "fix", "", "Finish: click to edit")}${ownPop(x.c, x.finish)}${popChip(`${icon("edit", "s")} ${x.signed ? esc(signedText(x)) : "Signed?"}`, "signed", "", "Say if this copy is signed, and by who")}${x.sure ? "" : `<span class="tag gold">check printing</span>`}</div>
        <div class="pk-s" style="margin-top:6px">${popMoney(copyPrice(x.c, x.finish, x.condition, x.lang), null)}</div>
        ${popActs([["fix", "edit", "Edit / change printing"], ["card", "info", "Card page: every version, rulings and prices"], ["del", "trash", "Remove from the scan list", "danger"]])}`; },
    act: async (a, v, key) => { const j = +key, x = SC.list[j]; if (!x) return;
      if (a === "qty") { x.qty += +v; if (x.qty <= 0) { SC.list.splice(j, 1); cardPopClose(); return; } }
      else if (a === "del") { SC.list.splice(j, 1); cardPopClose(); return; }
      else if (a === "cond") { const c = await pick("Condition", CONDITIONS.map(y => [y, y]), x.condition); if (c && c !== x.condition) return scanOne(j, { condition: c }); }
      else if (a === "signed") { const s = await signedAsk(x.c.id, x); if (s) return scanOne(j, s); }
      else if (a === "fix") { cardPopClose(true); return scanFix(j); }
      else if (a === "card") { cardPopClose(true); return go("card", x.c.id); }
      cardPopPanel(); },
    onClose: () => { if (route.v === "scan") redraw(); } });
}
/** One copy on the scan list changes; the popup follows it. */
function scanOne(j, to) { const k = splitOne(SC.list, j); Object.assign(SC.list[k], to); if (k === j) return cardPopPanel(); cardPopClose(true); redraw(); scanPop(k); }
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
        <div class="pk-chips">${popChip(x.finish === "nonfoil" ? "Normal" : "Foil", "fin", "", "Finish: click to switch between normal and foil")}${popChip(COND_SHORT[trCond(x)], "cond", "", `Condition: ${trCond(x)}. Click to change`)}${popChip(esc(TR.names[side]))}${ownPop(x.c, x.finish)}</div>
        <div class="pk-s" style="margin-top:6px"><b style="color:var(--blue)">TRADE VALUE</b> ${trMoney(trPrice(x))}${tradeOld(x) ? ` <span class="warn small">${tradeAge(x)}</span>` : ""}</div>${isPlayed(x) ? `<div class="muted small">${TR.src === "cm" ? "Estimate: a share of the market price" : esc(condNote(x.c.id, x.finish, x.condition, x.c.lang))}</div>` : ""}
        ${popActs([["print", "swap", "Change printing"], ["move", "share", `Move to "${TR.names[1 - side]}"`], ["card", "info", "Card page: every version, rulings and prices"], ["rm", "trash", "Remove", "danger"]])}`; },
    act: async (a, v, key) => { const [s, j] = key.split(":").map(Number), x = TR.sides[s][j]; if (!x) return;
      let now = j; const one = to => { now = splitOne(TR.sides[s], j); Object.assign(TR.sides[s][now], to); };      // only one copy changes
      if (a === "qty") { x.qty += +v; if (x.qty <= 0) { TR.sides[s].splice(j, 1); tradeSave(); return cardPopClose(); } }
      else if (a === "rm") { TR.sides[s].splice(j, 1); tradeSave(); return cardPopClose(); }
      else if (a === "move") { const y = x.qty > 1 ? { ...x, qty: 1 } : x; if (y === x) TR.sides[s].splice(j, 1); else x.qty--; TR.sides[1 - s].push(y); tradeSave(); toast(`Moved to ${TR.names[1 - s]}`); return cardPopClose(); }
      else if (a === "fin") one({ finish: x.finish === "nonfoil" ? "foil" : "nonfoil" });
      else if (a === "cond") { const v2 = await pick("Condition", CONDITIONS.map(y => [y, y]), trCond(x)); if (v2 && v2 !== trCond(x)) one({ condition: v2 }); }
      else if (a === "card") { cardPopClose(true); return go("card", x.c.id); }
      else if (a === "print") { const ps = await Cards.printings(x.c).catch(() => []); const id = await pickPrinting(ps, x.c.id, p => trMoney(trPrice({ ...x, c: p }))); const c2 = id && ps.find(p => p.id === id); if (c2 && c2.id !== x.c.id) { one({ c: c2 }); if (now === j) cardPopImg(key, c2.image || cardImg(c2.id), c2.imageBack || null); } }
      tradeSave(); if (now !== j) { cardPopClose(true); redraw(); tradePop(s, now); if (a === "print") tradeFresh(); return; }
      cardPopPanel(); if (a === "print") tradeFresh().then(() => { if (CPOP && get(cardPopKey()) === x) cardPopPanel(); }); },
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

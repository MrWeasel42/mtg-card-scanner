/* Which printing goes into the deck. Every card you can add to a deck (the deck's search, its filter search, the
   suggestions, and the card popup opened from them) shows the exact printing and finish + will add. Picking another
   printing or foil here only changes what + adds: copies already in the deck are changed from the deck itself, never from
   a search. The last printing picked for a card is suggested the next time you add that card to any deck (only here). */
"use strict";

/** Printings picked on a result of a search that named its printing: { p, fin } by resKey, for that search only. */
const PRINT_PICK = new Map();
const resDeck = () => route.v === "dsearch" ? route.arg : DV.id;
const resList = () => (route.v === "dsearch" ? SR.res : DV.res) || [];
const resQ = () => route.v === "dsearch" ? searchQuery() : DV.q;
const resColl = () => route.v !== "dsearch" && DV.fromColl && !!DV.q.trim();
const resKey = c => [c.id, resQ().trim().toLowerCase(), resColl()].join("|");
/** Did the search name this very printing (its set, number or alternate name)? */
const resNamed = c => ASKED.has(c) || wantsPrint(resQ());

/** The last printing and finish picked for each card while adding to decks, kept on this device. c is just enough to show
    it at once; the whole card, with today's price, is looked up after. */
const LAST_PRINT = {
  max: 500, _m: null, key: c => c.oracleId || c.name,
  all() { if (!this._m) { let a = []; try { a = JSON.parse(localStorage.getItem("deckPrints")) || []; } catch {} this._m = new Map(a); } return this._m; },
  get(c) { return this.all().get(this.key(c)); },
  set(c, p, fin) {
    const m = this.all(), k = this.key(c), slim = {}; for (const f of ["id", "oracleId", "name", "setCode", "setName", "number", "typeLine", "manaValue", "colorIdentity", "finishes", "prices", "image", "imageBack", "altName"]) slim[f] = p[f];
    m.delete(k); m.set(k, { c: slim, fin }); while (m.size > this.max) m.delete(m.keys().next().value);
    try { localStorage.setItem("deckPrints", JSON.stringify([...m])); } catch {}
  },
};
const resLines = (c, did) => deckCards(did).filter(x => x.name === c.name && x.board === DV.board);
/** What + adds for a result: { p, fin, src }. A printing the search named wins, then the last one you picked, then the one
    already in the deck, then the standard one. src "c" = the standard one isn't known yet. */
function resSel(c, did = resDeck()) {
  const last = LAST_PRINT.get(c), lines = resLines(c, did), coll = resColl(), named = resNamed(c), pk = (named || coll) && PRINT_PICK.get(resKey(c)); let p, src;
  const known = id => Cards._mem.get(id) || DV.cards?.get(id), std = Cards.stdKnown(c);
  if (pk) return { ...pk, src: "pick" };
  if (named) [p, src] = [c, "named"];
  else if (last && (!coll || Store.byName(c.name).some(i => i.card_id === last.c.id && !isWant(i)))) [p, src] = [known(last.c.id) || last.c, "last"];
  else if (coll) [p, src] = [c, "coll"];
  else { const l = lines.find(x => known(x.card_id)); [p, src] = l ? [known(l.card_id), "deck"] : std ? [std, "std"] : [c, "c"]; }
  const line = lines.find(x => x.card_id === p.id);
  return { p, src, fin: last?.c.id === p.id ? last.fin : line ? rowFin(line, p) : coll ? ownFin(p) : null };
}
const resCard = (c, did = resDeck()) => resSel(c, did).p;
const resFin = (c, did = resDeck(), p = resCard(c, did)) => rowFin({ finish: resSel(c, did).fin }, p);
/** The deck line with exactly that printing and finish: what − n + counts. */
function resRow(c, did = resDeck()) { const p = resCard(c, did), fin = resFin(c, did, p); return resLines(c, did).find(x => x.card_id === p.id && rowFin(x, p) === fin); }
/** The same printing with the whole card looked up, ready to go into the deck. */
async function resReal(c, did = resDeck()) {
  const { p, src } = resSel(c, did), full = src === "c" ? await pickPrint(c, resQ()) : p === LAST_PRINT.get(c)?.c ? await Cards.get(p.id).catch(() => null) : p;
  if (full) (DV.cards = DV.cards || new Map()).set(full.id, full); return full || p;
}
/** Foil, + and − taps, one after the other: a quick Foil then + must add a foil, even while the card is still being looked up. */
let RES_TAPS = Promise.resolve();
const resTap = fn => { const p = RES_TAPS.then(fn); RES_TAPS = p.catch(() => {}); return p; };
/** From now on + adds this one. */
function resChoose(c, p, fin) { if (resNamed(c) || resColl()) PRINT_PICK.set(resKey(c), { p, fin }); LAST_PRINT.set(c, p, fin); }
/** Searching your collection: foil when that's how you own it. */
const ownFin = p => { const xs = Store.byName(p.name).filter(i => i.card_id === p.id && !isWant(i)); return xs.length && xs.every(i => i.finish !== "nonfoil") ? xs[0].finish : null; };
const resArt = (c, illegal = false) => { const p = resCard(c), pr = Cards.price(p, resFin(c)); resWant(c);
  return `<div class="art full" data-ra="${c.id}" data-bad="${illegal ? 1 : ""}" style="background-image:url('${esc(p.image || cardImg(p.id))}')" onclick="event.stopPropagation();resView('${c.id}')">${pr != null ? `<span class="badge p">${moneyK(pr)}</span>` : ""}${illegal ? `<span class="badge tl" style="font-size:13px">Not legal</span>` : ""}</div>`; };
/** The printing button: "Commander Masters #400 ▾". */
const printLabel = p => `${setIcon(p.setCode)}<span class="sn">${esc(p.setName || p.setCode)}</span><span class="sc">${esc((p.setCode || "").toUpperCase())}</span><span class="no">#${esc(p.number || "")}</span>${icon("caret", "s")}`;
const resPrint = c => `<div data-rp="${c.id}">${altTag(resCard(c))}<div class="rpr"><button class="rprint" title="Choose a printing" onclick="event.stopPropagation();resPick('${c.id}')">${printLabel(resCard(c))}</button>${finChip(resCard(c), resFin(c), `onclick="event.stopPropagation();resFoil('${c.id}')"`)}${ownMark(resCard(c), resFin(c))}</div></div>`;
/** Redraw one result where it stands, so the list and the keyboard stay put. */
function resPaint(id) {
  const c = resList().find(x => x.id === id); if (!c) return;
  const swap = (sel, html) => $$(`main [${sel}="${id}"]`).forEach(o => { const t = document.createElement("div"); t.innerHTML = html(o); o.replaceWith(t.firstElementChild); });
  swap("data-ra", o => resArt(c, !!o.dataset.bad)); swap("data-rp", () => resPrint(c)); swap("data-rq", () => resCtl(c, resDeck()));
}

// The search hands back one printing per card, not always the one + adds. Look those up together, once per card, and only
// for the rows you can see (or nearly): 60 results is 4 more lookups, and Scryfall allows 2 a second.
const RES_WANT = { cards: new Map(), seen: new Set(), t: null, eye: null };
const resAsk = () => { clearTimeout(RES_WANT.t); RES_WANT.t = setTimeout(resFetch, 150); };
function resWant(c) {
  const { p, src } = resSel(c), k = src === "last" ? p.id : c.id;
  if (RES_WANT.seen.has(k) || !(src === "c" ? Cards.stdKnown(c) === undefined : src === "last" && !Cards._mem.has(p.id))) return;
  RES_WANT.cards.set(c.id, c); resAsk();
}
/** Is a result's row on screen or within a screen of it? If not, look again once it comes near. */
function resNear(id) {
  const o = $(`main [data-ra="${id}"]`); if (!o || typeof IntersectionObserver === "undefined" || Cards.offline()) return true;
  const r = o.getBoundingClientRect(); if (r.top < innerHeight * 1.5 && r.bottom > -innerHeight / 2) return true;
  RES_WANT.eye = RES_WANT.eye || new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { RES_WANT.eye.unobserve(e.target); resAsk(); } }, { rootMargin: "50% 0px" });
  RES_WANT.eye.observe(o); return false;
}
async function resFetch() {
  const here = new Set(resList().map(x => x.id)), cards = [];
  for (const c of [...RES_WANT.cards.values()]) {
    if (!here.has(c.id)) { RES_WANT.cards.delete(c.id); continue; }       // from a search that's gone
    if (!resNear(c.id)) continue;
    RES_WANT.cards.delete(c.id); const { p, src } = resSel(c); RES_WANT.seen.add(src === "last" ? p.id : c.id); cards.push(c);
  }
  const last = cards.filter(x => resSel(x).src === "last"), show = cs => { cs.forEach(x => resPaint(x.id)); if (CPOP?.res) cardPopPanelRes(); };
  if (last.length) Cards.getMany(last.map(x => resCard(x).id)).then(() => show(last)).catch(() => {});
  const rest = cards.filter(x => !last.includes(x)); if (rest.length) await Cards.standards(rest, show);
}

/** Choose the printing + adds. The deck itself doesn't change. */
async function resPick(id) {
  const did = resDeck(), c = resList().find(x => x.id === id); if (!c) return null;
  if (resPick.busy) return null; resPick.busy = true;
  try {
    const now = resCard(c, did), ps = await Cards.printings(now).catch(() => []);
    if (resDeck() !== did) return null;
    if (!ps.length) { toast("Couldn't load the printings. Try again in a moment."); return null; }
    const v = await pickPrinting(ps, now.id, x => money(Cards.price(x, resFin(c, did, x))), { mine: true }), p = v && ps.find(x => x.id === v); if (!p) return null;
    (DV.cards = DV.cards || new Map()).set(p.id, p); resChoose(c, p, resFin(c, did, p));
    resPaint(id); return p;
  } finally { resPick.busy = false; }
}
/** Normal <-> foil (etched too, when the printing has it) for the next copy. The deck itself doesn't change. */
const resFoil = id => resTap(() => resFoilNow(id));
async function resFoilNow(id) {
  const did = resDeck(), c = resList().find(x => x.id === id); if (!c) return;
  const p = await resReal(c, did); resChoose(c, p, nextFin(p, resFin(c, did, p))); resPaint(id);
}

// ------------------------------------------------------------------------------------------------ swapping to a copy you own
/** Your copies of a card, one entry per printing and finish: [{ card_id, finish, items, qty }]. Ones you can grab come
    before ones that are only in other decks. */
function swapCopies(name, deckId) {
  const m = new Map(), away = e => e.items.every(i => { const d = boxDeck(i.folder_id); return d && d.id !== deckId; });
  for (const i of Store.byName(name)) { if (isWant(i) || !i.card_id) continue;
    const finish = i.finish || "nonfoil", k = `${i.card_id}|${finish}`, e = m.get(k) || m.set(k, { card_id: i.card_id, finish, items: [], qty: 0 }).get(k); e.items.push(i); e.qty += i.qty; }
  return [...m.values()].sort((a, b) => away(a) - away(b) || b.qty - a.qty);
}
/** Tap "Other printing" on a deck line: the copies you own. Picking one puts that printing and finish on the line (one
    copy of it, like every edit). Only the deck list changes, never the collection. */
async function deckSwap(dcId) {
  if (deckSwap.busy) return; deckSwap.busy = true;
  try {
    const c = Store.get("deck_cards", dcId); if (!c) return;
    const mine = swapCopies(c.name, c.deck_id); if (!mine.length) return;
    const got = await Cards.getMany([c.card_id, ...mine.map(e => e.card_id)]).catch(() => new Map());
    if (route.v !== "deck" || route.arg !== c.deck_id) return;
    DV.cards = DV.cards || new Map(); for (const [k, v] of got) DV.cards.set(k, v);
    const cd = DV.cards.get(c.card_id), fin = rowFin(c, cd), finName = f => FINISHES.find(x => x[0] === f)?.[1] || f;
    const row = (e, j) => { const i = e.items[0], p = DV.cards.get(e.card_id), set = (p?.setCode || i.set_code || "").toUpperCase(), price = p ? Cards.price(p, e.finish) : i.price, lang = i.lang && i.lang !== "en" ? ` · ${esc(i.lang)}` : "";
      const conds = [...new Set(e.items.map(x => COND_SHORT[x.condition] || "NM"))].join(", ");
      return `<div class="pi ${e.card_id === c.card_id && e.finish === fin ? "on" : ""}" data-j="${j}"><span class="pthumb" style="background-image:url('${esc(p?.image || cardImg(e.card_id))}')"></span><span><span class="pp"><span class="pt">${esc(p?.setName || i.set_name || set)}</span><span class="ps">${setIcon(set)} ${esc(set)} #${esc(p?.number || i.number)} · ${esc(finName(e.finish))} · ${esc(conds)}${lang}</span><span class="po">${ownPlaceMarks(itemAsCard(i), { fin: e.finish, only: x => x.card_id === e.card_id && (x.finish || "nonfoil") === e.finish })}</span>${p ? altTag(p) : ""}</span><span class="ppr">${money(price)}</span></span></div>`; };
    const d = sheet(`<div class="shead">${backBtn()}Your copies of ${esc(c.name)}</div><div class="muted small swapnow">In the deck now: ${cd ? `${esc((cd.setCode || "").toUpperCase())} #${esc(cd.number)}, ` : ""}${esc(finName(fin).toLowerCase())}. Pick one of yours to use its printing instead.</div><div class="pick">${mine.map(row).join("")}</div>`, ev => {
      const t = ev.target.closest("[data-j]"), e = t && mine[+t.dataset.j]; if (!e) return; closeSheet();
      const now = Store.get("deck_cards", dcId); if (!now || (e.card_id === now.card_id && e.finish === rowFin(now, cd))) return;
      const i = e.items[0], said = `${c.name} is now ${(i.set_code || "").toUpperCase()} #${i.number}${e.finish === "nonfoil" ? "" : `, ${finName(e.finish).toLowerCase()}`}`, to = { card_id: e.card_id, finish: e.finish };
      const was = deckCards(now.deck_id).filter(x => x.name === now.name);
      deckOne(now, to, said, afterDeckChange);
      if (now.qty === 1) toastAct(said, "Undo", () => { was.forEach(x => Store.save("deck_cards", { finish: null, proxies: 0, standin: null, deleted: false, ...x })); afterDeckChange(); });
      afterDeckChange();
    });
    d.querySelector(".box").classList.add("list0");
  } finally { deckSwap.busy = false; }
}

// ------------------------------------------------------------------------------------------------ the popup on a result
/** Tap a result's picture while adding to a deck: the card popup, turning through the results, with the printing button
    and + / − for this deck. */
function resView(id) {
  const list = resList(), did = resDeck(), byId = new Map(list.map(x => [x.id, x])); if (!byId.has(id)) return;
  const all = [...byId.values()];
  cardPop({ list: all.map(x => { const p = resCard(x, did); return { key: x.id, img: p.image || cardImg(p.id), back: p.imageBack || null }; }), index: all.findIndex(x => x.id === id), res: byId,
    panel: k => { const x = byId.get(k), p = resCard(x, did), n = resRow(x, did)?.qty || 0, all = resLines(x, did).reduce((t, l) => t + l.qty, 0), d = Store.get("decks", did); resWant(x);
      const to = DV.board === "main" ? d?.name || "deck" : BOARDS.find(b => b[0] === DV.board)[1];
      return `<div class="pk-n">${esc(p.name)}</div>${altTag(p)}
        <div class="pk-print"><button class="rprint" data-a="print" title="Choose a printing">${printLabel(p)}</button>${finChip(p, resFin(x, did, p), `data-a="fin"`)}</div>
        <div class="pk-chips">${ownPop(p, resFin(x, did, p))}${copyText(p.name, p) ? popChip(copyText(p.name, p)) : ""}</div>
        <div class="pk-s">${popMoney(Cards.price(p, resFin(x, did, p)), null)}${p.prices?.usd_foil && resFin(x, did, p) === "nonfoil" && p.finishes?.includes("nonfoil") ? ` <span class="warn" style="margin-left:10px">foil ${money(p.prices.usd_foil)}</span>` : ""}</div>
        <div class="pk-add">${n ? `<span class="muted">In ${esc(to)}</span>${popQty(n)}` : `<button class="btn primary" data-a="qty" data-v="1">${icon("add")} Add to ${esc(to)}</button>`}${all > n ? `<span class="muted small">${all} ${n ? "in all" : "in the deck already"}</span>` : ""}</div>
        ${popActs([["share", "share", "Share"], ["deck", "decks", "Add to another deck"], ["add", "libadd", "Add to collection"], ["wish", "wish", "Add to wishlist"], ["prox", "copy", "I have a proxy of this"], ["card", "info", "Card page: every version, rulings and prices"]])}`; },
    act: async (a, v, k) => { const x = byId.get(k), p = resCard(x, did);
      if (a === "qty") { const was = DV.board; await resQty(k, +v); if (was !== DV.board) return cardPopClose(); cardPopPanelRes(); }      // commander picked: back to the deck
      else if (a === "print") { await resPick(k); cardPopPanelRes(); }
      else if (a === "fin") { await resFoil(k); cardPopPanelRes(); }
      else cardAct(a, p, resFin(x, did, p)); },
    onClose: () => { if (["deck", "dsearch"].includes(route.v)) redrawBehind(); } });
}
/** Refresh the popup's panel and picture after the printing changed. */
function cardPopPanelRes() {
  const x = CPOP?.res?.get(cardPopKey()); if (!x) return;
  const p = resCard(x), img = p.image || cardImg(p.id), at = CPOP.list[CPOP.i];
  if (at.img !== img) cardPopImg(x.id, img, p.imageBack || null);
  cardPopPanel();
}

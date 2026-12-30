/* Which printing goes into the deck. Every card you can add to a deck (the deck's search, its filter search, the
   suggestions, and the card popup opened from them) shows the exact printing + will add, and tapping that printing
   changes it first. Once the card is in the deck, the same button changes the printing that's in the deck. */
"use strict";

/** Printings picked by hand, by deck + search result, so they stay picked while you keep searching. */
const PRINT_PICK = new Map();
const FIN_PICK = new Map();
const resDeck = () => route.v === "dsearch" ? route.arg : DV.id;
const resList = () => (route.v === "dsearch" ? SR.res : DV.res) || [];
/** Is this result already the printing you mean (the search named a set or number, or it's the copy you own)? */
const resExact = c => ASKED.has(c) || (route.v === "dsearch" ? wantsPrint(searchQuery()) : !!DV.q.trim() && (DV.fromColl || wantsPrint(DV.q)));
/** The deck line a result stands for. A card can be on several lines (one per printing and finish): the one you last picked
    here, else the first. A search for one printing ("island ltr") is only about that printing. */
function resRow(c, did = resDeck()) {
  const k = did + "|" + c.id, p = PRINT_PICK.get(k), f = FIN_PICK.get(k), rows = deckCards(did).filter(x => x.name === c.name && x.board === DV.board && (!ASKED.has(c) || x.card_id === (p || c).id));
  const same = p ? rows.filter(x => x.card_id === p.id) : []; return same.find(x => rowFin(x, p) === f) || same[0] || rows[0];
}
const resPicked = (c, did, row) => { const k = did + "|" + c.id, p = DV.cards?.get(row.card_id); if (p) PRINT_PICK.set(k, p); FIN_PICK.set(k, rowFin(row, p)); };
/** The printing a result stands for: the one in the deck, else the one you picked, else the one + adds. */
function resCard(c, did = resDeck()) {
  const row = resRow(c, did);
  return (row && DV.cards?.get(row.card_id)) || PRINT_PICK.get(did + "|" + c.id) || (!resExact(c) && Cards.stdKnown(c)) || c;
}
/** The finish that goes with it: the deck line's, else the one you picked, else normal when it comes that way. */
function resFin(c, did = resDeck(), p = resCard(c, did)) {
  const row = resRow(c, did);
  return rowFin(row || { finish: FIN_PICK.get(did + "|" + c.id) || (route.v === "deck" && DV.fromColl && DV.q.trim() ? ownFin(p) : null) }, p);
}
/** Searching your collection: foil when that's how you own it. */
const ownFin = p => { const xs = Store.byName(p.name).filter(i => i.card_id === p.id && !isWant(i)); return xs.length && xs.every(i => i.finish !== "nonfoil") ? xs[0].finish : null; };
const resArt = (c, illegal = false) => { const p = resCard(c), pr = Cards.price(p, resFin(c)); resWant(c);
  return `<div class="art full" data-ra="${c.id}" data-bad="${illegal ? 1 : ""}" style="background-image:url('${esc(p.image || cardImg(p.id))}')" onclick="event.stopPropagation();resView('${c.id}')">${pr != null ? `<span class="badge p">${moneyK(pr)}</span>` : ""}${illegal ? `<span class="badge tl" style="font-size:13px">Not legal</span>` : ""}</div>`; };
/** The printing button: "Commander Masters #400 ▾". */
const printLabel = p => `${setIcon(p.setCode)}<span class="sn">${esc(p.setName || p.setCode)}</span><span class="sc">${esc((p.setCode || "").toUpperCase())}</span><span class="no">#${esc(p.number || "")}</span>${icon("caret", "s")}`;
const resPrint = c => `<div data-rp="${c.id}">${altTag(resCard(c))}<div class="rpr"><button class="rprint" title="Choose a printing" onclick="event.stopPropagation();resPick('${c.id}')">${printLabel(resCard(c))}</button>${finChip(resCard(c), resFin(c), `onclick="event.stopPropagation();resFoil('${c.id}')"`)}</div></div>`;
/** Redraw one result where it stands, so the list and the keyboard stay put. */
function resPaint(id) {
  const c = resList().find(x => x.id === id); if (!c) return;
  const swap = (sel, html) => $$(`main [${sel}="${id}"]`).forEach(o => { const t = document.createElement("div"); t.innerHTML = html(o); o.replaceWith(t.firstElementChild); });
  swap("data-ra", o => resArt(c, !!o.dataset.bad)); swap("data-rp", () => resPrint(c)); swap("data-rq", () => resCtl(c, resDeck()));
}

// The search hands back one printing per card, not always the one + adds. Look those up together, once per card.
const RES_WANT = { cards: new Map(), seen: new Set(), t: null };
function resWant(c) {
  if (RES_WANT.seen.has(c.id) || resExact(c) || Cards.stdKnown(c) !== undefined) return;
  RES_WANT.seen.add(c.id); RES_WANT.cards.set(c.id, c); clearTimeout(RES_WANT.t);
  RES_WANT.t = setTimeout(async () => {
    const cards = [...RES_WANT.cards.values()]; RES_WANT.cards = new Map();
    await Cards.standards(cards, cs => { cs.forEach(x => resPaint(x.id)); if (CPOP?.res) cardPopPanelRes(); });
  }, 150);
}

/** Choose a printing for a result. Not in the deck yet: + adds that one. Already in it: the deck switches to it. */
async function resPick(id) {
  const did = resDeck(), c = resList().find(x => x.id === id); if (!c) return null;
  if (resPick.busy) return null; resPick.busy = true;
  try {
    const now = resCard(c, did), ps = await Cards.printings(now).catch(() => []);
    if (resDeck() !== did) return null;
    if (!ps.length) { toast("Couldn't load the printings. Try again in a moment."); return null; }
    const v = await pickPrinting(ps, now.id, x => money(Cards.price(x, resFin(c, did, x)))), p = v && ps.find(x => x.id === v); if (!p) return null;
    const row = resRow(c, did), d = Store.get("decks", did); (DV.cards = DV.cards || new Map()).set(p.id, p);
    if (!row) PRINT_PICK.set(did + "|" + c.id, p);
    else {
      const one = CMD_FMTS.includes(d?.format) && copyLimit({ name: c.name, type_line: c.typeLine }, c) === 1, same = row.card_id === p.id, title = `${p.setCode} #${p.number}`;
      // one more: normal or foil is picked right here, so it goes in the way you have it
      const fins = FINISHES.filter(([f]) => p.finishes?.length ? p.finishes.includes(f) : f === "nonfoil"), price = f => { const v = Cards.price(p, f); return v == null ? "" : ` <small class="muted">· ${money(v)}</small>`; };
      const adds = one ? [] : fins.map(([f, l]) => ["add:" + f, `Add 1 more, ${l.toLowerCase()}${price(f)}`, icon("add")]);
      if (same && !adds.length) return p;
      const n = same ? await pick(title, adds, "") : await howMany(row, title, adds); if (!n) return null;
      const more = String(n).startsWith("add:") ? n.slice(4) : null;
      resPicked(c, did, more ? deckAdd(did, p, 1, DV.board, more) : deckSet(row, { card_id: p.id }, n));
      toast(more ? `Added ${c.name} (${title}${more === "nonfoil" ? "" : ", " + more})` : `${d?.name || "The deck"} now uses ${title}`);
      if (route.v === "deck") legalityBarRefresh();
    }
    resPaint(id); return p;
  } finally { resPick.busy = false; }
}
/** Normal <-> foil (etched too, when the printing has it), before or after it's in the deck. */
async function resFoil(id) {
  const did = resDeck(), c = resList().find(x => x.id === id); if (!c) return;
  const p = resCard(c, did), fin = nextFin(p, resFin(c, did, p)), row = resRow(c, did);
  if (!row) FIN_PICK.set(did + "|" + c.id, fin);
  else { const n = await howMany(row, `Make it ${fin === "nonfoil" ? "normal" : fin}`); if (!n) return; resPicked(c, did, deckSet(row, { finish: fin }, n)); }
  resPaint(id);
}
/** The printing + adds for a result. */
const resToAdd = async (c, q) => { const p = PRINT_PICK.get(resDeck() + "|" + c.id) || (resExact(c) ? c : await pickPrint(c, q)); (DV.cards = DV.cards || new Map()).set(p.id, p); return p; };

// ------------------------------------------------------------------------------------------------ the popup on a result
/** Tap a result's picture while adding to a deck: the card popup, turning through the results, with the printing button
    and + / − for this deck. */
function resView(id) {
  const list = resList(), did = resDeck(), byId = new Map(list.map(x => [x.id, x])); if (!byId.has(id)) return;
  const all = [...byId.values()];
  cardPop({ list: all.map(x => { const p = resCard(x, did); return { key: x.id, img: p.image || cardImg(p.id), back: p.imageBack || null }; }), index: all.findIndex(x => x.id === id), res: byId,
    panel: k => { const x = byId.get(k), p = resCard(x, did), n = resRow(x, did)?.qty || 0, d = Store.get("decks", did); resWant(x);
      const to = DV.board === "main" ? d?.name || "deck" : BOARDS.find(b => b[0] === DV.board)[1];
      return `<div class="pk-n">${esc(p.name)}</div>${altTag(p)}
        <div class="pk-print"><button class="rprint" data-a="print" title="Choose a printing">${printLabel(p)}</button>${finChip(p, resFin(x, did, p), `data-a="fin"`)}</div>
        <div class="pk-chips">${popChip(`${icon("inbox", "s")} ${ownedCount(p.name)}`, "", "", OWN_TIP(ownedCount(p.name)))}${copyText(p.name, p) ? popChip(copyText(p.name, p)) : ""}</div>
        <div class="pk-s">${popMoney(Cards.price(p, resFin(x, did, p)), null)}${p.prices?.usd_foil && resFin(x, did, p) === "nonfoil" && p.finishes?.includes("nonfoil") ? ` <span class="warn" style="margin-left:10px">foil ${money(p.prices.usd_foil)}</span>` : ""}</div>
        <div class="pk-add">${n ? `<span class="muted">In ${esc(to)}</span>${popQty(n)}` : `<button class="btn primary" data-a="qty" data-v="1">${icon("add")} Add to ${esc(to)}</button>`}</div>
        ${popActs([["share", "share", "Share"], ["deck", "decks", "Add to another deck"], ["add", "libadd", "Add to collection"], ["wish", "wish", "Add to wishlist"], ["card", "info", "Card page: every version, rulings and prices"]])}`; },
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

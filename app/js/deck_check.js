/* Deck problems (copies, legality, commander colors) shown on each card, and the ManaBox-style big card popup. */
"use strict";

IC.warn = "M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z";
const CMD_FMTS = ["commander", "brawl", "oathbreaker"];
const COLOR_NAME = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" };
const NUM_WORD = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
/** How many copies a deck may have of a card (Seven Dwarves, Relentless Rats, basics…). */
function copyLimit(dc, cd) {
  if (isBasic(dc) || /Basic/.test(cd?.typeLine || "")) return Infinity;
  const t = cd?.oracleText || "";
  if (/any number of cards named/i.test(t)) return Infinity;
  const m = t.match(/up to (\w+) cards named/i); if (m) return NUM_WORD[m[1].toLowerCase()] || +m[1] || 1;
  return 1;
}
const frontType = cd => (cd?.typeLine || "").split(" // ")[0];
function canLead(cd, fmt) {
  const t = frontType(cd), o = cd?.oracleText || "";
  if (/can be your commander/i.test(o)) return true;
  if (fmt === "oathbreaker") return /Planeswalker/.test(t);
  if (/Legendary/.test(t) && /Creature/.test(t)) return true;
  if (fmt === "brawl" && /Legendary/.test(t) && /Planeswalker/.test(t)) return true;
  return /Background/.test(t);
}
const pairs = (a, b) => { const oa = a.oracleText || "", ob = b.oracleText || "";
  const kw = /\bPartner\b(?! with)|Friends forever|Doctor's companion/;
  if (/Partner with/.test(oa) && oa.includes(b.name)) return true;
  if (kw.test(oa) && kw.test(ob)) return true;
  if (/Choose a Background/.test(oa) && /Background/.test(frontType(b))) return true;
  if (/Choose a Background/.test(ob) && /Background/.test(frontType(a))) return true;
  return /Time Lord Doctor/.test(frontType(a) + frontType(b)) && /Doctor's companion/.test(oa + ob); };

/** Problems for a deck: { cards: Map(deck_card id -> [reason]), general: [reason], count } */
function deckProblems(d, cs) {
  const cards = new Map(), general = [], add = (c, r) => { const l = cards.get(c.id) || cards.set(c.id, []).get(c.id); if (!l.includes(r)) l.push(r); };
  const get = c => DV.cards?.get(c.card_id), fmt = d.format, isCmd = CMD_FMTS.includes(fmt), checkLegal = !["casual", "cube"].includes(fmt);
  const play = cs.filter(c => c.board === "main" || c.board === "commander"), cmds = cs.filter(c => c.board === "commander");
  for (const c of play) { const cd = get(c); if (!cd || !checkLegal) continue;
    if (cd.banned?.includes(fmt)) add(c, `Banned in ${fmtLabel(fmt)}`);
    else if (cd.legal?.length && !cd.legal.includes(fmt)) add(c, `Not legal in ${fmtLabel(fmt)}`); }
  if (isCmd || ["standard", "pioneer", "modern", "legacy", "vintage", "pauper"].includes(fmt)) {
    const byName = new Map(); for (const c of play) (byName.get(c.name) || byName.set(c.name, []).get(c.name)).push(c);
    for (const [, rows] of byName) { const n = rows.reduce((t, c) => t + c.qty, 0), lim = copyLimit(rows[0], get(rows[0])) === Infinity ? Infinity : isCmd ? copyLimit(rows[0], get(rows[0])) : Math.max(4, copyLimit(rows[0], get(rows[0])));
      if (n > lim) rows.forEach(c => add(c, isCmd ? `${n} copies: ${fmtLabel(fmt)} allows ${lim === 1 ? "only 1" : lim}` : `${n} copies: max ${lim}`)); }
  }
  if (isCmd && cmds.length) {
    const cds = cmds.map(get);
    if (cds.every(Boolean)) {
      cmds.forEach((c, i) => { if (!canLead(cds[i], fmt)) add(c, fmt === "oathbreaker" ? "Your oathbreaker has to be a planeswalker" : "Can't be a commander: it isn't a legendary creature"); });
      const names = [...new Set(cmds.map(c => c.name))];
      if (names.length > 2) general.push(`${names.length} different commanders: you can have 1, or 2 that can partner`);
      else if (names.length === 2) { const [a, b] = names.map(n => cds[cmds.findIndex(c => c.name === n)]); if (!pairs(a, b)) cmds.forEach(c => add(c, "These two can't be partners")); }
      const ident = new Set(cds.flatMap(cd => (cd.colorIdentity || "").split("")).filter(x => COLOR_NAME[x]));
      for (const c of play) { if (c.board === "commander") continue; const cd = get(c); if (!cd) continue;
        const off = (cd.colorIdentity || "").split("").filter(x => COLOR_NAME[x] && !ident.has(x));
        if (off.length) add(c, `${off.map(x => COLOR_NAME[x]).join(" and ")} isn't in your commander's colors`); }
    }
  }
  const count = play.reduce((t, c) => t + c.qty, 0), target = deckTarget(d);
  if (isCmd && count > target) general.push(`${count} cards: a ${fmtLabel(fmt)} deck is exactly ${target}`);
  return { cards, general, any: cards.size > 0 || general.length > 0 };
}
function probBadge(dcId) {
  const p = DV.probs?.cards.get(dcId); if (!p) return "";
  return `<span class="badge tl warnb" onclick="event.stopPropagation();toast(${esc(JSON.stringify(p.join(" · ")))},4000)">${icon("warn", "s")}</span>`;
}
const probLine = dcId => { const p = DV.probs?.cards.get(dcId); return p ? `<div class="probl">${icon("warn", "s")} ${esc(p.join(" · "))}</div>` : ""; };
function legalityCard(d) {
  const p = DV.probs; if (!p) return "";
  const main = deckCards(d.id).filter(c => c.board === "main" || c.board === "commander");
  if (!p.any) return main.length ? `<div class="card-s good" style="text-align:center">✓ No legality problems for ${fmtLabel(d.format)}</div>` : "";
  const seen = new Set(), lines = [];
  for (const c of main) { const r = p.cards.get(c.id); if (!r) continue; const k = c.name + r.join(); if (seen.has(k)) continue; seen.add(k); lines.push(`<div class="bad" style="padding:3px 0">✗ <b>${esc(c.name)}</b>: ${esc(r.join(" · "))}</div>`); }
  return `<div class="card-s"><div class="t bad">Legality</div>${p.general.map(g => `<div class="bad" style="padding:3px 0">✗ ${esc(g)}</div>`).join("")}${lines.join("")}</div>`;
}

// ------------------------------------------------------------------------------------------------ big card popup
let PK = { i: 0, t: null };
function deckPeek(dcId) {
  const order = (DV.order || []).filter(id => Store.get("deck_cards", id)); if (!order.length) return;
  PK.i = Math.max(0, order.indexOf(dcId)); PK.order = order;
  $(".peek")?.remove();
  const el = document.createElement("div"); el.className = "peek"; el.setAttribute("data-noswipe", "");
  el.innerHTML = `<div class="pk-strip">${order.map(id => { const c = Store.get("deck_cards", id); return `<div class="pk-c" data-id="${id}"><img src="${cardImg(c.card_id, "normal")}" alt="${esc(c.name)}" loading="lazy"></div>`; }).join("")}</div><div class="pk-panel"></div>`;
  document.body.appendChild(el);
  const strip = el.querySelector(".pk-strip");
  const center = i => { const n = strip.children[i]; if (n) strip.scrollLeft = n.offsetLeft - (strip.clientWidth - n.clientWidth) / 2; };
  requestAnimationFrame(() => { center(PK.i); peekPanel(); });
  strip.addEventListener("scroll", () => { clearTimeout(PK.t); PK.t = setTimeout(() => {
    const mid = strip.scrollLeft + strip.clientWidth / 2; let best = 0, bd = 1e9;
    [...strip.children].forEach((n, k) => { const dd = Math.abs(n.offsetLeft + n.clientWidth / 2 - mid); if (dd < bd) { bd = dd; best = k; } });
    if (best !== PK.i) { PK.i = best; peekPanel(); } }, 70); }, { passive: true });
  el.addEventListener("click", e => {
    if (e.target === el || e.target === strip) return peekClose();
    const c = e.target.closest(".pk-c"); if (c && [...strip.children].indexOf(c) !== PK.i) { PK.i = [...strip.children].indexOf(c); strip.scrollTo({ left: c.offsetLeft - (strip.clientWidth - c.clientWidth) / 2, behavior: "smooth" }); peekPanel(); return; }
    const a = e.target.closest("[data-a]"); if (a) peekAct(a.dataset.a, a.dataset.v);
  });
}
function peekClose() { $(".peek")?.remove(); }
function peekPanel() {
  const p = $(".peek .pk-panel"); if (!p) return;
  const id = PK.order[PK.i], c = Store.get("deck_cards", id); if (!c) return;
  const cd = DV.cards?.get(c.card_id), pr = Cards.price(cd), own = ownedCount(c.name), probs = DV.probs?.cards.get(id) || [];
  const boards = [["commander", `<i class="ms ms-commander"></i>`], ["main", "Mainboard"], ["side", "SB"], ["maybe", "Considering"]];
  p.innerHTML = `<div class="row" style="align-items:flex-start"><div class="grow" style="min-width:0"><div class="pk-n">${c.qty > 1 ? `${c.qty}× ` : ""}${esc(c.name)}${gcCategory(c.name) ? ` <span class="tag gold" style="margin:0">GC</span>` : ""}</div>
      <div class="pk-s">${cd ? setIcon(cd.setCode) + " " + esc(cd.setName || cd.setCode) + ` <span class="muted">#${esc(cd.number || "")}</span>` : ""}</div>
      <div class="pk-s"><b style="color:var(--blue)">MARKET</b> ${pr != null ? money(pr) : "–"}<span style="margin-left:22px">${own} ${icon("inbox", "s")}</span>${!isBasic(c) ? `<span class="muted" style="margin-left:10px;font-size:15px">${esc(peekWhere(c))}</span>` : ""}</div></div>
      ${DV.locked ? "" : `<div class="q"><button class="ib" data-a="qty" data-v="-1">${icon("remove")}</button><b>${c.qty}</b><button class="ib" data-a="qty" data-v="1">${icon("add")}</button></div>`}</div>
    ${probs.map(r => `<div class="probl" style="margin-top:6px">${icon("warn", "s")} ${esc(r)}</div>`).join("")}
    <div class="pk-boards">${boards.map(([k, l]) => `<button class="chip ${c.board === k ? "on" : ""}" data-a="board" data-v="${k}">${l}</button>`).join("")}</div>
    <div class="pk-acts"><button class="ib" data-a="print" title="Change printing">${icon("swap")}</button><button class="ib" data-a="own" title="Add to collection">${icon("libadd")}</button><button class="ib" data-a="card" title="Card page">${icon("info")}</button><button class="ib" data-a="more" title="More">${icon("more")}</button></div>`;
}
function peekWhere(c) { const d = Store.get("decks", DV.id); if (!d) return ""; const s = cardStatus(d, c);
  return s.mine >= c.qty ? "in deck box" : s.mine + s.freeN >= c.qty ? (s.free[0]?.label || "") : s.otherN ? `in ${s.other[0].deck.name}` : ""; }
async function peekAct(a, v) {
  const id = PK.order[PK.i], c = Store.get("deck_cards", id); if (!c) return;
  if (a === "qty") { const q = c.qty + +v;
    if (q <= 0) { Store.remove("deck_cards", id); afterDeckChange(); PK.order.splice(PK.i, 1); const s = $(".peek .pk-strip"); s?.children[PK.i]?.remove(); if (!PK.order.length) return peekClose(); PK.i = Math.min(PK.i, PK.order.length - 1); }
    else { Store.save("deck_cards", { ...c, qty: q }); afterDeckChange(); } }
  else if (a === "board") { if (v !== c.board) { Store.save("deck_cards", { ...c, board: v }); afterDeckChange(); } }
  else if (a === "card") { peekClose(); return go("card", c.card_id); }
  else if (a === "own") { const cd = await Cards.get(c.card_id); if (cd) { peekClose(); addSheet(cd, { dest: "collection" }); } return; }
  else if (a === "more") { peekClose(); return deckLineMenu(id); }
  else if (a === "print") { const ps = await Cards.printings(c.name); const nv = await pickPrinting(ps, c.card_id);
    if (nv) { Store.save("deck_cards", { ...c, card_id: nv }); const img = $(`.peek .pk-c[data-id="${id}"] img`); if (img) img.src = cardImg(nv, "normal");
      const cd = await Cards.get(nv); if (cd) DV.cards.set(nv, cd); afterDeckChange(); } }
  peekPanel();
}
/** Re-check problems and refresh the list behind the popup. */
function afterDeckChange() { const d = Store.get("decks", DV.id); if (d) DV.probs = deckProblems(d, deckCards(d.id)); if (route.v === "deck") deckRefresh(); }

// ------------------------------------------------------------------------------------------------ deck search with filters
// The filter button on a deck opens the full card search (all the filters) in "add to this deck" mode: results get a +,
// show how many you own, and the back arrow returns to the deck. It keeps its own filters and results.
const DSR = { q: "", tab: "cards", res: null, busy: false, view: "list", showRes: false, seq: 0, setq: "", open: {} };
let MAIN_SR = null, MAIN_FS = null;
const ownChip = name => { const n = ownedCount(name); return `<span class="ownchip ${n ? "ok" : ""}" style="${n ? "" : "color:var(--muted)"}">${icon("inbox", "s")} ${n}</span>`; };
function deckFilterOpen(id) {
  if (!DV.fs || DV.fsDeck !== id) { DV.fs = FS_DEFAULT(); DV.fsDeck = id; const f = deckFmt(); if (f) DV.fs.legal = [f]; }
  if (DV.board === "commander" && !DV.fs.added.some(f => f.q === "is:commander")) DV.fs.added.push({ sec: "misc", label: "Can be your commander", q: "is:commander" });
  if (DV.board !== "commander") DV.fs.added = DV.fs.added.filter(f => f.q !== "is:commander");
  DSR.q = DV.q || ""; DSR.res = null; DSR.showRes = !!DSR.q.trim();
  go("dsearch", id); if (DSR.showRes) runSearch();
}
V.dsearch = id => {
  const d = Store.get("decks", id); if (!d) return `<div class="empty">Deck deleted.</div>`;
  if (SR !== DSR) { MAIN_SR = SR; SR = DSR; } if (!DV.fs) DV.fs = FS_DEFAULT(); if (FS !== DV.fs) { MAIN_FS = FS; FS = DV.fs; }
  const res = SR.showRes || SR.q.trim();
  const bar = `<div class="sticky"><div class="sbar"><div class="searchbar">${icon("search")}<input id="sq" placeholder="${DV.board === "commander" ? "Search for your commander" : "Search cards to add"}" value="${esc(SR.q)}" autocomplete="off" enterkeyhint="search">
      ${SR.q ? `<button class="ib" onclick="SR.q='';SR.res=null;SR.showRes=false;redraw()">${icon("close")}</button>` : ""}</div>
      ${res ? `<button class="ib ${filtersActive() ? "on" : ""}" onclick="SR.showRes=false;redraw()" title="Filters">${icon("filter")}</button>` : ""}</div>
    <div class="row center" style="margin:6px 0 4px;gap:10px"><span class="muted grow">${res && SR.res ? SR.res.length + " cards" : res ? "" : "Set filters, then tap search"}</span><button class="chip" onclick="deckBoard()">${BOARDS.find(b => b[0] === DV.board)[1]} ${icon("unfold", "s")}</button></div></div>`;
  return bar + (res ? deckResults(d) : filterPage()) + `<div class="fabs"><button class="fab" onclick="SR.showRes=true;runSearch()">${icon("search")}</button></div>`;
};
V.dsearch.title = id => `Add to ${esc(Store.get("decks", id)?.name || "deck")}`;
V.dsearch.after = () => V.search.after();
function deckResults(d) {
  const r = SR.res; if (!r) return `<div class="empty"><span class="spinner"></span></div>`;
  if (!r.length) return `<div class="empty">${icon("search")}No cards found.</div>`;
  const inDeck = new Map(); for (const c of deckCards(d.id)) inDeck.set(c.name, (inDeck.get(c.name) || 0) + c.qty);
  return r.map(c => { const pr = Cards.price(c), n = inDeck.get(c.name);
    return `<div class="dline" onclick="go('card','${c.id}')"><div class="art" style="background-image:url('${esc(artCrop(c.image))}')">${pr != null ? `<span class="badge p">${moneyK(pr)}</span>` : ""}${c.legal?.length && !c.legal.includes(d.format) && !["casual", "cube"].includes(d.format) ? `<span class="badge tl" style="font-size:13px">Not legal</span>` : ""}</div>
      <div class="info"><div class="n">${esc(c.name)}</div><div style="margin-top:4px">${mana(c.manaCost)}</div>${n ? `<div class="muted small indeck" style="margin-top:4px">${icon("decks", "s")} ${n} in this deck</div>` : ""}</div>
      <div class="qc">${resCtl(c, d.id)}</div></div>`; }).join("");
}
async function dsAdd(cardId) {
  const id = route.arg, c = SR.res?.find(x => x.id === cardId) || await Cards.get(cardId); if (!c) return;
  const was = DV.board; deckAdd(id, c, 1, was);
  toast(`Added ${c.name}${was !== "main" ? " to " + BOARDS.find(b => b[0] === was)[1] : ""}`);
  if (was === "commander") { DV.board = "main"; DV.fs.added = DV.fs.added.filter(f => f.q !== "is:commander"); return back(); }
  redraw();
}

// ------------------------------------------------------------------------------------------------ +/− on search results
/** A search result's control: "+" when it isn't on the board you're adding to, "− n +" once it is (live). */
function resCtl(c, did) {
  const rows = deckCards(did).filter(x => x.name === c.name && x.board === DV.board), n = rows.reduce((t, x) => t + x.qty, 0);
  return `<div class="rq" data-rq="${c.id}">${n ? `<div class="q"><button class="ib" onclick="event.stopPropagation();resQty('${c.id}',-1)">${icon("remove")}</button><b>${n}</b><button class="ib" onclick="event.stopPropagation();resQty('${c.id}',1)">${icon("add")}</button></div>`
    : `<button class="ib" onclick="event.stopPropagation();resQty('${c.id}',1)">${icon("add", "l")}</button>`}${ownChip(c.name)}</div>`;
}
async function resQty(cardId, d) {
  const did = route.v === "dsearch" ? route.arg : DV.id;
  const c = (route.v === "dsearch" ? SR.res : DV.res)?.find(x => x.id === cardId) || await Cards.get(cardId); if (!c) return;
  const rows = deckCards(did).filter(x => x.name === c.name && x.board === DV.board);
  const was = DV.board;
  if (d > 0) { if (rows.length) Store.save("deck_cards", { ...rows[0], qty: rows[0].qty + 1 }); else { deckAdd(did, c, 1, was); toast(`Added ${c.name}${was !== "main" ? " to " + BOARDS.find(b => b[0] === was)[1] : ""}`); } }
  else if (rows.length) { const r = rows[rows.length - 1]; if (r.qty > 1) Store.save("deck_cards", { ...r, qty: r.qty - 1 }); else Store.remove("deck_cards", r.id); }
  if (was === "commander" && d > 0 && !rows.length) {            // commander picked: back to adding the 99
    DV.board = "main"; if (DV.fs) DV.fs.added = DV.fs.added.filter(f => f.q !== "is:commander");
    if (route.v === "dsearch") return back();
    const i = $("#dq"); if (i) i.placeholder = "Add cards";
  }
  // update just this row's control, so the list and the keyboard stay put
  const el = document.querySelector(`[data-rq="${cardId}"]`);
  if (el) { const t = document.createElement("div"); t.innerHTML = resCtl(c, did); el.replaceWith(t.firstElementChild); }
  if (route.v === "dsearch") { const n = el?.closest(".dline")?.querySelector(".indeck"); if (n) n.remove(); }
}

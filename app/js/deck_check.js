/* Deck problems (deck size, copies, legality, commander colors) shown on each card, and the ManaBox-style big card popup. */
"use strict";

IC.warn = "M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z";
const CMD_FMTS = ["commander", "brawl", "oathbreaker"];
const COLOR_NAME = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" };
const NUM_WORD = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
/** Every card whose own text lets a deck run more than the usual number (Scryfall o:"a deck can have", Dec 2026).
    New ones are picked up from their text; this list covers a card whose text hasn't loaded yet. */
const COPY_CARDS = new Map([["Nazgûl", 9], ["Seven Dwarves", 7], ...["Cid, Timeless Artificer", "Dragon's Approach", "Hare Apparent", "Persistent Petitioners", "Rat Colony",
  "Relentless Rats", "Shadowborn Apostle", "Slime Against Humanity", "Sphinx's Approach", "Tempest Hawk", "Templar Knight"].map(n => [n, Infinity])]);
/** The card's own copy rule: Infinity, a number, or null when it has none. "Search your library for any number of
    cards named..." (Legion Conquistador, Squadron Hawk) isn't one. */
function ownLimit(name, cd) {
  const t = cd?.oracleText || "";
  if (/a deck can have any number of cards named/i.test(t)) return Infinity;
  const m = t.match(/a deck can have up to (\w+) cards named/i); if (m) { const n = NUM_WORD[m[1].toLowerCase()] || +m[1]; if (n) return n; }
  return COPY_CARDS.get(name) ?? null;
}
/** How many copies a singleton deck may have of a card. null = can't tell yet, the card's text hasn't loaded. */
function copyLimit(dc, cd) {
  if (isBasic(dc) || /Basic/.test(cd?.typeLine || "")) return Infinity;
  return ownLimit(dc.name, cd) ?? (cd ? 1 : null);
}
/** "Up to 9 per deck" / "Any number per deck" on the cards that break the usual limit, "" on the rest. */
const copyText = (name, cd) => { const n = ownLimit(name, cd); return n == null ? "" : n === Infinity ? "Any number per deck" : `Up to ${n} per deck`; };
const copyTag = (name, cd) => { const t = copyText(name, cd); return t ? `<div class="copyn">${icon("decks", "s")} ${t}</div>` : ""; };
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

/** Problems for a deck: { cards: Map(deck_card id -> [reason]), general: [reason], size: wrong number of cards or "", any } */
function deckProblems(d, cs) {
  const cards = new Map(), general = [], add = (c, r) => { const l = cards.get(c.id) || cards.set(c.id, []).get(c.id); if (!l.includes(r)) l.push(r); };
  const get = c => DV.cards?.get(c.card_id), fmt = d.format, isCmd = CMD_FMTS.includes(fmt), checkLegal = !["casual", "cube"].includes(fmt);
  const play = cs.filter(c => c.board === "main" || c.board === "commander"), cmds = cs.filter(c => c.board === "commander");
  for (const c of play) { const cd = get(c); if (!cd || !checkLegal) continue;
    if (cd.banned?.includes(fmt)) add(c, `Banned in ${fmtLabel(fmt)}`);
    else if (cd.legal?.length && !legalIn(cd, fmt)) add(c, `Not legal in ${fmtLabel(fmt)}`); }
  if (isCmd || ["standard", "pioneer", "modern", "legacy", "vintage", "pauper"].includes(fmt)) {
    const byName = new Map(); for (const c of play) (byName.get(c.name) || byName.set(c.name, []).get(c.name)).push(c);
    for (const [name, rows] of byName) { const n = rows.reduce((t, c) => t + c.qty, 0), cd = rows.map(get).find(Boolean), one = copyLimit(rows[0], cd); if (one == null) continue;
      const lim = isCmd ? one : Math.max(4, one);
      if (n > lim) rows.forEach(c => add(c, ownLimit(name, cd) != null ? `${n} copies: a deck can have up to ${lim}` : isCmd ? `${n} copies: ${fmtLabel(fmt)} allows only 1` : `${n} copies: max ${lim}`)); }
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
  let size = ""; if (checkLegal && count && (count < target || isCmd && count > target))      // an empty deck isn't wrong yet
    size = `${count} card${count === 1 ? "" : "s"}: ${/^[aeiou]/.test(fmt) ? "an" : "a"} ${fmtLabel(fmt)} deck needs ${isCmd ? "exactly" : "at least"} ${target} (${count < target ? `add ${target - count} more` : `take out ${count - target}`})`;
  return { cards, general, size, any: cards.size > 0 || general.length > 0 || !!size };
}
function probBadge(dcId) {
  const p = DV.probs?.cards.get(dcId); if (!p) return "";
  return `<span class="badge tl warnb" title="${esc(p.join(" · "))}" onclick="event.stopPropagation();toast(${esc(JSON.stringify(p.join(" · ")))},4000)">${icon("warn", "s")}</span>`;
}
const probLine = dcId => { const p = DV.probs?.cards.get(dcId); return p ? `<div class="probl">${icon("warn", "s")} ${esc(p.join(" · "))}</div>` : ""; };
/** Everything wrong with the deck, one line each: [[card name or "", what's wrong]]. */
function legalityLines(d) {
  const p = DV.probs, seen = new Set(), out = (p?.general || []).map(g => ["", g]);
  for (const c of deckCards(d.id)) { const r = p?.cards.get(c.id); if (!r) continue; const k = c.name + r.join(); if (!seen.has(k)) { seen.add(k); out.push([c.name, r.join(" · ")]); } }
  if (p?.size) out.push(["", p.size]);      // last: an unfinished deck is always short, and the one-line bar should show a banned card first
  return out;
}
/** Top of the Info tab: the problems when there are any, otherwise one small line. */
function legalityCard(d) {
  if (!DV.probs) return "";
  const lines = legalityLines(d), main = deckCards(d.id).filter(c => c.board === "main" || c.board === "commander");
  if (lines.length) return `<div class="card-s legbad"><div class="t bad">${icon("warn")} Legality</div><div class="divs">${lines.map(([n, r]) => `<div class="bad" style="padding:6px 0">✗ ${n ? `<b>${esc(n)}</b>: ` : ""}${esc(r)}</div>`).join("")}</div></div>`;
  if (!main.length || ["casual", "cube"].includes(d.format) || main.some(c => !DV.cards?.get(c.card_id))) return "";
  return `<div class="legok">✓ Legal in ${fmtLabel(d.format)}</div>`;
}
/** The other tabs: one warning line at the very top that opens the full list. */
function legalityBar(d) {
  const l = DV.probs ? legalityLines(d) : [];
  return `<div id="dlegal">${l.length ? `<button class="legbar" onclick="DV.tab='info';redraw();window.scrollTo(0,0)">${icon("warn", "s")}<span class="grow">${l[0][0] ? `<b>${esc(l[0][0])}</b>: ` : ""}${esc(l[0][1])}${l.length > 1 ? ` <span class="more">+${l.length - 1} more</span>` : ""}</span>${icon("chev", "s")}</button>` : ""}</div>`;
}
/** After a change that only swaps part of the page (adding from the search box). */
function legalityBarRefresh() {
  const o = $("#dlegal"), d = Store.get("decks", DV.id); if (!o || !d) return;
  const cs = deckCards(d.id); DV.probs = deckProblems(d, cs); o.outerHTML = legalityBar(d);
  const t = $(".appbar .title"); if (t && route.v === "deck") t.innerHTML = V.deck.title(d.id);      // the card count at the top, too
  // a card added a moment ago may not have its text yet: load it, then check again (once per card)
  const need = cs.map(c => c.card_id).filter(id => id && !DV.cards?.has(id) && !LEGAL_ASKED.has(id)); if (!need.length) return;
  need.forEach(id => LEGAL_ASKED.add(id));
  Cards.getMany(need).then(m => { DV.cards = DV.cards || new Map(); for (const [k, v] of m) DV.cards.set(k, v); if (m.size && route.v === "deck" && DV.id === d.id) legalityBarRefresh(); }).catch(() => need.forEach(id => LEGAL_ASKED.delete(id)));
}
const LEGAL_ASKED = new Set();

// ------------------------------------------------------------------------------------------------ editing a card in a deck
/** Tap a card in a deck list: the same form as the rest of the app (cardForm in ui.js). The count is of the printing and
    finish on screen, in this part of the deck. */
async function deckEdit(dcId) {
  const c = Store.get("deck_cards", dcId); if (!c) return;
  const d0 = Store.get("decks", c.deck_id), ids = (DV.order || []).filter(id => Store.get("deck_cards", id)), info = id => DV.cards?.get(id);
  const tagsOf = x => (x.category || "").split(",").map(t => t.trim()).filter(Boolean);
  const draft = r => cfDraft(r, { card_id: r.card_id, qty: r.qty, finish: rowFin(r, info(r.card_id)), board: r.board, proxies: r.proxies || 0, tags: tagsOf(r) });
  const es = [c, ...deckCards(c.deck_id).filter(r => r.id !== c.id && r.name === c.name && r.board === c.board)].map(draft);
  let e = es[0], st = e.st; const put = n => { e = n; st = n.st; }, show = to => put(cfGo(es, e, to, t => ({ card_id: st.card_id, finish: st.finish, ...t, qty: 0, board: c.board, proxies: 0, tags: tagsOf(c) })));
  const card = () => info(st.card_id) || { id: st.card_id, name: c.name, setCode: "", number: "", prices: {} };
  const copies = () => Store.byName(c.name).filter(i => i.card_id === st.card_id && !isWant(i)).sort((a, b) => (b.folder_id === d0?.box_id) - (a.folder_id === d0?.box_id) || (b.finish === st.finish) - (a.finish === st.finish));
  const boardName = b => BOARDS.find(x => x[0] === b)?.[1] || "deck";
  const body = () => { const x = card(), probs = DV.probs?.cards.get(e.row?.id || dcId) || [], where = isBasic(c) ? "" : peekWhere(c), limit = copyText(c.name, x);
    return cardForm(st, { edit: true, copies: e.row?.qty > 1 && cfBase(e) > 1 && !cfAdding(e) ? st.qty : 1, all: e.all, say: cfAddSay(e), id: x.id, name: c.name, set: x.setCode, setName: x.setName, number: x.number, img: cardImg(st.card_id), c: info(st.card_id), price: Cards.price(x, st.finish), page: true, dest: "line", boards: BOARDS, top: cardFormNav(ids, dcId),
      count: cfView(es, e, { where: c.board === "main" ? "in this deck" : c.board === "commander" ? "as commander" : `in ${boardName(c.board).toLowerCase()}`, label: s => boardName(s.board), print: s => { const p = info(s.card_id); return p ? `${(p.setCode || "").toUpperCase()} #${p.number}` : "Other printing"; }, gone: "out of the deck" }),
      own: ownPop(x, st.finish) + [where && popChip(esc(where)), limit && popChip(limit)].filter(Boolean).join("") + (gcCategory(c.name) ? ` <span class="tag gold" style="margin:0" title="${esc(gcCategory(c.name))}">Game Changer</span>` : ""),
      info: probs.map(r => `<div class="probl" style="margin-top:6px">${icon("warn", "s")} ${esc(r)}</div>`).join(""),
      acts: [...(copies().length ? [["mine", "edit", "Edit my copy", "Condition, what you paid, which binder…"]] : []), ["own", "libadd", "Add to collection"], ["wish", "wish", "Add to wishlist"], ["cover", "star", "Use as deck image"]],
      buttons: `${e.row ? `<button class="btn text danger" data-a="del" title="Take it out of the deck">${icon("trash")} Remove</button>` : ""}<span class="grow"></span><button class="btn text" data-a="x">Cancel</button><button class="btn primary" data-a="save">Save</button>` }); };
  const d = sheet(body(), async ev => {
    const t = ev.target.closest("button,[data-a]"); if (!t) return;
    const a = t.dataset.a, leave = then => cardFormLeave(changed(), save, again, then);
    if (t.dataset.copies) { cardFormRead(st); e.all = t.dataset.copies === "all"; return draw(); }
    if (t.dataset.q || t.dataset.fin || t.dataset.go || t.dataset.swap) { cardFormRead(st);
      if (t.dataset.q) { const was = e, sw = e.from.at(-1)?.e, n = sw?.st.qty; put(cfStep(es, e, +t.dataset.q)); const less = was.st.proxies - was.st.qty; if (less > 0) { was.st.proxies -= less; if (sw?.st.qty > n) sw.st.proxies += less; } }      // a switched copy given back takes its proxy along
      else if (t.dataset.fin) show({ finish: t.dataset.fin }); else if (t.dataset.go) put(es[+t.dataset.go]); else { const had = e.from.length ? st.proxies : 0; cfSwap(e, ["card_id", "finish"]); st = e.st; const s = e.src.st, move = Math.max(0, s.proxies - s.qty); s.proxies -= move; st.proxies = had + move; } return draw(); }
    if (t.dataset.prox) { cardFormRead(st); st.proxies = Math.max(0, Math.min(st.qty, st.proxies + +t.dataset.prox)); return draw(); }
    if (await cardFormTap(t, st, st.card_id)) return draw();
    if (t.dataset.step) return leave(() => deckEdit(t.dataset.step));
    if (a === "x") return closeSheet();
    if (a === "card") return leave(() => go("card", st.card_id));
    if (a === "cover") { Store.save("decks", { ...Store.get("decks", c.deck_id), cover_card_id: st.card_id }); return toast("That's the deck's picture now."); }
    if (a === "own" || a === "wish") return leave(async () => { const x = await Cards.get(st.card_id).catch(() => null); x ? addSheet(x, { dest: a === "wish" ? "wishlist" : "collection", finish: st.finish }) : toast("Couldn't look it up. Try again in a moment."); });
    if (a === "mine") return leave(async () => { const mine = copies(); if (!mine.length) return;
      const v = mine.length < 2 ? mine[0].id : await pick("Which copy?", mine.map(i => [i.id, `${i.qty}× ${esc(folderName(i.folder_id) || "No binder")} <small class="muted">· ${FINISHES.find(f => f[0] === i.finish)?.[1] || i.finish} · ${COND_SHORT[i.condition] || "NM"}</small>`]), ""); if (v) editItem(v); });
    if (a === "del") { closeSheet(); const now = Store.get("deck_cards", e.row.id), part = !e.all && now?.qty > 1; if (!now) return;
      part ? Store.save("deck_cards", { ...now, qty: now.qty - 1 }) : Store.remove("deck_cards", now.id); toast(`Removed ${part ? `1 of ${now.qty} copies of ` : ""}${c.name}`); return afterDeckChange(); }
    if (a === "print") {
      cardFormRead(st); const ps = await Cards.printings(info(st.card_id) || c.name).catch(() => []); if (!document.body.contains(d)) return;
      if (!ps.length) return toast("Couldn't look up its printings. Try again in a moment.");
      const v = await pickPrinting(ps, st.card_id, p => money(Cards.price(p, rowFin({ finish: st.finish }, p))), { mine: true }), p = v && ps.find(x => x.id === v);
      if (p) { DV.cards.set(p.id, p); const here = es.find(x => x.st.card_id === p.id && x.st.qty > 0), f = rowFin({ finish: st.finish }, p); show({ card_id: p.id, finish: here && !cfNum(es, `${p.id}|${f}`) ? here.st.finish : f }); }
      return again();
    }
    if (a === "save") return save();
  });
  const see = () => { if (e.seen == null) { cardFormRead(st); e.seen = JSON.stringify(st); } };
  const draw = () => { d.querySelector(".box").innerHTML = body(); see(); }, again = () => { sheetAgain(d); draw(); }; see();
  const dirty = x => x.row ? x.out > 0 || (x.seen != null && JSON.stringify(x.st) !== x.seen) : x.st.qty > 0, changed = () => { cardFormRead(st); return es.some(dirty); };
  const save = async () => {
    cardFormRead(st); closeSheet(); const had = window.proxIn?.(c.name) || 0; let gone = 0; const todo = es.filter(x => dirty(x) || (x === e && x.row));
    const add = (s, n) => deckAdd(c.deck_id, info(s.card_id) || { id: s.card_id, name: c.name, manaValue: c.mana_value, typeLine: c.type_line, colors: c.colors }, n, s.board, s.finish), tag = (row, s) => { const v = s.tags.join(","); if (row && (row.category || "") !== v) Store.save("deck_cards", { ...Store.get("deck_cards", row.id), category: v }); };
    const prox = (row, by) => { const now = by && Store.get("deck_cards", row.id); if (now) Store.save("deck_cards", { ...now, proxies: Math.max(0, (now.proxies || 0) + by) }); };
    for (const x of todo.filter(x => !x.row && x.st.qty > 0)) { const s = x.st; let left = s.qty, line = null, moved = 0;
      for (const { e: from, n } of x.from) { const row = Store.get("deck_cards", from.row.id); if (row) { moved += proxOf(row); line = deckSet(row, { card_id: s.card_id, finish: s.finish, board: s.board }, n); left -= n; const still = Store.get("deck_cards", row.id); moved -= still && still.id !== line.id ? proxOf(still) : 0; } }
      if (left > 0) line = line ? Store.save("deck_cards", { ...line, qty: line.qty + left }) : add(s, left); tag(line, s); prox(line, Math.min(s.proxies, s.qty) - moved); }
    for (const x of todo.filter(x => x.row)) { const s = x.st, base = cfBase(x), n = s.qty - base, tags = s.tags.join(","), tagged = tags !== tagsOf(x.row).join(","), to = s.board !== x.row.board ? { board: s.board } : {};
      if (!base) { if (s.qty) { const row = add(s, s.qty); tag(row, s); prox(row, Math.min(s.proxies, s.qty)); } continue; }
      const was = Store.get("deck_cards", x.row.id); if (!was) continue; const px = Math.min(s.proxies, s.qty) !== (was.proxies || 0) ? { proxies: Math.min(s.proxies, s.qty) } : null;
      if (!s.qty) { was.qty > base ? Store.save("deck_cards", { ...was, qty: was.qty - base }) : Store.remove("deck_cards", was.id); gone += base; continue; }
      if (n > 0 && to.board) { deckSet(Store.save("deck_cards", { ...was, qty: was.qty + n, ...px }), { ...to, ...(tagged ? { category: tags } : {}) }, n); continue; }      // more copies: only the new ones are different
      const row = n || tagged || px ? Store.save("deck_cards", { ...was, qty: was.qty + n, ...px, ...(tagged ? { category: tags } : {}) }) : was;      // the count, the proxies and the tags are the whole line's
      if (to.board) deckSet(row, to, x.all ? row.qty : 1); }
    const kept = had && had - proxIn(c.name);
    if (kept > 0 && proxFree(c.name) >= kept) toastAct(`${kept > 1 ? `${kept} proxies` : "The proxy"} of ${c.name} ${kept > 1 ? "are" : "is"} on your spare list now.`, "I don't have it", () => { proxSet(c.name, proxHave(c.name) - kept); redrawBehind(); });
    else if (gone) toast(`Removed ${gone > 1 ? `${gone} copies of ` : ""}${c.name}`);
    afterDeckChange();
  };
}
function peekWhere(c) { const d = Store.get("decks", DV.id); if (!d) return ""; const s = cardStatus(d, c); if (whereSaid(d, c, s)) return "";
  return s.mine >= c.qty ? "in deck box" : s.mine + s.freeN >= c.qty ? (s.free[0]?.label || "") : s.otherN ? `in ${s.other[0].deck.name}` : ""; }
/** Re-check problems and refresh the list. */
function afterDeckChange() { const d = Store.get("decks", DV.id); if (d) DV.probs = deckProblems(d, deckCards(d.id)); if (route.v === "deck") deckRefresh(); }

// ------------------------------------------------------------------------------------------------ deck search with filters
// The filter button on a deck opens the full card search (all the filters) in "add to this deck" mode: results get a +,
// show how many you own, and the back arrow returns to the deck. It keeps its own filters and results.
const DSR = { q: "", tab: "cards", res: null, busy: false, view: "list", showRes: false, seq: 0, setq: "", open: {} };
let MAIN_SR = null, MAIN_FS = null;
function deckFilterOpen(id) {
  if (!DV.fs || DV.fsDeck !== id) { DV.fs = FS_DEFAULT(); DV.fsDeck = id; const f = deckFmt(); if (f) DV.fs.legal = [f]; }
  if (DV.board === "commander") {                                 // picking the commander: legal commanders, any colors
    if (!DV.fs.added.some(f => f.q === "is:commander")) DV.fs.added.push({ sec: "misc", label: "Can be your commander", q: "is:commander" });
    if (DV.fs.autoColors) { DV.fs.colors = []; DV.fs.cmode = "="; DV.fs.ident = false; DV.fs.autoColors = false; }
  } else {
    DV.fs.added = DV.fs.added.filter(f => f.q !== "is:commander");
    const ci = deckIdent();                                       // the 99: only cards in your commander's colors
    if (ci != null && (!DV.fs.colors.length || DV.fs.autoColors)) { DV.fs.colors = ci ? ci.split("") : ["C"]; DV.fs.cmode = "cmd"; DV.fs.ident = true; DV.fs.autoColors = true; }
  }
  DSR.q = DV.q || ""; DSR.res = null; DSR.showRes = !!DSR.q.trim();
  go("dsearch", id); if (DSR.showRes) runSearch();
}
V.dsearch = id => {
  const d = Store.get("decks", id); if (!d) return `<div class="empty">Deck deleted.</div>`;
  if (SR !== DSR) { MAIN_SR = SR; SR = DSR; } if (!DV.fs) DV.fs = FS_DEFAULT(); if (FS !== DV.fs) { MAIN_FS = FS; FS = DV.fs; }
  const res = SR.showRes || SR.q.trim();
  const bar = `<div class="sticky"><div class="sbar"><div class="searchbar">${icon("search")}<input id="sq" placeholder="${DV.board === "commander" ? "Search for your commander" : "Search cards to add"}" value="${esc(SR.q)}" autocomplete="off" enterkeyhint="search">
      ${SR.q ? `<button class="ib" onclick="SR.q='';SR.res=null;SR.showRes=false;redraw()" title="Clear the search">${icon("close")}</button>` : ""}</div>
      ${res ? `<button class="ib ${filtersActive() ? "on" : ""}" onclick="SR.showRes=false;redraw()" title="Filter by color, type, price…">${icon("filter")}</button>` : ""}</div>
    <div class="row center" style="margin:6px 0 4px;gap:10px"><span class="muted grow">${res && SR.res ? SR.lost ? "" : SR.res.length + " cards" : res ? "" : "Set filters, then tap Apply"}</span><button class="chip" onclick="deckBoard()" title="Which part of the deck cards are added to">${BOARDS.find(b => b[0] === DV.board)[1]} ${icon("unfold", "s")}</button></div></div>`;
  return bar + (res ? deckResults(d) : filterPage()) + `<div class="fabs">${res ? `<button class="fab" onclick="window.scrollTo(0,0);$('#sq').focus()" title="Back to the search box">${icon("search")}</button>` : `${clearFab()}<button class="fab wide" onclick="pendAll();SR.showRes=true;runSearch();window.scrollTo(0,0)">${icon("check")} Apply filters</button>`}</div>`;
};
V.dsearch.title = id => `Add to ${esc(Store.get("decks", id)?.name || "deck")}`;
V.dsearch.after = () => V.search.after();
function deckResults(d) {
  const r = SR.res; if (!r) return `<div class="empty"><span class="spinner"></span></div>`;
  if (!r.length) return SR.lost ? LOST.html("runSearch()") : `<div class="empty">${icon("search")}No cards found.</div>`;
  const inDeck = new Map(); for (const c of deckCards(d.id)) inDeck.set(c.name, (inDeck.get(c.name) || 0) + c.qty);
  return (SR.lost ? LOST.note(SR.q) : "") + r.map(c => { const n = inDeck.get(c.name);
    return `<div class="dline" onclick="resView('${c.id}')">${resArt(c, c.legal?.length && !c.legal.includes(d.format) && !["casual", "cube"].includes(d.format))}
      <div class="info"><div class="n">${esc(c.name)}</div><div style="margin-top:4px">${mana(c.manaCost)}</div>${copyTag(c.name, c)}${resPrint(c)}${n ? `<div class="muted small indeck" style="margin-top:4px">${icon("decks", "s")} ${n} in this deck</div>` : ""}</div>
      <div class="qc">${resCtl(c, d.id)}</div></div>`; }).join("");
}

// ------------------------------------------------------------------------------------------------ +/− on search results
/** A search result's control: "+" when it isn't on the board you're adding to, "− n +" once it is (live). */
function resCtl(c, did) {
  const n = resRow(c, did)?.qty || 0, all = resLines(c, did).reduce((t, x) => t + x.qty, 0);
  return `<div class="rq" data-rq="${c.id}">${n ? `<div class="q"><button class="ib" onclick="event.stopPropagation();resQty('${c.id}',-1)" title="One less in the deck">${icon("remove")}</button><b>${n}</b><button class="ib" onclick="event.stopPropagation();resQty('${c.id}',1)" title="One more in the deck">${icon("add")}</button></div>`
    : `<button class="ib" onclick="event.stopPropagation();resQty('${c.id}',1)" title="Add to the deck (${esc(BOARDS.find(b => b[0] === DV.board)[1])})">${icon("add", "l")}</button>`}${all > n ? `<span class="muted small">${all} ${n ? "in all" : "in deck"}</span>` : ""}</div>`;
}
const resQty = (cardId, d) => resTap(() => resQtyNow(cardId, d));
async function resQtyNow(cardId, d) {
  const did = route.v === "dsearch" ? route.arg : DV.id;
  let c = (route.v === "dsearch" ? SR.res : DV.res)?.find(x => x.id === cardId) || await Cards.get(cardId); if (!c) return;
  const row = resRow(c, did), src = resSel(c, did).src;
  const was = DV.board;
  if (row) LAST_PRINT.set(c, resCard(c, did), rowFin(row, resCard(c, did)));      // − and + stay on this printing, also once it's at 0
  if (d > 0) { if (row) Store.save("deck_cards", { ...row, qty: row.qty + 1 }); else {
    const p = await resReal(c, did), fin = resFin(c, did, p); deckAdd(did, p, 1, was, fin); if (!["std", "c"].includes(src)) LAST_PRINT.set(c, p, fin);
    toast(`Added ${c.name} (${p.setCode} #${p.number}${fin === "nonfoil" ? "" : ", " + fin})${was !== "main" ? " to " + BOARDS.find(b => b[0] === was)[1] : ""}`); } }
  else if (row) { if (row.qty > 1) Store.save("deck_cards", { ...row, qty: row.qty - 1 }); else Store.remove("deck_cards", row.id); }
  if (was === "commander" && d > 0 && !row) {            // commander picked: back to adding the 99
    DV.board = "main"; if (DV.fs) DV.fs.added = DV.fs.added.filter(f => f.q !== "is:commander");
    if (route.v === "dsearch") return back();
    const i = $("#dq"); if (i) i.placeholder = "Add cards";
  }
  if (route.v === "deck") legalityBarRefresh();
  // update just this row's control, so the list and the keyboard stay put
  resPaint(cardId); const el = document.querySelector(`[data-rq="${cardId}"]`);
  if (route.v === "dsearch") { const n = el?.closest(".dline")?.querySelector(".indeck"); if (n) n.remove(); }
}

/** The deck's commander color identity ("UB", "" for colorless), or null when it has no commander (or isn't loaded yet). */
function deckIdent(id = DV.id) {
  const d = Store.get("decks", id); if (!d || !CMD_FMTS.includes(d.format)) return null;
  const cmds = deckCards(id).filter(c => c.board === "commander"); if (!cmds.length) return null;
  const cds = cmds.map(c => DV.cards?.get(c.card_id)); if (cds.some(x => !x)) return null;
  return ["W", "U", "B", "R", "G"].filter(k => cds.some(cd => (cd.colorIdentity || "").includes(k))).join("");
}
/** Extra query for a deck's quick search: the commander's colors. */
const deckColorQ = () => { if (DV.board === "commander") return ""; const ci = deckIdent(); return ci == null ? "" : `id<=${(ci || "c").toLowerCase()}`; };

// ------------------------------------------------------------------------------------------------ the deck's tokens
// Tokens are matched exactly: same name, power/toughness, colors and abilities. A deck that needs a 1/1 white Soldier
// doesn't count your 2/2 Soldiers. Different printings of the same token count together.
const TOKC = new Map(); let TOKC_LOADING = false;
const tokenKey = c => [c.name, c.power ?? "", c.toughness ?? "", [...(c.colors || "")].sort().join(""),
  (c.oracleText || "").toLowerCase().replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim()].join("|");
const COLOR_WORD = { W: "white", U: "blue", B: "black", R: "red", G: "green" };
function tokenDesc(c) {
  const col = [...(c.colors || "")].map(x => COLOR_WORD[x]).filter(Boolean).join(" ") || "colorless";
  const pt = c.power != null ? `${c.power}/${c.toughness} ` : "";
  const abil = (c.oracleText || "").replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
  return `${pt}${col}${abil ? " · " + abil.slice(0, 80) + (abil.length > 80 ? "…" : "") : ""}`;
}
async function tokenLoad(ids) {
  if (TOKC_LOADING) return; TOKC_LOADING = true;
  try { const m = await Cards.getMany(ids); for (const [id, c] of m) TOKC.set(id, c); for (const id of ids) if (!TOKC.has(id)) TOKC.set(id, null); }
  catch { for (const id of ids) if (!TOKC.has(id)) TOKC.set(id, null); }
  TOKC_LOADING = false; if (route.v === "deck" && DV.tab === "info") redrawBehind();
}
/** Tokens the deck makes, matched exactly against your scanned tokens. null while token details are loading. */
function deckTokens(cs) {
  const need = new Map(), ownedItems = Store.rows("items").filter(i => isToken(i) && !isWish(i));
  const ids = new Set(ownedItems.map(i => i.card_id).filter(Boolean));
  for (const c of cs) { if (c.board !== "main" && c.board !== "commander") continue; const cd = DV.cards?.get(c.card_id); if (!cd) continue;
    for (const t of cd.tokens || []) if (t?.id) { ids.add(t.id); const e = need.get(t.id) || need.set(t.id, { id: t.id, name: t.name, from: [] }).get(t.id); if (!e.from.includes(c.name)) e.from.push(c.name); } }
  const missing = [...ids].filter(id => !TOKC.has(id)); if (missing.length) { tokenLoad(missing); return null; }
  const owned = new Map();
  for (const i of ownedItems) { const c = TOKC.get(i.card_id); const k = c ? tokenKey(c) : `${i.name}|?`; owned.set(k, (owned.get(k) || 0) + i.qty); }
  const byKey = new Map();                     // one line per distinct token, even when several cards point at different printings of it
  for (const t of need.values()) { const c = TOKC.get(t.id); const k = c ? tokenKey(c) : `${t.name}|?`;
    const e = byKey.get(k) || byKey.set(k, { ...t, desc: c ? tokenDesc(c) : "", have: owned.get(k) || 0, from: [] }).get(k);
    for (const f of t.from) if (!e.from.includes(f)) e.from.push(f); }
  return [...byKey.values()].sort((a, b) => (a.have > 0) - (b.have > 0) || a.name.localeCompare(b.name));
}
function tokensCard(cs) {
  const ts = deckTokens(cs);
  if (ts === null) return `<div class="card-s"><div class="t">Tokens</div><div class="muted"><span class="spinner" style="width:14px;height:14px;border-width:2px"></span> loading token details…</div></div>`;
  if (!ts.length) return "";
  const got = ts.filter(t => t.have > 0).length;
  return `<div class="card-s"><div class="t">Tokens <small>(you have ${got} of ${ts.length})</small></div>
    <div class="divs">${ts.map(t => `<div class="row" style="padding:7px 0;cursor:pointer" onclick="tokenView('${t.id}')"><span style="width:26px;text-align:center" class="${t.have ? "good" : "bad"}">${t.have ? "✓" : "✗"}</span>
      <div class="grow"><b>${esc(t.name)}</b> <span class="small">${esc(t.desc)}</span><div class="muted small">made by ${esc(t.from.slice(0, 3).join(", "))}${t.from.length > 3 ? ` +${t.from.length - 3} more` : ""}</div></div>${t.have ? `<span class="muted">${t.have} owned</span>` : `<span class="bad small">missing</span>`}</div>`).join("")}</div>
    <div class="muted small" style="margin-top:8px">Matched exactly: name, power/toughness, colors and abilities (any printing). Scan tokens with the phone or the sorter's Tokens mode.</div></div>`;
}
async function tokenView(id) { const c = await Cards.get(id); if (c) viewCard(c); }

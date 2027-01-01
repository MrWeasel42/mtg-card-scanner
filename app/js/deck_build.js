/* Mark a deck as built: every card on the list is physically in the deck, so each one either comes out of the collection
   (a copy you already had) or goes into it as a new copy, in the exact printing and finish on the list. One screen settles
   it card by card, with a starting guess that's right most of the time: a loose copy of the same printing is used,
   anything else is new. Everything ends up in the deck's box, and the whole thing can be undone. */
"use strict";

const BUILD_MODES = [["match", "Match by printing", "Uses your copy when it's the same printing and finish, or else a spare proxy. Everything else goes in as a new card."],
  ["new", "All new cards", "Adds a new copy of every card, even ones you already own."],
  ["mine", "Only cards I own", "Uses your copies in any printing, then your spare proxies. Nothing new is added to your collection."]];

/** The deck's lines that still need cards in its box: { c, card, fin, mine, short, srcs }. srcs: collection lines that could
    fill it, best first: { i, exact, deck } (deck = the other deck holding it). cards: looked up cards by id. */
function buildLines(id, cards, { side = true, basics = true } = {}) {
  const d = Store.get("decks", id), order = { commander: 0, main: 1, side: 2 };
  const lines = deckCards(id).filter(c => c.board !== "maybe" && c.qty > 0 && (side || c.board !== "side") && (basics || !isBasic(c)))
    .sort((a, b) => order[a.board] - order[b.board] || isBasic(a) - isBasic(b) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1))
    .map(c => { const card = cards.get(c.card_id) || null; return { c, card, fin: rowFin(c, card), mine: 0, short: c.qty, srcs: [] }; });
  const isIt = (l, i) => (i.finish || "nonfoil") === l.fin && (i.card_id === l.c.card_id || !!(l.card?.setCode && l.card.number && i.number) && printKey(l.card.setCode, l.card.number) === printKey(i.set_code, i.number));
  const inBox = i => !!d.box_id && i.folder_id === d.box_id, left = new Map();
  for (const exact of [true, false]) for (const l of lines) for (const i of Store.byName(l.c.name)) {       // copies already in the box: their own line first
    if (!l.short || !inBox(i) || (exact && !isIt(l, i))) continue;
    const have = left.get(i.id) ?? i.qty, n = Math.min(l.short, have); left.set(i.id, have - n); l.mine += n; l.short -= n;
  }
  for (const l of lines) l.srcs = Store.byName(l.c.name).filter(i => !isWant(i) && !inBox(i) && i.qty > 0).map(i => ({ i, exact: isIt(l, i), deck: boxDeck(i.folder_id) || null }))
    .sort((a, b) => !!a.deck - !!b.deck || b.exact - a.exact || isSpecial(a.i) - isSpecial(b.i) || (a.i.price || 0) - (b.i.price || 0));
  return lines;
}
/** Where each line's cards come from: line id -> { use: Map(item id -> copies), proxy: proxies, none: copies you don't have }. The rest is new. */
function buildPlan(lines, mode = "match") {
  const P = new Map(lines.map(l => [l.c.id, { use: new Map(), none: 0, proxy: Math.min(l.short, proxOf(l.c)) }]));
  if (mode !== "new") for (const exact of mode === "mine" ? [true, false] : [true]) for (const l of lines) buildFill(lines, P, l, s => !s.deck && (!exact || s.exact));
  const spare = new Map();                                                   // then a spare proxy, for cards you have no free copy of
  if (mode !== "new") for (const l of lines) { const p = P.get(l.c.id), free = spare.get(l.c.name) ?? (window.proxFree?.(l.c.name) || 0), n = l.srcs.some(s => !s.deck && !p.use.has(s.i.id) && mode === "match") ? 0 : Math.min(free, buildNew(P, l)); p.proxy += n; spare.set(l.c.name, free - n); }
  for (const l of lines) if (mode === "mine" || !l.card || (mode === "match" && l.c.standin)) P.get(l.c.id).none = buildNew(P, l);              // a card that can't be looked up can't be added
  return P;
}
const buildUsed = p => [...p.use.values()].reduce((t, n) => t + n, 0);
const buildNew = (P, l) => { const p = P.get(l.c.id); return l.short - buildUsed(p) - p.none - p.proxy; };
/** Copies of a collection line no other deck line is taking. */
const buildFree = (lines, P, l, s) => s.i.qty - lines.reduce((t, x) => t + (x === l ? 0 : P.get(x.c.id).use.get(s.i.id) || 0), 0);
/** Use your copies for what's still new on a line. */
function buildFill(lines, P, l, ok = () => true) {
  const p = P.get(l.c.id);
  for (const s of l.srcs) { const has = p.use.get(s.i.id) || 0, n = Math.min(buildNew(P, l), buildFree(lines, P, l, s) - has); if (n > 0 && ok(s)) p.use.set(s.i.id, has + n); }
}
/** One tap on a line: "mine", "new", "proxy" or "none" for all its copies. */
function buildSet(lines, P, l, how) {
  const p = P.get(l.c.id); p.use.clear(); p.none = p.proxy = 0;
  if (how === "proxy") p.proxy = l.short;
  if (how === "mine") buildFill(lines, P, l);
  if (how === "none" || !l.card) p.none = buildNew(P, l);
}
/** One copy more or less from one place (an item id, "new", "proxy" or "none"); the difference comes from, or goes back to, the others. */
function buildStep(lines, P, l, key, by) {
  const p = P.get(l.c.id), s = l.srcs.find(x => x.i.id === key), get = k => k === "new" ? buildNew(P, l) : k === "none" || k === "proxy" ? p[k] : p.use.get(k) || 0;
  const put = (k, n) => { if (k === "none" || k === "proxy") p[k] = n; else if (k !== "new") n ? p.use.set(k, n) : p.use.delete(k); };       // new is whatever is left
  if (by < 0) { if (!get(key)) return; const back = key === "new" || !l.card ? "none" : "new"; if (back === key) return; put(key, get(key) - 1); if (back === "none") p.none++; return; }
  if (key === "new" && !l.card || s && get(key) >= buildFree(lines, P, l, s)) return;
  const from = ["new", "none", "proxy", ...p.use.keys()].find(k => k !== key && get(k) > 0); if (!from) return;
  put(from, get(from) - 1); put(key, get(key) + 1);
}

/** Do it: your copies move into the deck's box, new ones are added there, and the deck is built. A copy in another printing
    changes the deck list to match what's really in the deck. Returns what happened, with what's needed to undo it. */
function buildRun(id, lines, P, { condition = "Near Mint", acquired_at = null, wish = false } = {}) {
  const names = new Set(lines.flatMap(l => l.c.standin ? [l.c.name, l.c.standin.name] : [l.c.name])), d = Store.get("decks", id), had = d.box_id && Store.get("folders", d.box_id);
  const undo = { deck: d, names, rows: { items: new Map(), deck_cards: new Map(deckCards(id).map(c => [c.id, c])) } };
  for (const n of names) for (const i of Store.byName(n)) undo.rows.items.set(i.id, i);
  const at = window.wishMark?.(), box = deckBox(d), out = { added: 0, pulled: 0, none: 0, proxy: 0, stand: 0, box, undo }; if (!had) undo.newBox = box.id;
  for (const l of lines) {
    const p = P.get(l.c.id), fresh = buildNew(P, l), at = Store.get("deck_cards", l.c.id);
    if (at && proxOf(at) !== p.proxy) Store.save("deck_cards", { ...at, proxies: p.proxy });       // first, so a printing switch below only moves real copies
    out.proxy += p.proxy;
    for (const [iid, n] of p.use) {
      const i = Store.get("items", iid); if (!i || n <= 0) continue;
      const k = Math.min(n, i.qty); moveQty(i, k, box.id); out.pulled += k;
      const row = Store.get("deck_cards", l.c.id);
      if (row && !l.srcs.find(s => s.i.id === iid).exact) deckSet(row, { card_id: i.card_id, finish: i.finish || "nonfoil" }, Math.min(k, row.qty));
    }
    if (fresh > 0) { addCopies(l.card, { qty: fresh, finish: l.fin, condition, folder_id: box.id, acquired_at }); out.added += fresh; }
    if (p.none > 0) { out.none += p.none; if (wish && l.card) addCopies(l.card, { qty: p.none, finish: l.fin, folder_id: wishFolder() }); }
  }
  // stand-ins go in for what you don't have yet, and come out when the real card went in
  for (const l of lines) { if (!l.c.standin) continue; const d = Store.get("decks", id), c = Store.get("deck_cards", l.c.id); if (!c?.standin) continue; const none = P.get(l.c.id).none, n = siBoxed(d, c);
    if (none) out.stand += n + siPut(d, c, none - n, box.id); else siOut(d, c); }
  Store.save("decks", { ...Store.get("decks", id), built: true }); undo.wish = window.wishSince?.(at);
  return out;
}
function buildUndo(u) { return window.proxHold ? proxHold(() => buildUndoRun(u)) : buildUndoRun(u); }
function buildUndoRun(u) {
  for (const n of u.names) for (const i of [...Store.byName(n)]) if (!u.rows.items.has(i.id)) Store.remove("items", i.id);
  for (const c of deckCards(u.deck.id)) if (!u.rows.deck_cards.has(c.id)) Store.remove("deck_cards", c.id);
  for (const t of ["items", "deck_cards"]) for (const [id, was] of u.rows[t]) if (Store.data[t].get(id) !== was) Store.save(t, { ...(t === "items" ? { prev_folder_id: null } : { proxies: null, standin: null }), ...was, deleted: false });
  Store.save("decks", { ...Store.get("decks", u.deck.id), built: !!u.deck.built, box_id: u.newBox ? null : u.deck.box_id });
  if (u.newBox) Store.remove("folders", u.newBox);
  if (u.wish) wishBack(u.wish, true);
}

/** The screen. Opens for a deck that isn't built yet, and again later to add cards to a built one. */
async function deckBuild(id, mode = "match") {
  const d = Store.get("decks", id); if (!d) return;
  if (Sync.partial()) return toast("Your library is still loading, so what you own isn't known yet. Try again in a moment.");
  const all = deckCards(id).filter(c => c.board !== "maybe"); if (!all.length) return toast("This deck has no cards yet.");
  const slow = setTimeout(() => toast("Looking up the deck's cards…"), 600);
  const cards = await Cards.getMany(all.map(c => c.card_id)).finally(() => clearTimeout(slow));
  const st = { mode, side: true, basics: true, condition: "Near Mint", got: "", wish: false, open: new Set(), more: false, box: false };
  const has = { side: all.some(c => c.board === "side"), basics: all.some(isBasic) };
  let lines, P; const reset = () => { lines = buildLines(id, cards, st); P = buildPlan(lines, st.mode || "match"); }; reset();
  const total = f => lines.reduce((t, l) => t + f(l), 0), printOf = i => `${setIcon(i.set_code)} ${esc((i.set_code || "").toUpperCase())} #${esc(i.number || "")}${(i.finish || "nonfoil") === "nonfoil" ? "" : ` ${ownFinName(i.finish)}`}${i.signed ? " signed" : ""}`;
  const where = s => s.deck ? `in your ${esc(s.deck.name)} deck` : s.i.folder_id && Store.get("folders", s.i.folder_id) ? `in ${esc(folderName(s.i.folder_id))}` : "not in a binder";
  const says = l => { const p = P.get(l.c.id), fresh = buildNew(P, l), many = l.short > 1, bits = [];
    for (const s of l.srcs) { const n = p.use.get(s.i.id); if (n) bits.push(`<span class="${s.deck ? "warn" : "good"}">Using ${many ? `${n} of yours` : "yours"}: ${printOf(s.i)}, ${where(s)}${s.deck ? " (comes out of that deck)" : ""}</span>${s.exact ? "" : `<br>The deck list switches to this printing.`}`); }
    if (fresh) bits.push(`${many ? `Adding ${fresh} new` : "Adding a new one"} to your collection`);
    if (p.proxy) bits.push(`${many ? `${p.proxy} ${p.proxy === 1 ? "proxy" : "proxies"}` : "A proxy"} in the deck, not added to your collection`);
    if (p.none) bits.push(`<span class="muted">${l.card ? `${many ? `${p.none} you don't have yet` : "You don't have it yet"}${l.c.standin ? `. ${esc(l.c.standin.name)} goes in for now` : ""}` : "Couldn't look this card up, so it can't be added"}</span>`);
    return bits.join("<br>"); };
  const step = (l, key, label, n, max) => `<div class="row small bsrc"><div class="grow">${label}</div>${l.short === 1 ? `<button class="cb ${n ? "on" : ""}" data-pick="${key}" data-id="${l.c.id}" title="Use this one"></button>`
    : `<button class="ib" data-by="-1" data-key="${key}" data-id="${l.c.id}" title="One less" ${n ? "" : "disabled"}>${icon("remove")}</button><b>${n}</b><button class="ib" data-by="1" data-key="${key}" data-id="${l.c.id}" title="One more" ${n < max ? "" : "disabled"}>${icon("add")}</button>`}</div>`;
  const row = l => { const p = P.get(l.c.id), used = buildUsed(p), fresh = buildNew(P, l), open = st.open.has(l.c.id);
    const b = (how, label, title, n) => `<button class="${n === l.short ? "on" : ""}" data-set="${how}" data-id="${l.c.id}" title="${title}">${label}</button>`;
    return `<div class="bline"><div class="row"><span class="thumb" style="background-image:url('${esc(cardImg(l.c.card_id))}')"></span><div class="grow" style="min-width:0"><div class="bn">${l.short > 1 ? `${l.short}× ` : ""}${esc(l.c.name)}</div>
        ${l.card ? `${altTag(l.card)}<div class="muted small">${printOf({ set_code: l.card.setCode, number: l.card.number, finish: l.fin })} · ${money(Cards.price(l.card, l.fin))}</div>` : ""}<div class="small bsay">${says(l)}</div></div>
      <div class="bctl"><div class="seg">${l.srcs.length ? b("mine", "Use mine", "Take a copy you already own", used) : ""}${l.card ? b("new", "Add new", "Add a new copy of this printing to your collection", fresh) : ""}${b("proxy", "Proxy", "A proxy is in the deck. It isn't added to your collection", p.proxy)}${b("none", "Don't have", "Leave it out of the deck box for now", p.none)}</div>
        ${l.srcs.length > 1 || l.short > 1 ? `<button class="btn text small" data-open="${l.c.id}" title="Pick exactly which copies to use">${open ? "Hide" : l.srcs.length ? "Pick copies" : "Split"} ${icon("caret", "s")}</button>` : ""}</div></div>
      ${open ? `<div class="bsrcs">${l.srcs.map(s => step(l, s.i.id, `${printOf(s.i)} · ${s.i.qty > 1 ? `${s.i.qty}, ` : ""}${where(s)}${s.exact ? ` · <span class="good">same printing</span>` : ""}`, p.use.get(s.i.id) || 0, Math.min(l.short, buildFree(lines, P, l, s)))).join("")}${l.short > 1 ? (l.card ? step(l, "new", "New copies", fresh, l.short) : "") + step(l, "proxy", "Proxies", p.proxy, l.short) + step(l, "none", "Don't have yet", p.none, l.short) : ""}</div>` : ""}</div>`; };
  const tog = (k, l) => `<div class="togrow" style="font-weight:500;margin:10px 0"><span>${l}</span><button class="cb ${st[k] ? "on" : ""}" data-tog="${k}" aria-pressed="${st[k]}" title="${l}"></button></div>`;
  const body = () => {
    const todo = lines.filter(l => l.short), done = lines.filter(l => l.mine), same = l => l.srcs.some(s => s.exact && !s.deck), stand = l => proxOf(l.c) >= l.short;
    const groups = [["You already own this printing", "Is the one in the deck a copy you already had, or a new one?", todo.filter(l => !stand(l) && same(l))], ["You own other copies", "In another printing or finish, or in another deck.", todo.filter(l => !stand(l) && !same(l) && l.srcs.length)], ["Not in your collection yet", "", todo.filter(l => !stand(l) && !l.srcs.length)],
      ["Proxies", "Got the real card? Say where it comes from.", todo.filter(stand)]];
    const fresh = total(l => buildNew(P, l)), used = total(l => buildUsed(P.get(l.c.id))), none = total(l => P.get(l.c.id).none), prox = total(l => P.get(l.c.id).proxy), same_ = lines.every(l => P.get(l.c.id).proxy === proxOf(l.c)), value = lines.reduce((t, l) => t + (Cards.price(l.card, l.fin) || 0) * buildNew(P, l), 0);
    return `<div class="shead" style="margin:-14px -18px 14px">${d.built ? "Update" : "Build"} ${esc(d.name)}</div>
    ${todo.length ? `<div class="chips">${BUILD_MODES.map(([k, l, t]) => `<button class="chip ${st.mode === k ? "on" : ""}" data-mode="${k}" title="${t}">${l}</button>`).join("")}</div>
    <p class="muted small" style="margin:8px 0 0">${st.mode ? BUILD_MODES.find(m => m[0] === st.mode)[2] : "Your own picks. Tap one of these to start over."}</p>` : `<p class="good">Every card is already in the deck box.</p>`}
    ${has.basics ? tog("basics", "Basic lands") : ""}${has.side ? tog("side", "Sideboard") : ""}
    ${groups.map(([h, sub, ls]) => ls.length ? `<div class="hd" style="margin-bottom:2px">${h} (${ls.reduce((t, l) => t + l.short, 0)})</div>${sub ? `<p class="muted small" style="margin:0 2px 4px">${sub}</p>` : ""}<div class="divs">${ls.map(row).join("")}</div>` : "").join("")}
    ${done.length ? `<details id="db_box" ${st.box ? "open" : ""} style="margin-top:12px"><summary class="muted">Already in the deck box (${total(l => l.mine)})</summary><div class="divs">${done.map(l => `<div class="small" style="padding:4px 0">${l.mine}× ${esc(l.c.name)}</div>`).join("")}</div></details>` : ""}
    ${none ? tog("wish", `Put the ${none} I don't have on my wishlist`) : ""}
    ${fresh ? `<details id="db_more" ${st.more ? "open" : ""} style="margin-top:12px"><summary class="muted">New cards: ${COND_SHORT[st.condition]}${st.got ? `, got ${dayText(st.got)}` : ""}</summary><div class="chips" style="margin-top:10px">${CONDITIONS.map(x => `<button class="chip ${st.condition === x ? "on" : ""}" data-cond="${x}">${COND_SHORT[x]}</button>`).join("")}</div><label class="f" style="margin-top:12px"><span>Date I got them (optional)</span><input id="db_got" type="date" style="color-scheme:dark" value="${esc(st.got)}"></label></details>` : ""}
    <div class="row bfoot"><div class="grow small"><b>${fresh}</b> new${value ? ` <span class="muted">(${moneyK(value)})</span>` : ""} · <b>${used}</b> of mine${prox ? ` · <b>${prox}</b> prox${prox === 1 ? "y" : "ies"}` : ""}${none ? ` · <b>${none}</b> missing` : ""}</div><button class="btn text" data-x="1">Cancel</button><button class="btn primary" data-go="1" ${d.built && !fresh && !used && same_ && !lines.some(l => l.c.standin && siBoxed(d, l.c) < P.get(l.c.id).none) ? "disabled" : ""}>${icon("check")} ${d.built ? "Update deck box" : "Mark as built"}</button></div>`; };
  const sh = sheet(body(), e => {
    const t = e.target.closest("button"); if (!t || t.disabled) return; const v = t.dataset, l = v.id && lines.find(x => x.c.id === v.id);
    st.more = !!$("#db_more")?.open; st.box = !!$("#db_box")?.open;
    if (v.x) return closeSheet();
    if (v.go) { closeSheet(); const r = buildRun(id, lines, P, { condition: st.condition, acquired_at: st.got || null, wish: st.wish }); snapValue(); redraw(); return buildDone(d, r); }
    if (v.mode) { st.mode = v.mode; reset(); }
    else if (v.tog) { st[v.tog] = !st[v.tog]; if (v.tog !== "wish") { const old = P; reset(); if (!st.mode) for (const x of lines) if (old.has(x.c.id)) P.set(x.c.id, old.get(x.c.id)); buildTrim(lines, P); } }
    else if (v.cond) st.condition = v.cond;
    else if (v.open) st.open.has(v.open) ? st.open.delete(v.open) : st.open.add(v.open);
    else if (v.set) { buildSet(lines, P, l, v.set); st.mode = null; }
    else if (v.pick) { const p = P.get(l.c.id), s = l.srcs.find(x => x.i.id === v.pick); if (buildFree(lines, P, l, s) < 1) return toast("Another line of this deck is already using that copy."); p.use.clear(); p.none = p.proxy = 0; p.use.set(v.pick, 1); st.mode = null; }
    else if (v.by) { buildStep(lines, P, l, v.key, +v.by); st.mode = null; }
    else return;
    show();
  });
  const box = sh.querySelector(".box"), show = () => { const y = box.scrollTop; box.innerHTML = body(); box.scrollTop = y; };
  sh.addEventListener("change", e => { if (e.target.id === "db_got") st.got = e.target.value; });
}
/** Picks kept while lines come and go (the basics and sideboard switches) can't use a copy twice. */
function buildTrim(lines, P) {
  for (const l of lines) for (const s of l.srcs) { const p = P.get(l.c.id), n = p.use.get(s.i.id) || 0, max = Math.max(0, buildFree(lines, P, l, s)); if (n > max) { max ? p.use.set(s.i.id, max) : p.use.delete(s.i.id); if (!l.card) p.none += n - max; } }
}
function buildDone(d, r) {
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  sheet(`<h2 style="margin-top:0">${esc(d.name)} is ${d.built ? "updated" : "built"}</h2><p class="muted">${[r.added ? `${n(r.added, "new card", "new cards")} added to your collection.` : "", r.pulled ? `${n(r.pulled, "card", "cards")} you already had moved into the deck box.` : "", r.proxy ? `${n(r.proxy, "card is a proxy", "cards are proxies")}, not added to your collection.` : "", r.none ? `${n(r.none, "card is", "cards are")} still missing. Use "Update the deck box" on the deck's Info tab when you get ${r.none === 1 ? "it" : "them"}.` : "", r.stand ? `${n(r.stand, "stand-in fills in", "stand-ins fill in")} for now.` : ""].filter(Boolean).join(" ") || "Nothing had to move."}</p>
    <div class="row" style="justify-content:flex-end"><button class="btn text" data-a="undo">Undo</button><button class="btn primary" data-a="ok">Done</button></div>`, e => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return; closeSheet();
    if (a === "undo") { buildUndo(r.undo); snapValue(); toast("Undone: your collection and the deck are back how they were."); redraw(); }
  });
}

/* Scan → Deck: check the scans, then one tap adds them to a deck you have or a new one (format guessed from the cards, and
   you pick the commander). Cards the camera wasn't sure of have to be fixed or OK'd first. With "Also add to my collection"
   on, the scanned cards are really in the deck: they go on the deck list, into the collection and into the deck's box. A scan fills an open spot on the list before it becomes another
   card there, a loose copy you already own of the same printing is moved instead of added again, and a card that's already
   in the deck box is skipped. All of it can be undone. */
"use strict";

/** The deck picked on the scan page; null until one is, or when it's a new one. */
const scanDeck = () => Store.get("decks", SC.deck) || null;
const scanNew = () => SC.deck === "new" || !Store.rows("decks").length;
/** The switch, on by default for a built or new deck. A tap counts for that deck until the app is closed. */
const scanOwn = () => { const d = scanDeck(); return (SC.own || {})[d?.id || "new"] ?? (!d || !!d.built); };

// ---- format and commander
/** 60 cards: Standard. 100, or about that: Commander. In between: Commander when every card but the basics is there once. */
function scanGuess(list) {
  const n = list.reduce((t, x) => t + x.qty, 0), by = new Map(); if (n === 60) return "standard"; if (n > 80) return "commander";
  for (const x of list) if (!isBasic({ name: x.c.name, type_line: x.c.typeLine })) by.set(x.c.name, (by.get(x.c.name) || 0) + x.qty);
  return [...by.values()].some(k => k > 1) ? "standard" : "commander";
}
const scanEmpty = () => { const d = scanDeck(); return !d || !deckCards(d.id).some(c => c.board !== "maybe"); };
const scanFormat = st => st.fmt || (scanEmpty() ? scanGuess(SC.list) : scanDeck().format);
/** Every card in the deck once these are in, for picking the commander. */
function scanAll(cards) {
  const m = new Map(SC.list.map(x => [x.c.name, x.c])), d = scanDeck();
  if (d) for (const c of deckCards(d.id)) { const cd = cards?.get(c.card_id); if (cd && c.board !== "maybe" && !m.has(c.name)) m.set(c.name, cd); }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}
const scanHasCmd = () => { const d = scanDeck(); return d ? deckCards(d.id).filter(c => c.board === "commander").map(c => c.name) : []; };
/** The commanders to set: [name] or [name, partner]. Until you pick, it's the one card that can lead and has all the deck's colors. */
function scanCmd(cards, st) {
  const fmt = scanFormat(st); if (!CMD_FMTS.includes(fmt) || scanHasCmd().length) return [];
  const all = scanAll(cards), one = n => all.find(c => c.name === n); let a = st.cmd;
  if (a == null) { const ci = new Set(all.flatMap(c => [...(c.colorIdentity || "")])), fit = all.filter(c => canLead(c, fmt) && !/Background/.test(frontType(c)) && [...ci].every(k => (c.colorIdentity || "").includes(k))); a = fit.length === 1 ? fit[0].name : ""; }
  if (!a || !one(a)) return [];
  return st.cmd2 && st.cmd2 !== a && one(st.cmd2) && pairs(one(a), one(st.cmd2)) ? [a, st.cmd2] : [a];
}
const scanName = (cards, st) => (st.name || "").trim() || scanCmd(cards, st).map(n => n.split(" // ")[0].split(",")[0]).join(" & ") || "Scanned deck";

/** What the scans would do, in steps of copies that share one fate: { x (the scan), n, how, fin, row, use }.
    how: "fill" an open spot, "switch" an open spot to the scanned printing, "list" = one more on the list, "relist" = in the
    box but no longer on the list, "dup" = already in the deck box, nothing to do.
    use: your own loose copies that move into the box (item id -> copies); the rest of n is new.
    fresh: scans to add as new even if you own that printing; again: cards already in the box are more copies, not the same ones. */
function scanPlan(id, list0, cards, { fresh = new Set(), again = false } = {}) {
  const list = list0.filter(x => !x.proxy);
  const d = Store.get("decks", id) || { box_id: null }, lines = d.id ? buildLines(id, cards) : [], open = new Map(lines.map(l => [l, l.short])), out = [];
  const same = (a, c) => a.card_id === c.id || !!(a.set_code && a.number && c.number) && printKey(a.set_code, a.number) === printKey(c.setCode, c.number);
  const onLine = (l, c) => same({ card_id: l.c.card_id, set_code: l.card?.setCode, number: l.card?.number }, c);
  const jobs = list.map(x => ({ x, left: x.qty, fin: x.finish || "nonfoil" }));
  const step = (j, n, how, more = {}) => { j.left -= n; out.push({ x: j.x, n, how, fin: j.fin, use: new Map(), ...more }); };
  const fill = (j, ok, how) => { for (const l of lines) { const n = Math.min(j.left, open.get(l)); if (n > 0 && l.c.name === j.x.c.name && ok(l)) { open.set(l, open.get(l) - n); step(j, n, how, { row: l.c.id, ...(how === "fill" ? { fin: l.fin } : {}) }); } } };
  for (const j of jobs) fill(j, l => onLine(l, j.x.c) && l.fin === j.fin, "fill");
  for (const j of jobs) if (!j.x.finSure) fill(j, l => onLine(l, j.x.c) && !!l.c.finish, "fill");       // the camera can't see foil: the list knows better
  for (const j of jobs) fill(j, () => true, "switch");
  const boxed = new Map(), spare = new Map();                                                         // by name: copies on the list that are in the box, and copies in the box that aren't on the list
  for (const n of new Set(list.map(x => x.c.name))) { const mine = lines.reduce((t, l) => t + (l.c.name === n ? l.mine : 0), 0);
    boxed.set(n, mine); spare.set(n, Store.byName(n).reduce((t, i) => t + (d.box_id && i.folder_id === d.box_id ? i.qty : 0), 0) - mine); }
  for (const j of jobs) {
    const nm = j.x.c.name, take = (m, how) => { const n = Math.min(j.left, m.get(nm)); if (n > 0) { m.set(nm, m.get(nm) - n); step(j, n, how); } };
    if (d.box_id && Store.byName(nm).some(i => i.folder_id === d.box_id && same(i, j.x.c) && (i.finish || "nonfoil") === j.fin)) take(spare, "relist");
    if (!again) take(boxed, "dup");
    if (j.left > 0) step(j, j.left, "list");
  }
  const left = new Map();
  for (const s of out) if (scanMoves(s)) {
    s.srcs = Store.byName(s.x.c.name).filter(i => !isWant(i) && i.qty > 0 && !(d.box_id && i.folder_id === d.box_id) && !boxDeck(i.folder_id) && same(i, s.x.c) && (i.finish || "nonfoil") === s.fin
      && (i.lang || "en") === (s.x.lang || "en") && (!isSpecial(s.x) || sameMarks(i, s.x))).sort((a, b) => isSpecial(a) - isSpecial(b));
    s.could = 0;
    for (const i of s.srcs) { const has = left.get(i.id) ?? i.qty, n = Math.min(s.n - s.could, has); if (n <= 0) continue; s.could += n; left.set(i.id, has - n); if (!fresh.has(s.x)) s.use.set(i.id, n); }
  }
  return [...out, ...scanProxPlan(d.id, list0, cards, out)];
}
const scanMoves = s => !["dup", "relist", "prox", "pnew", "pdup"].includes(s.how);
/** Scans marked as proxies: "prox" takes an open spot on the list (any printing will do), "pdup" = that spot is already marked as one, "pnew" = one more on
    the list. Your own copies, and the real cards in this scan (P), have their spots already. They never go into the collection. */
function scanProxPlan(id, list, cards, P = []) {
  const px = list.filter(x => x.proxy); if (!px.length) return [];
  const lines = id ? buildLines(id, cards || new Map()) : [], out = [], left = new Map();
  for (const l of lines) { const real = P.reduce((t, s) => t + (["fill", "switch"].includes(s.how) && s.row === l.c.id ? s.n : 0), 0), spots = Math.max(0, l.short - real), had = Math.min(spots, proxOf(l.c)); left.set(l, { open: spots - had, had }); }
  for (const x of px) { let n = x.qty; const put = (how, k, row) => { if (k > 0) { out.push({ x, n: k, how, fin: x.finish || "nonfoil", row, use: new Map() }); n -= k; } };
    const mine = lines.filter(l => l.c.name === x.c.name).sort((a, b) => (b.c.card_id === x.c.id) - (a.c.card_id === x.c.id));
    for (const [k, how] of [["open", "prox"], ["had", "pdup"]]) for (const l of mine) { const s = left.get(l), m = Math.min(n, s[k]); s[k] -= m; put(how, m, l.c.id); }
    put("pnew", n); }
  return out;
}
const scanSum = (P, f) => P.reduce((t, s) => t + (f(s) || 0), 0);
const scanUsed = s => [...s.use.values()].reduce((t, n) => t + n, 0);

/** Do it. Returns what happened, with what buildUndo needs to take it back. */
function scanRun(id, P, { own = true, fmt = null, cmd = [], cards = new Map() } = {}) {
  const d = Store.get("decks", id), names = new Set(P.map(s => s.x.c.name)), had = d.box_id && Store.get("folders", d.box_id);
  const undo = { deck: d, names, rows: { items: new Map(), deck_cards: new Map(deckCards(id).map(c => [c.id, c])) } };
  for (const n of names) for (const i of Store.byName(n)) undo.rows.items.set(i.id, i);
  if (fmt && fmt !== d.format) Store.save("decks", { ...d, format: fmt });
  const box = own ? deckBox(Store.get("decks", id)) : null; if (own && !had) undo.newBox = box.id;
  const out = { added: 0, pulled: 0, listed: scanSum(P, s => ["list", "relist"].includes(s.how) && s.n), dup: scanSum(P, s => ["dup", "pdup"].includes(s.how) && s.n), prox: scanSum(P, s => ["prox", "pnew"].includes(s.how) && s.n), undo };
  DV.cards = DV.cards || new Map(); for (const [k, c] of cards) DV.cards.set(k, c);
  for (const s of P) {
    const c = s.x.c; DV.cards.set(c.id, c);
    if (s.how === "switch") { const row = Store.get("deck_cards", s.row); if (row) deckSet(row, { card_id: c.id, finish: s.fin }, Math.min(s.n, row.qty)); }
    if (s.how === "list" || s.how === "relist") deckAdd(id, c, s.n, "main", s.fin);
    const spot = s.how === "prox" ? Store.get("deck_cards", s.row) : s.how === "pnew" ? deckAdd(id, c, s.n, "main", s.fin) : null; if (spot) Store.save("deck_cards", { ...spot, proxies: proxOf(spot) + s.n });
    if (!own || !scanMoves(s)) continue;
    for (const [iid, n] of s.use) { const i = Store.get("items", iid); if (i) { moveQty(i, n, box.id); out.pulled += n; } }
    const fresh = s.n - scanUsed(s);
    if (fresh > 0) { addCopies(c, { qty: fresh, finish: s.fin, condition: s.x.condition || SC.condition, folder_id: box.id, marks: s.x, lang: s.x.lang && s.x.lang !== "en" ? s.x.lang : c.lang || "en" }); out.added += fresh; }
  }
  if (own) proxFit(id, names);
  for (const n of cmd) { const row = deckCards(id).find(c => c.name === n && c.board === "main"); if (row) deckSet(row, { board: "commander" }, 1); }
  return out;
}
/** Only the list: every scan is one more on it. Proxies take the open spots first. */
const scanListPlan = (list, id = null, cards = null) => [...list.filter(x => !x.proxy).map(x => ({ x, n: x.qty, how: "list", fin: x.finish || "nonfoil", use: new Map() })), ...scanProxPlan(id, list, cards)];
function scanUndo(u, isNew) {
  buildUndo(u); const d = Store.get("decks", u.deck.id); if (d.format !== u.deck.format) Store.save("decks", { ...d, format: u.deck.format });
  if (isNew) { for (const c of deckCards(u.deck.id)) Store.remove("deck_cards", c.id); Store.remove("decks", u.deck.id); }
}

// ---- a scan session from the Windows app (the phone as its camera, or the sorter): "Put in a deck" there opens #fromscan/<cards>
/** { s: the session there, c: [[printing, copies, finish, condition, sure, marks?]] } (IdentifyViewModel.Deck.cs) */
async function scanFrom(arg) {
  let o; try { o = JSON.parse(arg); } catch { o = null; }
  const rows = (Array.isArray(o?.c) ? o.c : []).filter(r => Array.isArray(r) && r[0]), m = rows.length ? await Cards.getMany(rows.map(r => r[0])).catch(() => new Map()) : new Map();
  if (route.v !== "fromscan" || route.arg !== arg) return;                                             // you went somewhere else meanwhile
  const got = rows.filter(r => m.has(r[0])), lost = scanSum(rows, r => m.has(r[0]) ? 0 : +r[1] || 1);
  if (!got.length) { go("decks", null, false); return toast(rows.length ? "Those cards couldn't be looked up. Check the connection and try again." : "No cards came over.", 5000); }
  SC.list = got.map(([id, qty, finish, condition, sure, marks]) => ({ c: m.get(id), qty: Math.max(1, +qty || 1), finish: finish || "nonfoil", condition: COND_SHORT[condition] ? condition : "Near Mint", lang: "en", sure: !!sure, finSure: true, ...(marks ? { ...marksOf(marks), ...(marks.proxy ? { proxy: true } : {}) } : {}) }));
  Object.assign(SC, { from: String(o.s || ""), dest: "deck", deck: "new" });
  go("scan", null, false); scanCommitSheet();
  if (lost) toast(`${lost} card${lost === 1 ? "" : "s"} couldn't be looked up and ${lost === 1 ? "isn't" : "aren't"} on this list.`, 6000);
}
V.fromscan = () => `<p class="muted" style="text-align:center;padding:60px 20px"><span class="spinner"></span><br><br>Getting your scanned cards…</p>`;
V.fromscan.after = scanFrom;

/** Scans the camera wasn't sure of: each has to be fixed or OK'd before anything is added. */
const scanUnsure = () => SC.list.filter(x => !x.sure);
function scanUnsureHtml() {
  const xs = scanUnsure(); if (!xs.length) return "";
  return `<div class="panel" style="border-color:var(--gold);margin:14px 0"><div class="row"><b class="grow">Check ${xs.length === 1 ? "this card" : `these ${xs.length} cards`} first</b>${xs.length > 1 ? `<button class="btn text small" data-okall="1">All look right</button>` : ""}</div>
    <p class="muted small" style="margin:2px 0 0">The scanner wasn't sure of the printing.</p><div class="divs">${xs.map(x => { const k = SC.list.indexOf(x); return `<div class="row" style="padding:8px 0;gap:10px"><div class="thumb" style="width:52px;background-image:url('${esc(x.c.image || cardImg(x.c.id))}')"></div>
      <div class="grow small" style="min-width:0"><b>${esc(x.c.name)}</b><br><span class="muted">${esc(x.c.setName || "")} ${esc((x.c.setCode || "").toUpperCase())} #${esc(x.c.number || "")}</span><div class="row wrap" style="gap:8px;margin-top:6px"><button class="btn small" data-fix="${k}">${icon("edit", "s")} Fix</button><button class="btn small" data-swap="${k}" title="Search for the card it really is">${icon("search", "s")} Wrong card</button><button class="btn tonal small" data-ok="${k}">${icon("check", "s")} Looks right</button></div></div></div>`; }).join("")}</div></div>`;
}
/** Format, and the commander when the format has one. */
function scanFormatHtml(cards, st) {
  const fmt = scanFormat(st), n = SC.list.reduce((t, x) => t + x.qty, 0), has = scanHasCmd(), opt = (v, l, on) => `<option value="${esc(v)}" ${on ? "selected" : ""}>${esc(l)}</option>`;
  let h = `<label class="f"><span>Format${!st.fmt && scanEmpty() ? ` (guessed from the ${n} card${n === 1 ? "" : "s"} you scanned)` : ""}</span><select id="scfmt">${FORMATS.map(f => opt(f, fmtLabel(f), f === fmt)).join("")}</select></label>`;
  if (!CMD_FMTS.includes(fmt)) return h;
  if (has.length) return h + `<p class="muted small" style="margin:-4px 0 12px">Commander: ${has.map(esc).join(" & ")}</p>`;
  const all = scanAll(cards), can = all.filter(c => canLead(c, fmt)), rest = all.filter(c => !can.includes(c)), [a, b] = scanCmd(cards, st), first = a && all.find(c => c.name === a), mates = first ? can.filter(c => c !== first && pairs(first, c)) : [];
  h += `<label class="f"><span>${fmt === "oathbreaker" ? "Which card is your oathbreaker?" : "Which card is your commander?"}</span><select id="sccmd">${opt("", "Choose…", !a)}${can.length ? `<optgroup label="Can lead a deck">${can.map(c => opt(c.name, c.name, c.name === a)).join("")}</optgroup>` : ""}${rest.length ? `<optgroup label="Everything else">${rest.map(c => opt(c.name, c.name, c.name === a)).join("")}</optgroup>` : ""}</select></label>`;
  return h + (mates.length ? `<label class="f"><span>Second commander (partner or Background)</span><select id="sccmd2">${opt("", "None", !b)}${mates.map(c => opt(c.name, c.name, c.name === b)).join("")}</select></label>` : "");
}
/** Keep what's typed and picked before the sheet is drawn again. */
function scanDeckRead(st) { const e = $("#scname"); if (e) st.name = e.value; }
/** Why Add can't be tapped yet, or "". */
function scanDeckWait(cards) {
  if (!scanDeck() && !scanNew()) return "Choose a deck";
  if (scanUnsure().length) return "Check the cards above";
  return scanDeck() && !cards ? "Checking the deck" : scanOwn() && Sync.partial() ? "Library loading" : "";
}
/** The deck part of the "Add to" sheet. cards: the deck's looked-up cards, null while they load. */
function scanDeckHtml(cards, st) {
  const d = scanDeck(), isNew = scanNew(), ds = Store.rows("decks").sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
  const pickD = `${scanUnsureHtml()}<label class="f"><span>Deck</span><select id="scd">${d || isNew ? "" : `<option value="" selected>Choose a deck…</option>`}<option value="new" ${isNew ? "selected" : ""}>＋ New deck from these cards</option>${ds.map(x => `<option value="${x.id}" ${d?.id === x.id ? "selected" : ""}>${esc(x.name)}${x.built ? " (built)" : ""}</option>`).join("")}</select></label>`;
  if (!d && !isNew) return pickD;
  const nm = d ? d.name : scanName(cards, st), on = scanOwn();
  const sw = `${pickD}${isNew ? `<label class="f"><span>Name</span><input id="scname" value="${esc(st.name || "")}" placeholder="${esc(scanName(cards, { ...st, name: "" }))}"></label>` : ""}${scanFormatHtml(cards, st)}
    <div class="togrow" style="font-weight:500;margin:14px 0 6px"><span>Also add to my collection<br><small>${on ? `They go on the deck list, into your collection and into the ${isNew ? "new deck's" : esc(nm)} ${isNew ? "" : "deck "}box.` : "Off: they only go on the deck list."}</small></span><button class="cb ${on ? "on" : ""}" data-own="1" aria-pressed="${on}" title="Also add to my collection"></button></div>`;
  if (on && Sync.partial()) return sw + `<p class="warn small">Your library is still loading, so what you own isn't known yet. Try again in a moment.</p>`;
  if (d && !cards) return sw + `<p class="muted small"><span class="spinner" style="width:14px;height:14px;border-width:2px"></span> Checking the deck…</p>`;
  const fmt = scanFormat(st), goal = deckTarget({ format: fmt }), size = k => { const n = (d ? deckInfo(d).n : 0) + k; return ["casual", "cube"].includes(fmt) ? "" : `<div class="small muted">The deck will have ${n}${CMD_FMTS.includes(fmt) ? ` of ${goal}` : ""} cards${!CMD_FMTS.includes(fmt) && n < goal ? ` (${fmtLabel(fmt)} needs at least ${goal})` : ""}.</div>`; };
  const pxSay = P => { const k = (...h) => scanSum(P, s => h.includes(s.how) && s.n), a = k("prox", "pnew"), b = k("pdup"); return a + b ? `<div class="small" id="scprox" style="padding:2px 0">${[a && `<b>${proxN(a)}</b> ${a === 1 ? "goes" : "go"} in the deck${k("prox") ? ` (${k("prox")} on spots already on the list)` : ""}, not in your collection`, b && `<b>${proxN(b)}</b> ${b === 1 ? "was" : "were"} already marked in the deck`].filter(Boolean).join(" · ")}</div>` : ""; };
  if (!on) { const P = scanListPlan(SC.list, d?.id, cards); return sw + size(scanSum(P, s => ["list", "pnew"].includes(s.how) && s.n)) + pxSay(P); }
  const P = scanPlan(d?.id, SC.list, cards, st), num = (n, one, many) => `<b>${n}</b> ${n === 1 ? one : many}`, of = (...h) => scanSum(P, s => h.includes(s.how) && s.n);
  const say = s => `${s.n > 1 ? `${s.n}× ` : ""}${esc(s.x.c.name)} <span class="muted">${esc((s.x.c.setCode || "").toUpperCase())} #${esc(s.x.c.number || "")}${s.fin === "nonfoil" ? "" : " foil"}</span>`;
  const own = P.filter(s => s.could), dups = scanSum(scanPlan(d?.id, SC.list, cards, { fresh: st.fresh }), s => s.how === "dup" && s.n);
  const bits = [of("fill", "switch") && num(of("fill", "switch"), "fills a spot already on the list", "fill spots already on the list"), of("switch") && num(of("switch"), "of those switches the list to the printing you scanned", "of those switch the list to the printing you scanned"),
    of("list", "relist") && num(of("list", "relist"), "is new on the list", "are new on the list"), of("dup") && num(of("dup"), "is already in the deck box, so it's skipped", "are already in the deck box, so they're skipped")].filter(Boolean);
  const names = (h, title) => { const xs = P.filter(s => h.includes(s.how)); return xs.length ? `<div class="hd" style="margin:10px 0 2px;font-size:16px">${title}</div><div class="small">${xs.map(s => `<div style="padding:3px 0">${say(s)}</div>`).join("")}</div>` : ""; };
  return `${sw}${size(of("list", "relist", "pnew"))}${pxSay(P)}<div class="small" id="scplan">${bits.map(b => `<div style="padding:2px 0">${b}</div>`).join("")}</div>
    ${dups ? `<div class="togrow" style="font-weight:500;margin:12px 0 0;font-size:16px"><span>Those are extra copies<br><small>On: add the ${dups} already in the deck box again</small></span><button class="cb ${st.again ? "on" : ""}" data-again="1" aria-pressed="${st.again}" title="Add them as extra copies"></button></div>` : ""}
    ${own.length ? `<div class="hd" style="margin:14px 0 2px;font-size:16px">You already own this printing (${scanSum(own, s => s.could)})</div><p class="muted small" style="margin:0">Is the scanned card the copy you already had, or a new one?</p>
      ${own.length > 1 ? `<div class="row wrap" style="padding:10px 0 4px;gap:8px"><b class="grow small" style="min-width:80px">All of them</b><div class="bctl" style="flex-basis:auto"><div class="seg" id="scall"><button class="${own.some(s => st.fresh.has(s.x)) ? "" : "on"}" data-all="mine" title="Use the copies you already own for every card here">Use all mine</button><button class="${own.every(s => st.fresh.has(s.x)) ? "on" : ""}" data-all="new" title="Add another copy of every card here to your collection">Add all new</button></div></div></div>` : ""}
      <div class="divs">${own.map(s => { const f = st.fresh.has(s.x), k = SC.list.indexOf(s.x), i = s.srcs[0]; return `<div class="row wrap" style="padding:8px 0;gap:8px"><div class="grow small" style="min-width:150px">${say({ ...s, n: s.could })}<br><span class="muted">${i.folder_id && Store.get("folders", i.folder_id) ? `in ${esc(folderName(i.folder_id))}` : "not in a binder"}</span></div>
        <div class="bctl" style="flex-basis:auto"><div class="seg"><button class="${f ? "" : "on"}" data-mine="${k}" title="Move the copy you already own into the deck box">Use mine</button><button class="${f ? "on" : ""}" data-fresh="${k}" title="Add another copy to your collection">Add new</button></div></div></div>`; }).join("")}</div>` : ""}
    <details id="scmore" ${st.more ? "open" : ""} style="margin-top:12px"><summary class="muted">See every card</summary>${names(["fill"], "Already on the list")}${names(["switch"], "Switches the list to this printing")}${names(["list", "relist"], "New on the list")}${names(["dup"], "Already in the deck box")}${names(["prox", "pnew"], "Proxies")}${names(["pdup"], "Proxies already in the deck")}</details>`;
}

/** "Add all new" / "Use all mine": one answer for every scanned card you already own in that printing. */
function scanAllOwn(cards, st, fresh) { st.fresh.clear(); if (fresh) for (const s of scanPlan(scanDeck()?.id, SC.list, cards, st)) if (s.could) st.fresh.add(s.x); }

/** Add the scans to the deck (and its box and the collection), then say what happened. */
function scanDeckGo(cards, st) {
  const isNew = scanNew(), own = scanOwn(), was = SC.list, from = SC.from, fmt = scanFormat(st), cmd = scanCmd(cards, st), n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  const P = own ? scanPlan(scanDeck()?.id, was, cards, st) : scanListPlan(was, scanDeck()?.id, cards);
  const d = isNew ? Store.save("decks", { name: scanName(cards, st), format: fmt, built: own }) : scanDeck();
  const r = scanRun(d.id, P, { own, fmt, cmd, cards: cards || new Map() }), lead = CMD_FMTS.includes(fmt) && !deckCards(d.id).some(c => c.board === "commander");
  ScanLog.close(was); SC.list = []; SC.from = ""; if (own) scanTell(from, true); SC.deck = d.id; if (isNew) SC.own = { ...SC.own, new: undefined, [d.id]: own }; snapValue();
  const left = scanLeave(from, "deck", d.id, "decks");
  const need = own && !isNew ? buildLines(d.id, cards).reduce((t, l) => t + Math.max(0, l.short - proxOf(l.c)), 0) : 0, nothing = !r.added && !r.pulled && !r.listed && !r.prox;
  sheet(`<h2 style="margin-top:0">${nothing ? "Nothing new to add" : isNew ? `${esc(d.name)} is ready` : `Added to ${esc(d.name)}`}</h2><p class="muted">${[!own && r.listed ? `${n(r.listed, "card", "cards")} added to the deck list.` : "", r.added ? `${n(r.added, "new card", "new cards")} added to your collection, in the deck box.` : "", r.pulled ? `${n(r.pulled, "card", "cards")} you already had moved into the deck box.` : "", r.dup ? `${n(r.dup, "card was", "cards were")} already in the deck box.` : "",
      r.prox ? `${proxN(r.prox)} put in the deck, not in your collection.` : "", cmd.length ? `Commander: ${cmd.map(esc).join(" & ")}.` : lead ? "No commander picked yet: open the deck, tap the card and move it to Commander." : "", need ? `${n(need, "card", "cards")} on the list ${need === 1 ? "isn't" : "aren't"} in the deck box yet.` : own && !isNew ? "Every card on the list is in the deck box." : ""].filter(Boolean).join(" ")}</p>
    <div class="row wrap" style="justify-content:flex-end"><button class="btn text" data-a="undo">Undo</button>${own && !d.built ? `<button class="btn text" data-a="build">Mark as built</button>` : ""}${left ? "" : `<button class="btn text" data-a="deck">Open the deck</button>`}<button class="btn primary" data-a="ok">${left ? "Done" : "Keep scanning"}</button></div>`, e => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return; closeSheet();
    if (a === "undo") { scanUndo(r.undo, isNew); if (isNew) { SC.deck = "new"; SC.own = { ...SC.own, new: own }; } SC.list = [...was, ...SC.list]; SC.from = from; if (own) scanTell(from, false); snapValue(); if (left) go("scan", null, false); else redraw(); toast("Undone: the cards are back on the scan list."); }
    else if (a === "deck") go("deck", d.id);
    else if (a === "build") deckBuild(d.id);
  });
}

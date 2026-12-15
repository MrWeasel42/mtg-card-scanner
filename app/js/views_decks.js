/* Decks: lists, building, stats (curve, types, colors, price, Game Changers), tokens needed, owned vs missing,
   paste-in and export (Moxfield / ManaBox / Arena text). No simulator, no suggestions: tracking and building. */
"use strict";

const FORMATS = ["commander", "standard", "pioneer", "modern", "legacy", "vintage", "pauper", "brawl", "oathbreaker", "cube", "casual"];
const BOARDS = [["commander", "Commander"], ["main", "Main"], ["side", "Sideboard"], ["maybe", "Maybe"]];
const TYPE_ORDER = ["Creature", "Planeswalker", "Battle", "Instant", "Sorcery", "Artifact", "Enchantment", "Land"];
const typeOf = tl => { const front = (tl || "").split(" // ")[0]; return TYPE_ORDER.find(t => front.includes(t)) || "Other"; };
const deckCards = id => Store.rows("deck_cards").filter(c => c.deck_id === id);
function ownedCount(name) { return Store.rows("items").filter(i => i.name === name && Store.get("folders", i.folder_id)?.kind !== "wishlist").reduce((t, i) => t + i.qty, 0); }

function deckAdd(deckId, c, qty = 1, board = "main") {
  const same = deckCards(deckId).find(x => x.name === c.name && x.board === board);
  if (same) return Store.save("deck_cards", { ...same, qty: same.qty + qty });
  return Store.save("deck_cards", { deck_id: deckId, card_id: c.id, name: c.name, qty, board, mana_value: c.manaValue ?? null, type_line: c.typeLine || "", colors: c.colors || "" });
}

// ------------------------------------------------------------------------------------------------ deck list
V.decks = () => {
  const ds = Store.rows("decks").sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
  const dfs = folders("deckfolder");
  const row = d => { const cs = deckCards(d.id), n = cs.filter(c => c.board === "main" || c.board === "commander").reduce((t, c) => t + c.qty, 0);
    const cmd = cs.find(c => c.board === "commander");
    return `<div class="li" onclick="go('deck','${d.id}')"><div class="thumb" data-cardimg="${esc(d.cover_card_id || cmd?.card_id || cs[0]?.card_id || "")}"></div>
      <div class="grow"><b>${esc(d.name)}</b><div class="muted small">${esc(d.format)} · ${n} cards${cmd ? " · " + esc(cmd.name) : ""}</div></div></div>`; };
  return `<div class="row wrap" style="margin-bottom:10px"><button class="btn primary" onclick="newDeck()">＋ New deck</button><button class="btn" onclick="newFolder('deckfolder')">＋ Folder</button></div>
    ${dfs.map(f => { const in_ = ds.filter(d => d.folder_id === f.id); return `<h3>${esc(f.name)}</h3><div class="panel list" style="padding:4px 10px">${in_.map(row).join("") || `<div class="muted small" style="padding:8px">Empty</div>`}</div>`; }).join("")}
    ${dfs.length ? "<h3>Other decks</h3>" : ""}<div class="panel list" style="padding:4px 10px">${ds.filter(d => !d.folder_id || !Store.get("folders", d.folder_id)).map(row).join("") || `<div class="empty">No decks yet. Make one, or paste a list from Moxfield or ManaBox.</div>`}</div>`;
};
V.decks.after = () => fillCardImgs();
async function fillCardImgs() {
  const els = $$("[data-cardimg]"), ids = els.map(e => e.dataset.cardimg).filter(Boolean);
  if (!ids.length) return;
  const m = await Cards.getMany(ids);
  els.forEach(e => { const c = m.get(e.dataset.cardimg); if (c) e.style.backgroundImage = `url('${c.image}')`; });
}
async function newDeck() {
  const d = sheet(`<h2 style="margin-top:0">New deck</h2><label class="f"><span>Name</span><input id="nd_n" placeholder="e.g. Eluge, the Shoreless Sea"></label>
    <label class="f"><span>Format</span><select id="nd_f">${FORMATS.map(f => `<option>${f}</option>`).join("")}</select></label>
    <label class="f"><span>Folder</span><select id="nd_fo"><option value="">None</option>${folders("deckfolder").map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join("")}</select></label>
    <label class="f"><span>Paste a list (optional): Moxfield, ManaBox, Arena, "4 Card Name"</span><textarea id="nd_l" rows="8" placeholder="1 Eluge, the Shoreless Sea *CMDR*&#10;1 Sol Ring (CMM) 400&#10;30 Island"></textarea></label>
    <div class="row"><button class="btn grow" data-a="x">Cancel</button><button class="btn primary grow" data-a="ok">Create</button></div>`, async e => {
    const b = e.target.closest("[data-a]"); if (!b) return;
    if (b.dataset.a === "x") return closeSheet();
    const name = $("#nd_n").value.trim() || "New deck", format = $("#nd_f").value, folder_id = $("#nd_fo").value || null, list = $("#nd_l").value;
    closeSheet();
    const deck = Store.save("decks", { name, format, folder_id });
    if (list.trim()) await importDeckList(deck.id, list);
    go("deck", deck.id);
  });
  setTimeout(() => $("#nd_n")?.focus(), 50);
}
/** Paste-in: "4 Lightning Bolt (M11) 146 *F*", section headers (Commander, Sideboard, Maybeboard), SB: lines, *CMDR*. */
async function importDeckList(deckId, text) {
  let board = "main"; const lines = [];
  for (let raw of text.split(/\r?\n/)) {
    let s = raw.trim(); if (!s || s.startsWith("//") || s.startsWith("#")) { const h = s.replace(/^\/\/\s*/, "").toLowerCase(); if (h.startsWith("commander")) board = "commander"; else if (h.startsWith("side")) board = "side"; else if (h.startsWith("maybe")) board = "maybe"; continue; }
    const head = s.replace(/[:()]/g, "").trim().toLowerCase();
    if (["commander", "commanders"].includes(head)) { board = "commander"; continue; }
    if (["deck", "main", "mainboard", "main deck", "companion"].includes(head)) { board = "main"; continue; }
    if (["sideboard", "side"].includes(head)) { board = "side"; continue; }
    if (["maybeboard", "maybe", "considering"].includes(head)) { board = "maybe"; continue; }
    if (/^tokens?$/.test(head)) { board = "tokens"; continue; }
    let b = board; if (/^SB:\s*/i.test(s)) { b = "side"; s = s.replace(/^SB:\s*/i, ""); }
    if (/\*CMDR\*/i.test(s)) { b = "commander"; s = s.replace(/\*CMDR\*/i, ""); }
    s = s.replace(/\*[A-Z]+\*/g, "").replace(/#\S+/g, "").trim();
    const m = s.match(/^(\d+)x?\s+(.+?)(?:\s+\(([A-Za-z0-9]{2,6})\)\s*([\w★\-]+)?)?\s*$/) || ["", "1", s];
    lines.push({ qty: +m[1] || 1, name: m[2].trim(), set: m[3], num: m[4], board: b });
  }
  if (lines.some(l => l.board === "tokens")) for (const l of lines) if (l.board === "tokens") l.board = "maybe";
  let missed = [];
  for (const l of lines) {
    let c = l.set && l.num ? await Cards.printingAt(l.set, l.num).catch(() => null) : null;
    if (!c) c = await Cards.named(l.name).catch(() => null);
    if (!c) { missed.push(l.name); continue; }
    deckAdd(deckId, c, l.qty, l.board);
  }
  if (missed.length) toast(`Couldn't find: ${missed.slice(0, 5).join(", ")}${missed.length > 5 ? "…" : ""}`, 6000);
}

// ------------------------------------------------------------------------------------------------ deck page
let DV = { id: null, tab: "list", board: "main", cards: null };
V.deck = id => {
  const d = Store.get("decks", id); if (!d) return `<div class="empty">Deck deleted.</div>`;
  if (DV.id !== id) { DV = { id, tab: "list", board: "main", cards: null }; }
  const cs = deckCards(id);
  const ids = cs.map(c => c.card_id);
  if (!DV.cards || ids.some(x => !DV.cards.has(x))) { DV.cards = DV.cards || new Map(); Cards.getMany(ids).then(m => { for (const [k, v] of m) DV.cards.set(k, v); if (route.v === "deck") redraw(); }); }
  const main = cs.filter(c => c.board === "main" || c.board === "commander");
  const total = main.reduce((t, c) => t + c.qty, 0), target = d.format === "commander" || d.format === "oathbreaker" ? 100 : d.format === "brawl" ? 60 : 60;
  const price = cs.filter(c => c.board !== "maybe").reduce((t, c) => t + (Cards.price(DV.cards.get(c.card_id)) || 0) * c.qty, 0);
  const tabs = [["list", "Cards"], ["stats", "Stats"], ["tokens", "Tokens"], ["owned", "Owned / missing"]];
  return `<div class="row"><div class="grow"><h1 style="margin:0">${esc(d.name)}</h1><div class="muted small">${esc(d.format)} · <b class="${total === target ? "good" : "warn"}">${total}/${target}</b> cards · ${money(price)}</div></div>
      <button class="btn small" onclick="deckMenu('${id}')">⋯</button></div>
    <div class="seg" style="margin:10px 0">${tabs.map(([k, l]) => `<button class="${DV.tab === k ? "on" : ""}" onclick="DV.tab='${k}';redraw()">${l}</button>`).join("")}</div>
    ${DV.tab === "list" ? deckListTab(d, cs) : DV.tab === "stats" ? deckStatsTab(d, cs) : DV.tab === "tokens" ? deckTokensTab(d, cs) : deckOwnedTab(d, cs)}`;
};
V.deck.after = () => fillCardImgs();
function deckListTab(d, cs) {
  const groups = {};
  for (const c of cs.filter(c => c.board === "main")) (groups[typeOf(c.type_line)] = groups[typeOf(c.type_line)] || []).push(c);
  const line = c => { const own = ownedCount(c.name), cd = DV.cards.get(c.card_id);
    return `<div class="li"><div class="thumb" style="width:36px;height:50px" data-cardimg="${esc(c.card_id)}" onclick="go('card','${c.card_id}')"></div>
      <div class="grow" onclick="deckLineMenu('${c.id}')"><b>${c.qty > 1 ? c.qty + "× " : ""}${esc(c.name)}</b> ${mana(cd?.manaCost)}<div class="muted small">${own >= c.qty ? `<span class="good">✓ own ${own}</span>` : own ? `<span class="warn">own ${own} of ${c.qty}</span>` : `<span class="bad">not owned</span>`}${cd?.gameChanger ? ` · <span class="warn">Game Changer</span>` : ""}</div></div>
      <div class="small">${money(Cards.price(cd))}</div><button class="btn small" onclick="deckQty('${c.id}',-1)">−</button><button class="btn small" onclick="deckQty('${c.id}',1)">＋</button></div>`; };
  const section = (title, list) => list.length ? `<h3>${title} (${list.reduce((t, c) => t + c.qty, 0)})</h3><div class="panel list" style="padding:4px 10px">${list.sort((a, b) => (a.mana_value ?? 99) - (b.mana_value ?? 99) || a.name.localeCompare(b.name)).map(line).join("")}</div>` : "";
  return `<div class="row" style="margin-bottom:6px"><div class="grow">${sugBox("dadd", "Add a card…", "deckAddName")}</div>
      <select style="width:auto" onchange="DV.board=this.value">${BOARDS.map(([k, l]) => `<option value="${k}" ${DV.board === k ? "selected" : ""}>${l}</option>`).join("")}</select>${PHONE ? `<button class="btn" onclick="go('scan','deck:${d.id}')">📷</button>` : ""}</div>
    ${section("Commander", cs.filter(c => c.board === "commander"))}
    ${[...TYPE_ORDER, "Other"].map(t => section({ Sorcery: "Sorceries", Other: "Other" }[t] || t + "s", groups[t] || [])).join("")}
    ${section("Sideboard", cs.filter(c => c.board === "side"))}${section("Maybeboard", cs.filter(c => c.board === "maybe"))}
    ${!cs.length ? `<div class="empty">Empty deck. Add cards above or paste a list (⋯ → Paste a list).</div>` : ""}`;
}
async function deckAddName(name) { const c = await Cards.named(name); if (!c) return toast("Card not found."); deckAdd(DV.id, c, 1, DV.board); redraw(); }
function deckQty(id, d) { const c = Store.get("deck_cards", id); const q = c.qty + d; if (q <= 0) Store.remove("deck_cards", id); else Store.save("deck_cards", { ...c, qty: q }); redraw(); }
function deckLineMenu(id) {
  const c = Store.get("deck_cards", id);
  sheet(`<h2 style="margin-top:0">${esc(c.name)}</h2><div class="row wrap">${BOARDS.filter(([k]) => k !== c.board).map(([k, l]) => `<button class="btn" data-b="${k}">Move to ${l}</button>`).join("")}
      <button class="btn" data-a="card">Card page</button><button class="btn" data-a="print">Change printing</button><button class="btn" data-a="own">＋ Add to collection</button><button class="btn danger" data-a="rm">Remove</button></div>`, async e => {
    const t = e.target.closest("button"); if (!t) return; closeSheet();
    if (t.dataset.b) Store.save("deck_cards", { ...c, board: t.dataset.b });
    else if (t.dataset.a === "rm") Store.remove("deck_cards", id);
    else if (t.dataset.a === "card") return go("card", c.card_id);
    else if (t.dataset.a === "own") { const cd = await Cards.get(c.card_id); if (cd) addSheet(cd); return; }
    else if (t.dataset.a === "print") {
      const ps = await Cards.printings(c.name);
      return sheet(`<h2 style="margin-top:0">Printing</h2><div class="list">${ps.map(p => `<div class="li" data-p="${p.id}"><div class="thumb" style="background-image:url('${esc(p.image)}')"></div><div class="grow small"><b>${esc(p.setName)}</b> ${esc(p.setCode)} #${esc(p.number)}</div><div class="small">${money(p.prices.usd)}</div></div>`).join("")}</div>`,
        ev => { const li = ev.target.closest("[data-p]"); if (!li) return; closeSheet(); Store.save("deck_cards", { ...c, card_id: li.dataset.p }); redraw(); });
    }
    redraw();
  });
}
function deckMenu(id) {
  const d = Store.get("decks", id);
  sheet(`<h2 style="margin-top:0">${esc(d.name)}</h2><div class="list">
      <div class="li" data-a="rename">✎ Rename / format / folder</div><div class="li" data-a="paste">⇣ Paste a list (adds to the deck)</div>
      <div class="li" data-a="moxfield">⧉ Copy list (Moxfield / ManaBox)</div><div class="li" data-a="arena">⧉ Copy list (Arena)</div><div class="li" data-a="file">⇩ Download list</div>
      <div class="li" data-a="buy">＄ Missing cards → TCGplayer list</div><div class="li" data-a="dup">⎘ Duplicate deck</div><div class="li bad" data-a="del">🗑 Delete deck</div></div>`, async e => {
    const t = e.target.closest("[data-a]"); if (!t) return; closeSheet();
    const cs = deckCards(id), a = t.dataset.a;
    const text = arena => BOARDS.map(([k, l]) => { const xs = cs.filter(c => c.board === k); if (!xs.length) return "";
      return (arena ? (k === "commander" ? "Commander\n" : k === "main" ? "Deck\n" : k === "side" ? "\nSideboard\n" : "") : (k === "main" ? "" : `\n${l}\n`)) + xs.map(c => { const cd = DV.cards.get(c.card_id); return `${c.qty} ${c.name}${cd && !arena ? ` (${cd.setCode}) ${cd.number}` : ""}`; }).join("\n"); }).filter(Boolean).join("\n").trim();
    if (a === "moxfield" || a === "arena") { navigator.clipboard?.writeText(text(a === "arena")); toast("Copied."); }
    else if (a === "file") download(`${d.name}.txt`, text(false), "text/plain");
    else if (a === "buy") { const t2 = cs.filter(c => c.board !== "maybe").map(c => [c, Math.max(0, c.qty - ownedCount(c.name))]).filter(([, n]) => n).map(([c, n]) => `${n} ${c.name.split(" // ")[0]}`).join("\n"); navigator.clipboard?.writeText(t2); toast(t2 ? "Copied: paste at tcgplayer.com/massentry" : "You own everything!"); }
    else if (a === "paste") { const l = await askLong("Paste a list"); if (l) { await importDeckList(id, l); redraw(); } }
    else if (a === "dup") { const n = Store.save("decks", { ...d, id: undefined, name: d.name + " (copy)" }); for (const c of cs) Store.save("deck_cards", { ...c, id: undefined, deck_id: n.id }); go("deck", n.id); }
    else if (a === "del") { if (await confirmBox(`Delete ${d.name}?`, "The deck list is deleted. Your collection isn't touched.", "Delete")) { cs.forEach(c => Store.remove("deck_cards", c.id)); Store.remove("decks", id); back(); } }
    else if (a === "rename") {
      sheet(`<h2 style="margin-top:0">Deck</h2><label class="f"><span>Name</span><input id="dr_n" value="${esc(d.name)}"></label><label class="f"><span>Format</span><select id="dr_f">${FORMATS.map(f => `<option ${d.format === f ? "selected" : ""}>${f}</option>`).join("")}</select></label>
        <label class="f"><span>Folder</span><select id="dr_fo"><option value="">None</option>${folders("deckfolder").map(f => `<option value="${f.id}" ${d.folder_id === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>
        <label class="f"><span>Notes</span><textarea id="dr_d" rows="3">${esc(d.description || "")}</textarea></label><button class="btn primary" data-a="ok">Save</button>`,
        ev => { if (!ev.target.closest("[data-a]")) return; Store.save("decks", { ...d, name: $("#dr_n").value.trim() || d.name, format: $("#dr_f").value, folder_id: $("#dr_fo").value || null, description: $("#dr_d").value }); closeSheet(); redraw(); });
      return;
    }
    redraw();
  });
}
function askLong(title) {
  return new Promise(ok => sheet(`<h2 style="margin-top:0">${esc(title)}</h2><textarea id="al" rows="12"></textarea><div class="row" style="margin-top:10px"><button class="btn grow" data-a="0">Cancel</button><button class="btn primary grow" data-a="1">OK</button></div>`,
    e => { const b = e.target.closest("[data-a]"); if (!b) return; const v = $("#al").value; closeSheet(); ok(b.dataset.a === "1" ? v : null); }));
}

// ------------------------------------------------------------------------------------------------ stats
function deckStatsTab(d, cs) {
  const main = cs.filter(c => c.board === "main" || c.board === "commander"), get = c => DV.cards.get(c.card_id);
  const nonland = main.filter(c => typeOf(c.type_line) !== "Land");
  const curve = {}; for (const c of nonland) { const mv = Math.min(7, Math.floor(c.mana_value ?? get(c)?.manaValue ?? 0)); curve[mv] = (curve[mv] || 0) + c.qty; }
  const maxC = Math.max(1, ...Object.values(curve));
  const nCards = nonland.reduce((t, c) => t + c.qty, 0), avg = nCards ? nonland.reduce((t, c) => t + (c.mana_value ?? 0) * c.qty, 0) / nCards : 0;
  const types = {}; for (const c of main) types[typeOf(c.type_line)] = (types[typeOf(c.type_line)] || 0) + c.qty;
  const pips = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }; for (const c of nonland) { for (const m of (get(c)?.manaCost || "").matchAll(/\{([^}]+)\}/g)) for (const k of Object.keys(pips)) if (m[1].includes(k)) pips[k] += c.qty; }
  const prod = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }; for (const c of main.filter(c => typeOf(c.type_line) === "Land" || /Add \{/.test(get(c)?.oracleText || ""))) { const t = get(c)?.oracleText || ""; const tl = c.type_line; for (const k of Object.keys(prod)) if (t.includes(`{${k}}`) || (k === "W" && /Plains/.test(tl)) || (k === "U" && /Island/.test(tl)) || (k === "B" && /Swamp/.test(tl)) || (k === "R" && /Mountain/.test(tl)) || (k === "G" && /Forest/.test(tl)) || (/any color/.test(t) && k !== "C")) prod[k] += c.qty; }
  const gc = main.filter(c => get(c)?.gameChanger);
  const illegal = main.filter(c => { const cd = get(c); return cd && d.format !== "casual" && d.format !== "cube" && cd.legal.length && !cd.legal.includes(d.format === "oathbreaker" ? "oathbreaker" : d.format); });
  const singletonBad = ["commander", "brawl", "oathbreaker"].includes(d.format) ? main.filter(c => c.qty > 1 && !/Basic Land/.test(c.type_line) && !/any number of cards named/.test(get(c)?.oracleText || "")) : [];
  const bracket = gc.length === 0 ? "1–2 (no Game Changers)" : gc.length <= 3 ? "3 (up to three Game Changers)" : "4+ (more than three Game Changers)";
  const cols = { W: "#f8f6d8", U: "#aae0fa", B: "#cbc2bf", R: "#f9aa8f", G: "#9bd3ae", C: "#ccc2c0" };
  const bar = (o) => { const tot = Object.values(o).reduce((a, b) => a + b, 0) || 1; return `<div style="display:flex;height:16px;border-radius:8px;overflow:hidden">${Object.entries(o).filter(([, v]) => v).map(([k, v]) => `<div title="${k} ${v}" style="width:${v / tot * 100}%;background:${cols[k]}"></div>`).join("")}</div><div class="small muted">${Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k} ${Math.round(v / tot * 100)}%`).join(" · ")}</div>`; };
  return `<div class="stats"><div class="stat"><div class="v">${avg.toFixed(2)}</div><div class="k">avg mana value</div></div><div class="stat"><div class="v">${types.Land || 0}</div><div class="k">lands</div></div>
      <div class="stat"><div class="v">${gc.length}</div><div class="k">game changers</div></div><div class="stat"><div class="v">${money(cs.filter(c => c.board !== "maybe").reduce((t, c) => t + (Cards.price(get(c)) || 0) * c.qty, 0))}</div><div class="k">deck price</div></div></div>
    <div class="panel" style="margin-top:12px"><h3 style="margin-top:0">Mana curve (non-land)</h3><div class="curve">${[0, 1, 2, 3, 4, 5, 6, 7].map(i => `<div class="b"><div class="c">${curve[i] || ""}</div><div class="bar" style="height:${(curve[i] || 0) / maxC * 85}%"></div>${i === 7 ? "7+" : i}</div>`).join("")}</div></div>
    <div class="panel"><h3 style="margin-top:0">Types</h3>${Object.entries(types).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<div class="row small"><div class="grow">${t}</div><b>${n}</b></div>`).join("")}</div>
    <div class="panel"><h3 style="margin-top:0">Color pips in costs</h3>${bar(pips)}<h3>Mana production (lands and mana sources)</h3>${bar(prod)}</div>
    ${["commander", "brawl", "oathbreaker"].includes(d.format) ? `<div class="panel"><h3 style="margin-top:0">Commander bracket hint</h3><div>${bracket}</div><div class="small muted">From the Game Changers count only; brackets also look at combos, mass land denial and extra turns.</div>${gc.length ? `<div class="small" style="margin-top:6px">${gc.map(c => esc(c.name)).join(", ")}</div>` : ""}</div>` : ""}
    ${illegal.length || singletonBad.length ? `<div class="panel"><h3 style="margin-top:0" class="warn">Legality</h3>${illegal.map(c => `<div class="small bad">✗ ${esc(c.name)}: not legal in ${esc(d.format)}</div>`).join("")}${singletonBad.map(c => `<div class="small bad">✗ ${c.qty}× ${esc(c.name)}: singleton format</div>`).join("")}</div>` : `<div class="panel small good">✓ No legality problems found for ${esc(d.format)}.</div>`}`;
}
function deckTokensTab(d, cs) {
  const need = new Map();
  for (const c of cs.filter(c => c.board !== "maybe")) for (const t of DV.cards.get(c.card_id)?.tokens || []) { const e = need.get(t.name) || { id: t.id, by: [] }; e.by.push(c.name); need.set(t.name, e); }
  const own = n => Store.rows("items").filter(i => (i.type_line || "").includes("Token") && i.name.split(" // ").some(x => x.trim() === n)).reduce((t, i) => t + i.qty, 0);
  if (!need.size) return `<div class="empty">${DV.cards.size < cs.length ? `<span class="spinner"></span>` : "This deck doesn't make any tokens (that Scryfall lists)."}</div>`;
  return `<div class="panel list" style="padding:4px 10px">${[...need.entries()].sort().map(([n, e]) => `<div class="li"><div class="thumb" data-cardimg="${esc(e.id)}" onclick="go('card','${e.id}')"></div><div class="grow"><b>${esc(n)}</b><div class="muted small">from ${[...new Set(e.by)].map(esc).join(", ")}</div></div>
      <div>${own(n) ? `<span class="tag teal">own ${own(n)}</span>` : `<span class="tag red">none</span>`}</div></div>`).join("")}</div>
    <p class="muted small">"Own" counts tokens in your collection (scan them on the sorter in Tokens mode, or add them here).</p>`;
}
function deckOwnedTab(d, cs) {
  const rows = cs.filter(c => c.board !== "maybe").map(c => ({ c, own: ownedCount(c.name), where: [...new Set(Store.rows("items").filter(i => i.name === c.name && Store.get("folders", i.folder_id)?.kind !== "wishlist").map(i => folderName(i.folder_id) || i.location || "collection"))] }));
  const miss = rows.filter(r => r.own < r.c.qty), cost = miss.reduce((t, r) => t + (Cards.price(DV.cards.get(r.c.card_id)) || 0) * (r.c.qty - r.own), 0);
  return `<div class="stats"><div class="stat"><div class="v">${rows.length - miss.length}/${rows.length}</div><div class="k">cards owned</div></div><div class="stat"><div class="v">${money(cost)}</div><div class="k">to finish it</div></div></div>
    ${miss.length ? `<h3>Missing</h3><div class="panel list" style="padding:4px 10px">${miss.map(r => `<div class="li"><div class="grow"><b>${r.c.qty - r.own}× ${esc(r.c.name)}</b></div><div class="small">${money(Cards.price(DV.cards.get(r.c.card_id)))}</div><button class="btn small" onclick="wishMissing('${r.c.id}',${r.c.qty - r.own})">☆</button></div>`).join("")}</div>
      <button class="btn" onclick="wishAllMissing('${d.id}')">☆ Add all missing to my wishlist</button>` : ""}
    <h3>Where your copies are</h3><div class="panel list" style="padding:4px 10px">${rows.filter(r => r.own).map(r => `<div class="li"><div class="grow small"><b>${esc(r.c.name)}</b> · ${r.where.map(esc).join(", ")}</div></div>`).join("") || `<div class="muted small" style="padding:8px">None yet.</div>`}</div>`;
}
function wishFolder() { return folders("wishlist")[0]?.id || Store.save("folders", { name: "Wishlist", kind: "wishlist" }).id; }
async function wishMissing(dcId, n) { const dc = Store.get("deck_cards", dcId); const c = await Cards.get(dc.card_id); if (c) { addCopies(c, { qty: n, folder_id: wishFolder() }); toast(`Wishlisted ${c.name}`); } }
async function wishAllMissing(deckId) {
  const f = wishFolder(); let n = 0;
  for (const dc of deckCards(deckId).filter(c => c.board !== "maybe")) { const miss = dc.qty - ownedCount(dc.name); if (miss > 0) { const c = DV.cards.get(dc.card_id) || await Cards.get(dc.card_id); if (c) { addCopies(c, { qty: miss, folder_id: f }); n++; } } }
  toast(`Added ${n} cards to your wishlist.`);
}

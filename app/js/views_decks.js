/* Decks, modeled on ManaBox: deck folders and decks as art tiles, a deck page with Cards | Stats | Info tabs.
   Cards: grouped by type with art, price, − qty +, owned check, and an "Add cards" search right on the page.
   Stats: mana value (stacked by color), mana costs, mana production, card types, subtypes, tokens needed.
   Info: Commander bracket hint, deck value, legality, notes, owned / missing. No simulator, no suggestions. */
"use strict";

const FORMATS = ["commander", "standard", "pioneer", "modern", "legacy", "vintage", "pauper", "brawl", "oathbreaker", "cube", "casual"];
const BOARDS = [["commander", "Commander"], ["main", "Mainboard"], ["side", "Sideboard"], ["maybe", "Considering"]];
const TYPE_ORDER = ["Creature", "Planeswalker", "Battle", "Instant", "Sorcery", "Artifact", "Enchantment", "Land"];
const TYPE_PLURAL = { Creature: "Creatures", Planeswalker: "Planeswalkers", Battle: "Battles", Instant: "Instants", Sorcery: "Sorceries", Artifact: "Artifacts", Enchantment: "Enchantments", Land: "Lands", Other: "Other" };
const TYPE_COLOR = { Creature: "#ff6b63", Artifact: "#d0d0d0", Land: "#4a4a4c", Instant: "#6b8cff", Sorcery: "#7bd14f", Enchantment: "#ffd75e", Planeswalker: "#b07cff", Battle: "#ff9f43", Other: "#888" };
const typeOf = tl => { const front = (tl || "").split(" // ")[0]; return TYPE_ORDER.find(t => front.includes(t)) || "Other"; };
const deckCards = id => Store.rows("deck_cards").filter(c => c.deck_id === id);
function ownedCount(name) { return Store.byName(name).filter(i => !isWant(i)).reduce((t, i) => t + i.qty, 0); }
const fmtLabel = f => f ? f[0].toUpperCase() + f.slice(1) : "";
/** Cards in a full deck. Commander and Brawl: exactly 100 (Brawl here is Scryfall's "brawl", not the 60-card Standard Brawl).
    Oathbreaker: exactly 60, with the oathbreaker and signature spell. The rest: at least 60. */
const deckTarget = d => ["commander", "brawl"].includes(d.format) ? 100 : 60;

/** Add a card to a deck. With a finish, it's exactly this printing in that finish, and other printings keep their own
    line; without one, a copy of a card that's already there joins its line. */
function deckAdd(deckId, c, qty = 1, board = "main", finish = null) {
  const rows = deckCards(deckId).filter(x => x.name === c.name && x.board === board), exact = rows.filter(x => x.card_id === c.id);
  const same = finish ? exact.find(x => rowFin(x, c) === finish) : exact[0] || rows[0];
  if (same) return Store.save("deck_cards", { ...same, qty: same.qty + qty });
  return Store.save("deck_cards", { ...(finish ? { finish } : {}), deck_id: deckId, card_id: c.id, name: c.name, qty, board, mana_value: c.manaValue ?? null, type_line: c.typeLine || "", colors: c.colorIdentity || c.colors || "" });
}
/** Change n copies of a deck line (to: { card_id, finish, board }). The rest stay as they are, and copies that end up the
    same printing, finish and board share one line. Returns the line the changed copies are on. */
function deckSet(row, to, n = row.qty) {
  const next = { ...row, ...to }, cd = DV.cards?.get(next.card_id), fin = rowFin(next, cd);
  if (n <= 0) return row;
  const twin = deckCards(row.deck_id).find(x => x.id !== row.id && x.name === row.name && x.board === next.board && x.card_id === next.card_id && rowFin(x, cd) === fin);
  if (n < row.qty) Store.save("deck_cards", { ...row, qty: row.qty - n });
  else if (!twin) return Store.save("deck_cards", next);
  else Store.remove("deck_cards", row.id);
  if (twin) return Store.save("deck_cards", { ...twin, qty: twin.qty + n, category: [...new Set([twin.category, row.category].flatMap(x => (x || "").split(",")).filter(Boolean))].join(",") });
  const { id, updated_at, _dirty, ...rest } = next; return Store.save("deck_cards", { ...rest, qty: n });
}
/** How many copies to change: null when cancelled. extra: choices listed first. One copy needs no question. */
async function howMany(row, title, extra = []) {
  if (row.qty < 2 && !extra.length) return row.qty;
  const few = Math.min(row.qty - 1, row.qty > 8 ? 4 : 7), nums = Array.from({ length: few }, (_, i) => [i + 1, `Change ${i + 1} of the ${row.qty}`]);
  const v = await pick(title, [...extra, ...nums, ...(row.qty > 8 ? [["n", "Change another number…"]] : []), [row.qty, row.qty > 1 ? `Change all ${row.qty}` : "Change the one in the deck"]], "");
  if (v == null) return null;
  if (v !== "n") return extra.some(x => x[0] === v) ? v : +v;
  const n = parseInt(await ask(`How many of the ${row.qty}?`, "", "Number of copies"), 10); return n > 0 ? Math.min(n, row.qty) : null;
}
/** The finish of a deck line: what was picked if that printing comes in it, else normal (or foil for foil-only cards). */
const rowFin = (row, cd) => row?.finish && (!cd?.finishes?.length || cd.finishes.includes(row.finish)) ? row.finish : quickFinish(cd || {});
const rowPrice = c => { const cd = DV.cards?.get(c.card_id); return Cards.price(cd, rowFin(c, cd)); };
const finBadge = f => f && f !== "nonfoil" ? `<span class="fbadge" title="${f === "etched" ? "Etched foil" : "Foil"}">${f === "etched" ? "E" : "F"}</span>` : "";
/** The Normal / Foil button (attrs: what tapping it does). A printing that comes one way just says which. */
function finChip(cd, fin, attrs) {
  const many = (cd?.finishes || []).length > 1; if (!many && fin === "nonfoil") return "";
  return `<button class="finb ${fin === "nonfoil" ? "" : "on"}" ${many ? attrs : "disabled"} title="${many ? "Switch between normal and foil" : "This printing only comes in foil"}">${FINISHES.find(f => f[0] === fin)?.[1] || "Normal"}</button>`;
}
const nextFin = (cd, fin) => { const fs = FINISHES.map(f => f[0]).filter(f => cd?.finishes?.includes(f)); return fs.length ? fs[(fs.indexOf(fin) + 1) % fs.length] : fin; };
function deckInfo(d) {
  const cs = deckCards(d.id), cmd = cs.filter(c => c.board === "commander"), main = cs.filter(c => c.board === "main" || c.board === "commander");
  const art = d.cover_card_id || cmd[0]?.card_id || [...main].sort((a, b) => (b.mana_value || 0) - (a.mana_value || 0))[0]?.card_id || "";
  const src = cmd.length ? cmd : main; const colors = ["W", "U", "B", "R", "G"].filter(k => src.some(c => (c.colors || "").includes(k))).join("");
  return { cs, main, n: main.reduce((t, c) => t + c.qty, 0), art, colors };
}
function deckTile(d) {
  const i = deckInfo(d);
  return `<div class="dtile" style="background-image:url('${cardImg(i.art, "art_crop")}')" onclick="go('deck','${d.id}')"><div class="hdr"><div class="n">${esc(d.name)}</div><div class="m">${fmtLabel(d.format)}${d.built ? " · built" : ""}</div></div>${d.built ? `<span class="badge tl" style="font-size:13px;top:auto;bottom:10px;left:10px">${icon("decks", "s")}</span>` : ""}<div class="ci">${colorPips(i.colors)}</div></div>`;
}

// ------------------------------------------------------------------------------------------------ deck list + folders
let DL = { q: "", sort: "updated", view: "decks", tab: (() => { try { return localStorage.getItem("deckTab") || "built"; } catch { return "built"; } })() };
const DL_SORTS = [["updated", "Last edited"], ["name", "Name"], ["format", "Format"], ["color", "Colors"]];
function sortDecks(ds) {
  const by = { updated: (a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""), name: (a, b) => a.name.localeCompare(b.name), format: (a, b) => a.format.localeCompare(b.format) || a.name.localeCompare(b.name), color: (a, b) => deckInfo(a).colors.localeCompare(deckInfo(b).colors) }[DL.sort];
  return [...ds].sort(by);
}
function decksGrid(folderId) {
  const q = DL.q.trim().toLowerCase();
  const tabOk = d => DL.tab === "all" || (DL.tab === "built" ? !!d.built : !d.built);
  const ds = sortDecks(Store.rows("decks").filter(tabOk).filter(d => (folderId ? d.folder_id === folderId : !d.folder_id || !Store.get("folders", d.folder_id)) || (q && !folderId)).filter(d => !q || d.name.toLowerCase().includes(q) || nameHas(d.name, q) || deckCards(d.id).some(c => c.board === "commander" && (c.name.toLowerCase().includes(q) || nameHas(c.name, q)))));
  const fs = folderId || q ? [] : folders("deckfolder");
  const ftile = f => { const inF = sortDecks(Store.rows("decks").filter(d => d.folder_id === f.id)); const art = inF[0] ? deckInfo(inF[0]).art : "";
    return `<div class="dtile folder" style="background-image:url('${cardImg(art, "art_crop")}')" onclick="go('deckfolder','${f.id}')"><div class="art"></div><div class="hdr"><div class="n">${esc(f.name)}</div><div class="m">${inF.length} deck${inF.length === 1 ? "" : "s"}</div></div></div>`; };
  const nB = Store.rows("decks").filter(d => d.built).length, nI = Store.rows("decks").length - nB;
  return `<div class="tabbar" style="margin-top:0">${[["built", "Built", nB], ["ideas", "Ideas", nI], ["all", "All", nB + nI]].map(([k, l, n]) => `<button class="${DL.tab === k ? "on" : ""}" onclick="DL.tab='${k}';try{localStorage.setItem('deckTab','${k}')}catch{};redraw()">${l} <span class="muted" style="font-weight:400">${n}</span></button>`).join("")}</div>
    <div class="sbar" style="margin-top:12px"><div class="searchbar">${icon("search")}<input id="dlq" placeholder="Search decks" value="${esc(DL.q)}" autocomplete="off">${DL.q ? `<button class="ib" onclick="DL.q='';redraw()" title="Clear the search">${icon("close")}</button>` : ""}</div></div>
    <div class="decks" style="margin-top:12px">${fs.map(ftile).join("")}${ds.map(deckTile).join("")}</div>
    ${!fs.length && !ds.length ? `<div class="empty">${icon("decks")}${q ? "No decks match." : "No decks yet. Tap the button below to make one or import one from a Moxfield, Archidekt or ManaBox link or a pasted list."}</div>` : ""}
    <div style="height:100px"></div>
    <div class="fabs"><button class="fab mini" onclick="deckSort()" title="Sort decks (now: ${DL_SORTS.find(s => s[0] === DL.sort)?.[1] || ""})">${icon("sort")}</button><button class="fab" onclick="fabMenu([['New folder','newfolder','newDeckFolder'],['Import deck','upload','importDeck'],['New deck','add','newDeck']])" title="New deck, import a deck or new folder">${icon("menu")}</button></div>`;
}
V.decks = () => decksGrid(null);
V.decks.title = () => "Decks";
V.decks.after = () => { const i = $("#dlq"); if (i) { let t; i.oninput = () => { clearTimeout(t); t = setTimeout(() => { DL.q = i.value; redraw(); }, 200); }; } };
V.deckfolder = id => Store.get("folders", id) ? decksGrid(id) : `<div class="empty">Folder deleted.</div>`;
V.deckfolder.title = id => `${icon("folder")} ${esc(Store.get("folders", id)?.name || "")}`;
V.deckfolder.actions = id => `<button class="ib" onclick="deckFolderMenu('${id}')" title="Folder options: rename, delete">${icon("more")}</button>`;
V.deckfolder.after = V.decks.after;
async function deckSort() { const v = await pick("Sort decks", DL_SORTS, DL.sort); if (v) { DL.sort = v; redraw(); } }
function newDeckFolder() { newFolder("deckfolder"); }
async function deckFolderMenu(id) {
  const f = Store.get("folders", id), k = await menu(f.name, [["ren", "edit", "Rename"], ["del", "trash", "Delete folder (decks stay)", "bad"]]);
  if (k === "ren") { const n = await ask("Rename", f.name); if (n) { Store.save("folders", { ...f, name: n }); redraw(); } }
  if (k === "del" && await confirmBox(`Delete ${f.name}?`, "The decks inside move back to Decks.", "Delete")) { for (const d of Store.rows("decks").filter(d => d.folder_id === id)) Store.save("decks", { ...d, folder_id: null }); Store.remove("folders", id); back(); }
}
async function fillCardImgs() {
  const els = $$("[data-cardimg]"), ids = els.map(e => e.dataset.cardimg).filter(Boolean);
  if (!ids.length) return;
  const m = await Cards.getMany(ids);
  els.forEach(e => { const c = m.get(e.dataset.cardimg); if (c) e.style.backgroundImage = `url('${c.image}')`; });
}
function deckForm(title, d, list = true) {
  return new Promise(ok => {
    const s = sheet(`<div class="shead" style="margin:-14px -18px 14px">${esc(title)}</div><label class="f"><span>Name</span><input id="nd_n" value="${esc(d?.name || "")}" placeholder="e.g. Eluge, the Shoreless Sea"></label>
      <label class="f"><span>Format</span><select id="nd_f">${FORMATS.map(f => `<option value="${f}" ${(d?.format || "commander") === f ? "selected" : ""}>${fmtLabel(f)}</option>`).join("")}</select></label>
      <label class="f"><span>Folder</span><select id="nd_fo"><option value="">None</option>${folders("deckfolder").map(f => `<option value="${f.id}" ${(d?.folder_id || (route.v === "deckfolder" ? route.arg : "")) === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>
      ${list ? `<label class="f"><span>Paste a list or a deck link (optional): Moxfield, Archidekt, ManaBox, Arena, "4 Card Name"</span><textarea id="nd_l" rows="7" placeholder="1 Eluge, the Shoreless Sea *CMDR*&#10;1 Sol Ring (CMM) 400&#10;30 Island"></textarea></label>` : ""}
      <div class="row" style="justify-content:flex-end"><button class="btn text" data-a="x">Cancel</button><button class="btn primary" data-a="ok">${icon("check")} ${d ? "Save" : "Create"}</button></div>`, e => {
      const b = e.target.closest("[data-a]"); if (!b) return;
      if (b.dataset.a === "x") { closeSheet(); return ok(null); }
      const r = { name: $("#nd_n").value.trim() || "New deck", format: $("#nd_f").value, folder_id: $("#nd_fo").value || null, list: $("#nd_l")?.value || "" }; closeSheet(); ok(r);
    });
    setTimeout(() => $("#nd_n")?.focus(), 50);
  });
}
async function newDeck() { const r = await deckForm("New deck", null); if (!r) return; const deck = Store.save("decks", { name: r.name, format: r.format, folder_id: r.folder_id }); if (r.list.trim()) { const { text } = await listFromBox(r.list); if (text.trim()) { toast("Reading the list…"); await importDeckList(deck.id, text); } } go("deck", deck.id); }
/** Deck links: the app's /api/deck-link reads the deck from the site (the sites block browsers) and hands back a list. */
const DECK_LINK_RE = /^\s*(https?:\/\/)?([\w-]+\.)*(moxfield\.com|archidekt\.com|manabox\.app|tappedout\.net|mtggoldfish\.com|deckstats\.net|scryfall\.com|edhrec\.com|aetherhub\.com)\/\S*\s*$/i;
const isDeckLink = s => DECK_LINK_RE.test(s || "") || /^\s*https?:\/\/\S+\s*$/i.test(s || "");
async function readDeckLink(url) {
  const base = /^https?:$/.test(location.protocol) ? "" : "https://schmidt-tcg.vercel.app";
  let r, j;
  try { r = await fetch(`${base}/api/deck-link?url=${encodeURIComponent(url.trim())}`); j = await r.json(); }
  catch { throw new Error(navigator.onLine === false ? "Reading a deck link needs signal." : "Couldn't read that link. Try again, or paste the list instead."); }
  if (!r.ok || j.error) throw new Error(j?.error || "Couldn't read that link.");
  return j;
}
const IMP = { side: true, maybe: true, tags: true, prints: true, built: false, coll: false };
/** Import screen: a link (Moxfield, Archidekt, ManaBox, …) or a pasted list, plus the deck's name, format, folder,
    notes and what to bring over. Reading a link fills in the name, format and notes; anything typed wins. */
function importDeck() {
  const st = { link: null, linkUrl: "", busy: false, touched: {} };
  const opt = (k, l, sub) => `<div class="togrow" style="font-weight:500;margin:10px 0"><span>${l}${sub ? `<br><small>${sub}</small>` : ""}</span>${cb(IMP[k], `IMP.${k}=!IMP.${k};this.classList.toggle('on')`)}</div>`;
  const s = sheet(`<div class="shead" style="margin:-14px -18px 14px">Import deck</div>
    <label class="f"><span>Deck link: Moxfield, Archidekt, ManaBox, TappedOut, MTGGoldfish, Deckstats, Scryfall, EDHREC, AetherHub</span><input id="im_u" inputmode="url" autocomplete="off" placeholder="https://moxfield.com/decks/…"></label>
    <div id="im_s" class="muted small" style="margin:-6px 0 10px;min-height:1em"></div>
    <label class="f"><span>…or paste a list (Moxfield, ManaBox, Arena, MTGO, "4 Card Name") <a href="#" id="im_p" style="float:right">Paste</a></span><textarea id="im_l" rows="5" placeholder="1 Eluge, the Shoreless Sea *CMDR*&#10;1 Sol Ring (CMM) 400&#10;30 Island"></textarea></label>
    <label class="f"><span>Name</span><input id="im_n" placeholder="Blank = the deck's name, or its commander"></label>
    <label class="f"><span>Format</span><select id="im_f">${FORMATS.map(f => `<option value="${f}" ${f === "commander" ? "selected" : ""}>${fmtLabel(f)}</option>`).join("")}</select></label>
    <label class="f"><span>Folder</span><select id="im_fo"><option value="">None</option>${folders("deckfolder").map(f => `<option value="${f.id}" ${route.v === "deckfolder" && route.arg === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>
    <label class="f"><span>Notes (optional)</span><textarea id="im_d" rows="2" placeholder="Strategy, win conditions, combos to remember…"></textarea></label>
    <div class="t" style="margin:14px 0 0">Bring over</div>
    ${opt("side", "Sideboard / companion")}${opt("maybe", "Maybeboard", "Kept in the deck's Maybe board, not counted")}${opt("tags", "Tags and categories", "#Ramp, #Removal… from the list")}${opt("prints", "The list's printings", "Off: use your usual printing of each card")}${opt("built", "Mark as built", "Sets cards aside in a deck box")}${opt("coll", "Add the cards to my collection", "For a deck you already have: pick what to add next")}
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn text" data-a="x">Cancel</button><button class="btn primary" data-a="ok" id="im_go">${icon("upload")} Import</button></div>`, async e => {
    const b = e.target.closest("[data-a]"); if (!b || st.busy) return;
    if (b.dataset.a === "x") return closeSheet();
    const url = $("#im_u").value.trim(), pasted = $("#im_l").value;
    if (url && st.linkUrl !== url) { await readLink(url); if (!st.link) return; }
    const text = url ? st.link.text : isDeckLink(pasted) ? (await readLink(pasted.trim()), st.link?.text) : pasted;
    if (!text || !text.trim()) { $("#im_s").textContent = "Add a deck link or paste a list first."; return; }
    const r = { name: $("#im_n").value.trim(), format: $("#im_f").value, folder_id: $("#im_fo").value || null, description: $("#im_d").value.trim() };
    closeSheet();
    const deck = Store.save("decks", { name: r.name || "Imported deck", format: r.format, folder_id: r.folder_id, description: r.description || null });
    toast(url ? `Reading the ${st.link.site} list…` : "Reading the list…");
    await importDeckList(deck.id, text, { ...IMP });
    go("deck", deck.id);
    if (IMP.coll) { IMP.coll = false; await deckToCollection(deck.id); }                 // its deck box choice marks the deck as built too
    else if (IMP.built && !Store.get("decks", deck.id)?.built) await deckBuild(deck.id);
  });
  async function readLink(url) {
    st.busy = true; st.link = null; st.linkUrl = url; const say = $("#im_s"), go_ = $("#im_go");
    say.textContent = "Reading the deck…"; go_.disabled = true;
    try {
      const j = await readDeckLink(url); st.link = j;
      const n = (j.text.match(/^\d+/gm) || []).reduce((t, x) => t + +x, 0);
      say.textContent = `✓ ${j.site}: ${j.name || "deck"} (${n} cards${j.format ? `, ${fmtLabel(j.format)}` : ""})`;
      if (!st.touched.n && j.name) $("#im_n").value = j.name;
      if (!st.touched.f && j.format && FORMATS.includes(j.format)) $("#im_f").value = j.format;
      if (!st.touched.d && j.description && !$("#im_d").value) $("#im_d").value = j.description.slice(0, 2000);
    } catch (err) {
      say.innerHTML = `${esc(err.message)}${/^https?:\/\//i.test(url) ? ` <a href="${esc(url)}" target="_blank" rel="noopener">Open the deck</a>` : ""}`;
      st.linkUrl = ""; $("#im_u").value = "";   // a refused link falls back to the paste box
    }
    st.busy = false; go_.disabled = false;
  }
  const u = $("#im_u");
  u.addEventListener("change", () => { const v = u.value.trim(); if (v && v !== st.linkUrl) readLink(v); });
  u.addEventListener("paste", () => setTimeout(() => { const v = u.value.trim(); if (v && v !== st.linkUrl) readLink(v); }, 0));
  $("#im_l").addEventListener("input", e => { if (isDeckLink(e.target.value)) { u.value = e.target.value.trim(); e.target.value = ""; readLink(u.value); } });
  $("#im_p").addEventListener("click", async e => { e.preventDefault(); try { const t = await navigator.clipboard.readText(); if (t) { $("#im_l").value = t; $("#im_l").dispatchEvent(new Event("input")); } } catch { $("#im_l").focus(); } });
  for (const [id, k] of [["#im_n", "n"], ["#im_f", "f"], ["#im_d", "d"]]) $(id).addEventListener("input", () => st.touched[k] = true);
  setTimeout(() => u.focus(), 50);
  return s;
}
/** A pasted list, or a deck link turned into its list (for the New deck and "Import (adds to the deck)" boxes). */
async function listFromBox(text) {
  if (!isDeckLink(text)) return { text };
  toast("Reading the deck link…");
  try { const j = await readDeckLink(text); return { text: j.text, link: j }; } catch (e) { toast(e.message, 7000); return { text: "" }; }
}

// ------------------------------------------------------------------------------------------------ deck page
let DV = { id: null, tab: "list", board: "main", cards: null, q: "", res: null, fromColl: false, locked: false, group: "type", sort: "name", subT: "Creature", subMore: false, generic: false, mvBy: "color" };
V.deck = id => {
  const d = Store.get("decks", id); if (!d) return `<div class="empty">Deck deleted.</div>`;
  if (DV.id !== id) DV = { ...DV, id, tab: "list", board: "main", cards: null, asked: null, q: "", res: null };
  const cs = deckCards(id), ids = cs.map(c => c.card_id);
  // ask for each missing card once every 30 s: a card Scryfall doesn't have (or no connection) used to redraw this page nonstop
  DV.cards = DV.cards || new Map(); DV.asked = DV.asked || new Map();
  if (ids.some(x => !DV.cards.has(x) && !(Date.now() - DV.asked.get(x) < 30000))) {
    for (const x of ids) if (!DV.cards.has(x)) DV.asked.set(x, Date.now());
    Cards.getMany(ids).then(m => { for (const [k, v] of m) DV.cards.set(k, v); if (route.v === "deck") redrawBehind();
      if (m.failed?.length) setTimeout(() => { if (route.v === "deck") redrawBehind(); }, 30500); });
  }
  const tabs = [["list", "decks"], ["stats", "chart"], ["suggest", "bulb"], ["info", "info"]];
  DV.probs = deckProblems(d, cs);
  return `<div class="sticky" style="padding-top:0"><div class="tabbar icons" style="margin-top:0">${tabs.map(([k, i]) => `<button class="${DV.tab === k ? "on" : ""}" onclick="DV.tab='${k}';redraw()" title="${{ list: "Cards", stats: "Stats: mana curve, colors, types", suggest: "Suggestions and swaps", info: "Info: price, bracket, tokens, notes" }[k]}" style="position:relative">${icon(i)}${k === "info" && DV.probs.any ? `<span class="tdot">${icon("warn", "s")}</span>` : ""}</button>`).join("")}</div></div>
    ${DV.tab === "info" ? "" : legalityBar(d)}
    ${DV.tab === "list" ? deckListTab(d, cs) : DV.tab === "stats" ? deckStatsTab(d, cs) : DV.tab === "suggest" ? deckSuggestTab(d, cs) : deckInfoTab(d, cs)}`;
};
V.deck.title = id => { const d = Store.get("decks", id); if (!d) return ""; const i = deckInfo(d);
  return `${esc(d.name)}<span class="sub" style="display:flex;justify-content:center;align-items:center;gap:6px">${fmtLabel(d.format)} ${i.n}${i.n !== deckTarget(d) ? ` / ${deckTarget(d)}` : ""} cards ${colorPips(i.colors)}</span>`; };
V.deck.actions = id => `<button class="ib" onclick="deckMenu('${id}')" title="Deck options: edit, share, export, import…">${icon("more")}</button>`;
V.deck.after = () => {
  const i = $("#dq"); if (i) { let t; i.oninput = () => { const x = $("#dqx"); if (x) x.hidden = !i.value; clearTimeout(t); t = setTimeout(() => { DV.q = i.value; deckSearch(); }, 260); }; }
};
/** The format deck searches are limited to ("" for casual/cube). */
const deckFmt = () => { const f = Store.get("decks", DV.id)?.format; return f && !["casual", "cube"].includes(f) ? f : ""; };
async function deckSearch() {
  const q = DV.q.trim(), seq = DV.seq = (DV.seq || 0) + 1; if (!q) { DV.res = null; return deckRefresh(); }
  let res;
  if (DV.fromColl) {
    await Cards.alts();
    const mine = new Map(), special = new Map(); for (const it of Store.rows("items")) if (!isWish(it)) { if (!mine.has(it.name)) mine.set(it.name, it.card_id); if (altOf(it) && !special.has(it.card_id)) special.set(it.card_id, it); }
    let hits = [...mine.keys()].filter(n => n.toLowerCase().includes(q.toLowerCase()) || nameHas(n, q)), alts = [...special.values()].filter(it => nameHas(altOf(it), q) && altMeant(q, it));      // owned printings with the typed name printed on them
    const close = hits.length || alts.length ? [] : closeNames(q, [...new Set([...mine.keys(), ...[...special.values()].map(altOf)])]); if (close.length) { hits = [...mine.keys()].filter(n => close.includes(n)); alts = [...special.values()].filter(it => close.includes(altOf(it))); }
    const byAlt = new Set(alts.map(it => it.card_id)), m = await Cards.getMany([...byAlt, ...hits.map(n => mine.get(n))]);
    const cs = [...m.values()].map(c => { if (!byAlt.has(c.id)) return c; const x = { ...c }; ASKED.add(x); return x; });      // a copy: the shared card isn't always meant as this printing
    res = (close.length ? cs.sort((a, b) => closeAt(close, a) - closeAt(close, b)) : rankByName(q, cs)).filter(c => (!deckFmt() || !c.legal?.length || c.legal.includes(deckFmt())) && (!deckColorQ() || cardMatches(c, deckColorQ()))); res.close = close.length > 0 && res.length > 0; res.lost = !res.length && m.failed?.length > 0;
  }
  else res = await cardNameSearch(q, 60, deckFmt(), deckColorQ());
  if (seq !== DV.seq || DV.q.trim() !== q) return;                      // typed on since: a slow answer must not replace the newer one
  const id = DV.id; LOST.is(res.lost, () => { if (seq === DV.seq && route.v === "deck" && DV.id === id && DV.q.trim() === q) deckSearch(); });
  DV.res = res; if (route.v === "deck") deckRefresh();
}
/** Swap in just the list under the search box, so typing keeps its text box (rebuilding the page dropped the keyboard). */
function deckRefresh() {
  if (route.v !== "deck") return;
  const tmp = document.createElement("div"); tmp.innerHTML = V.deck(route.arg);
  const n = tmp.querySelector("#dres"), o = $("#dres"); if (n && o) o.replaceWith(n); else return redraw();
  legalityBarRefresh();
}
function deckLine(c, cmdRow = false) {
  const cd = DV.cards.get(c.card_id), pr = rowPrice(c);
  return `<div class="dline ${DV.probs?.cards.has(c.id) ? "hasprob" : ""}"><div class="art ${cmdRow ? "cmd" : ""}" style="background-image:url('${cardImg(c.card_id, "art_crop")}')" onclick="deckPeek('${c.id}')">${probBadge(c.id)}${pr != null ? `<span class="badge p">${moneyK(pr * (c.qty || 1))}</span>` : ""}</div>
    <div class="info" onclick="deckPeek('${c.id}')"><div class="n">${c.qty > 1 && DV.locked ? `<b class="qx">${c.qty}×</b>` : ""}${cd ? setIcon(cd.setCode) : ""}<span style="overflow:hidden;text-overflow:ellipsis">${esc(c.name)}</span>${finBadge(rowFin(c, cd))}${gcCategory(c.name) ? `<span class="tag gold" style="margin:0" title="${esc(gcCategory(c.name))}">GC</span>` : ""}</div><div style="margin-top:4px">${mana(cd?.manaCost)}${cd && DV.split?.has(c.name) ? ` <span class="muted small">${esc(cd.setCode)} #${esc(cd.number)}</span>` : ""}${c.category && DV.group !== "tag" ? ` <span class="muted small">${esc(c.category.split(",").join(" · "))}</span>` : ""}</div><div class="omrow">${ownMark(cd || { id: c.card_id, name: c.name }, rowFin(c, cd))}${copyTag(c.name, cd)}</div>${probLine(c.id)}</div>
    <div class="qc">${(cmdRow && c.qty < 2) || DV.locked ? "" : `<div class="q"><button class="ib" onclick="deckQty('${c.id}',-1)" title="One less">${icon("remove")}</button><b>${c.qty}</b><button class="ib" onclick="deckQty('${c.id}',1)" title="One more">${icon("add")}</button></div>`}
      ${whereChip(Store.get("decks", DV.id), c)}</div></div>`;
}
function deckGroups(list) {
  const g = new Map(), key = c => { const cd = DV.cards.get(c.card_id);
    if (DV.group === "mv") return typeOf(c.type_line) === "Land" ? "Lands" : `Mana value ${Math.min(7, Math.floor(c.mana_value ?? cd?.manaValue ?? 0))}${(c.mana_value ?? 0) >= 7 ? "+" : ""}`;
    if (DV.group === "tag") return (c.category || "").split(",")[0] || "No tag";
    if (DV.group === "color") { const x = (cd?.colors || c.colors || "").replace(/[^WUBRG]/g, ""); return typeOf(c.type_line) === "Land" ? "Lands" : !x ? "Colorless" : x.length > 1 ? "Multicolor" : { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" }[x]; }
    return TYPE_PLURAL[typeOf(c.type_line)]; };
  for (const c of list) { const k = key(c); (g.get(k) || g.set(k, []).get(k)).push(c); }
  const order = DV.group === "type" ? TYPE_ORDER.map(t => TYPE_PLURAL[t]).concat("Other") : null;
  return [...g.entries()].sort((a, b) => order ? order.indexOf(a[0]) - order.indexOf(b[0]) : a[0].localeCompare(b[0], undefined, { numeric: true }));
}
const GROUP_ICON = { Creatures: "creature", Planeswalkers: "planeswalker", Battles: "battle", Instants: "instant", Sorceries: "sorcery", Artifacts: "artifact", Enchantments: "enchantment", Lands: "land", Commander: "commander", Sideboard: "multiple", Considering: "multiple" };
function deckListTab(d, cs) {
  const srt = (a, b) => DV.sort === "mv" ? (a.mana_value ?? 99) - (b.mana_value ?? 99) || a.name.localeCompare(b.name) : DV.sort === "price" ? (rowPrice(b) || 0) - (rowPrice(a) || 0) : a.name.localeCompare(b.name);
  const value = xs => xs.reduce((t, c) => t + (rowPrice(c) || 0) * c.qty, 0);
  const head = (title, xs, plus = "") => `<div class="grp">${GROUP_ICON[title] ? `<i class="ms ms-${GROUP_ICON[title]}"></i>` : `<i class="ms ms-multiple"></i>`}<div class="t">${esc(title)}</div>${plus || `<div class="r">${xs.reduce((t, c) => t + c.qty, 0)} card${xs.reduce((t, c) => t + c.qty, 0) === 1 ? "" : "s"}<br>${moneyK(value(xs))}</div>`}</div>`;
  const bar = `<div class="sbar" style="margin:10px 0"><div class="searchbar">${icon("search")}<input id="dq" placeholder="${DV.board === "commander" ? "Search for your commander" : "Add cards"}" value="${esc(DV.q)}" autocomplete="off" enterkeyhint="search"><button class="ib" id="dqx" title="Clear the search" ${DV.q ? "" : "hidden"} onclick="DV.q='';DV.res=null;$('#dq').value='';this.hidden=true;deckRefresh();$('#dq').focus()">${icon("close")}</button>
      <button class="ib f" onclick="deckFilterOpen('${d.id}')" title="Search with filters">${icon("filter")}</button></div>
      <button class="ib sq ${DV.fromColl ? "on" : ""}" onclick="DV.fromColl=!DV.fromColl;deckSearch();redraw()" title="Only cards I own: ${DV.fromColl ? "on" : "off"}">${icon("inbox")}</button><button class="ib sq" onclick="deckBoard()" title="Which part of the deck cards are added to (now: ${BOARDS.find(b => b[0] === DV.board)[1]})">${icon("caret")}</button></div>`;
  if (DV.q.trim()) {
    const r = DV.res;
    return bar + `<div id="dres"><div class="row center" style="margin:4px 0 10px;gap:12px"><span class="muted grow">${r && !r.lost ? `${r.length} ${deckFmt() ? fmtLabel(deckFmt()) + "-legal " : ""}cards${deckColorQ() ? " in your commander's colors" : ""}` : ""}</span><button class="chip ${DV.fromColl ? "on" : ""}" onclick="DV.fromColl=!DV.fromColl;deckSearch();redraw()" title="Only show cards I own">Collection</button><button class="chip" onclick="deckBoard()" title="Which part of the deck cards are added to">${BOARDS.find(b => b[0] === DV.board)[1]} ${icon("unfold", "s")}</button></div>
      ${r?.close ? closeNote(DV.q) : ""}${r?.lost ? LOST.html("deckSearch()") : r ? r.map(c => `<div class="dline">${resArt(c, c.legal?.length && !c.legal.includes(d.format) && !["casual", "cube"].includes(d.format))}
        <div class="info"><div class="n">${esc(c.name)}</div><div style="margin-top:4px">${mana(c.manaCost)}</div>${copyTag(c.name, c)}${resPrint(c)}</div><div class="qc">${resCtl(c, d.id)}</div></div>`).join("") : `<div class="empty"><span class="spinner"></span></div>`}</div>`;
  }
  const cmd = cs.filter(c => c.board === "commander"), main = cs.filter(c => c.board === "main").sort(srt);
  const isCmdFmt = ["commander", "brawl", "oathbreaker"].includes(d.format), groups = deckGroups(main), extra = [["side", "Sideboard"], ["maybe", "Considering"]].map(([k, l]) => [l, cs.filter(c => c.board === k).sort(srt)]);
  const seen = new Set(); DV.split = new Set(cs.filter(c => seen.has(c.name) || !seen.add(c.name)).map(c => c.name));      // cards on more than one line say which printing
  DV.order = [...cmd, ...groups.flatMap(([, xs]) => xs), ...extra.flatMap(([, xs]) => xs)].map(c => c.id);
  return bar + `<div id="dres">` + (isCmdFmt || cmd.length ? head("Commander", cmd, `<button class="ib" onclick="deckCmdAdd()" title="Add a commander">${icon("add")}</button>`) + cmd.map(c => deckLine(c, true)).join("") : "")
    + groups.map(([t, xs]) => head(t, xs) + xs.map(c => deckLine(c)).join("")).join("")
    + extra.map(([l, xs]) => { return xs.length ? head(l, xs) + xs.map(c => deckLine(c)).join("") : ""; }).join("")
    + (!cs.length ? `<div class="empty">${icon("decks")}Empty deck. Search above to add cards, or ⋮ → Import to paste a list.</div>` : "")
    + `<div style="height:100px"></div><div class="fabs"><button class="fab mini" onclick="DV.locked=!DV.locked;redraw()" title="${DV.locked ? "Unlock quantities (show − and +)" : "Lock quantities (hide − and +)"}">${icon(DV.locked ? "lock" : "lockopen")}</button><button class="fab mini" onclick="deckGroupSort()" title="Group and sort the cards">${icon("sort")}</button><button class="fab" onclick="window.scrollTo(0,0);$('#dq').focus()" title="Add cards: back to the search box">${icon("search")}</button></div></div>`;
}
function deckCmdAdd() { DV.board = "commander"; window.scrollTo(0, 0); const i = $("#dq"); if (i) { i.placeholder = "Search for your commander"; i.focus(); } }
async function deckAddId(id) { const c0 = DV.res?.find(x => x.id === id) || await Cards.get(id); if (!c0) return; const c = await pickPrint(c0, DV.q); deckAdd(DV.id, c, 1, DV.board); toast(`Added ${c.name}${DV.board !== "main" ? " to " + BOARDS.find(b => b[0] === DV.board)[1] : ""}`); if (DV.board === "commander") { DV.board = "main"; const i = $("#dq"); if (i) i.placeholder = "Add cards"; } deckRefresh(); }
async function deckAddName(name) { const c0 = await Cards.named(name); const c = c0 && await Cards.standard(c0); if (!c) return toast("Card not found."); deckAdd(DV.id, c, 1, DV.board); redraw(); }
async function deckBoard() { const v = await pick("Add cards to", BOARDS, DV.board); if (v) { DV.board = v; redraw(); } }
async function deckGroupSort() {
  const v = await pick("Group and sort", [["g:type", "Group by type"], ["g:mv", "Group by mana value"], ["g:color", "Group by color"], ...(deckCards(DV.id).some(c => c.category) ? [["g:tag", "Group by tag"]] : []), ["s:name", "Sort by name"], ["s:mv", "Sort by mana value"], ["s:price", "Sort by price"]], `g:${DV.group}`);
  if (!v) return; const [k, x] = v.split(":"); if (k === "g") DV.group = x; else DV.sort = x; redraw();
}
function deckQty(id, d) { const c = Store.get("deck_cards", id); const q = c.qty + d; if (q <= 0) Store.remove("deck_cards", id); else Store.save("deck_cards", { ...c, qty: q }); redraw(); }
async function deckLineMenu(id) {
  const c = Store.get("deck_cards", id); if (!c) return;
  const k = await menu(c.name, [["card", "info", "Card page"], ["print", "swap", "Change printing"], ...((DV.cards?.get(c.card_id)?.finishes || []).length > 1 ? [["fin", "star", `Make it ${{ nonfoil: "normal", foil: "foil", etched: "etched foil" }[nextFin(DV.cards.get(c.card_id), rowFin(c, DV.cards.get(c.card_id)))]}`]] : []), ...BOARDS.filter(([b]) => b !== c.board).map(([b, l]) => ["b:" + b, "decks", "Move to " + l]),
    ["cover", "star", "Use as deck image"], ["own", "libadd", "Add to collection"], ["wish", "wish", "Add to wishlist"], ["rm", "trash", "Remove", "bad"]]);
  if (!k) return;
  if (k.startsWith("b:")) deckSet(c, { board: k.slice(2) });
  else if (k === "rm") Store.remove("deck_cards", id);
  else if (k === "fin") { const cd = DV.cards.get(c.card_id); const fin = nextFin(cd, rowFin(c, cd)), n = await howMany(c, `Make it ${fin === "nonfoil" ? "normal" : fin}`); if (n) deckSet(c, { finish: fin }, n); }
  else if (k === "card") return go("card", c.card_id);
  else if (k === "cover") Store.save("decks", { ...Store.get("decks", c.deck_id), cover_card_id: c.card_id });
  else if (k === "own" || k === "wish") { const cd = await Cards.get(c.card_id); if (cd) addSheet(cd, { dest: k === "wish" ? "wishlist" : "collection", finish: rowFin(c, cd) }); return; }
  else if (k === "print") {
    const ps = await Cards.printings(DV.cards?.get(c.card_id) || c.name);
    const v = await pickPrinting(ps, c.card_id, p => money(Cards.price(p, rowFin(c, p))));
    if (v && v !== c.card_id) { const p = ps.find(x => x.id === v), n = await howMany(c, `${p.setCode} #${p.number}`); if (n) { DV.cards.set(v, p); deckSet(c, { card_id: v }, n); } }
  }
  redraw();
}
function deckText(d, arena) {
  const cs = deckCards(d.id);
  return BOARDS.map(([k, l]) => { const xs = cs.filter(c => c.board === k); if (!xs.length) return "";
    return (arena ? (k === "commander" ? "Commander\n" : k === "main" ? "Deck\n" : k === "side" ? "\nSideboard\n" : "") : (k === "main" ? "" : `\n${k === "maybe" ? "Maybeboard" : l}\n`)) + xs.map(c => { const cd = DV.cards?.get(c.card_id); return `${c.qty} ${c.name}${cd && !arena ? ` (${cd.setCode}) ${cd.number}${{ foil: " *F*", etched: " *E*" }[rowFin(c, cd)] || ""}` : ""}`; }).join("\n"); }).filter(Boolean).join("\n").trim();
}
async function deckMenu(id) {
  const d = Store.get("decks", id);
  const k = await menu("", [["built", "decks", d.built ? "Take apart (not built)" : "Mark as built"], ["coll", "libadd", "Add to my collection"], ["edit", "edit", "Edit"], ["share", "share", "Share"], ["export", "download", "Export"], ["import", "upload", "Import (adds to the deck)"], ["label", "box", "Print a deck box label (QR)"], ["dup", "copy", "Duplicate"], ["buy", "cart", "Buy missing cards"], ["del", "trash", "Delete", "bad"]]);
  const cs = deckCards(id);
  if (k === "built") return deckBuiltToggle(id);
  if (k === "coll") return deckToCollection(id);
  if (k === "label") return go("label", "deck:" + id);
  if (k === "edit") { const r = await deckForm("Edit deck", d, false); if (r) { Store.save("decks", { ...d, name: r.name, format: r.format, folder_id: r.folder_id }); redraw(); } }
  else if (k === "share") { const t = deckText(d, false); if (navigator.share) navigator.share({ title: d.name, text: t }).catch(() => {}); else { navigator.clipboard?.writeText(t); toast("Deck list copied."); } }
  else if (k === "export") { const v = await pick("Export", [["mox", "Copy list (Moxfield / ManaBox)"], ["arena", "Copy list (Arena)"], ["file", "Download .txt"]], ""); if (v === "file") download(`${d.name}.txt`, deckText(d, false), "text/plain"); else if (v) { navigator.clipboard?.writeText(deckText(d, v === "arena")); toast("Copied."); } }
  else if (k === "import") { const l = await askLong("Paste a list or a deck link (Moxfield, Archidekt, ManaBox…)"); if (l) { const { text } = await listFromBox(l); if (text.trim()) { await importDeckList(id, text); redraw(); } } }
  else if (k === "dup") { const n = Store.save("decks", { ...d, id: undefined, name: d.name + " (copy)" }); for (const c of cs) Store.save("deck_cards", { ...c, id: undefined, deck_id: n.id }); go("deck", n.id); }
  else if (k === "buy") buyMissing(id);
  else if (k === "del") { if (await confirmBox(`Delete ${d.name}?`, d.box_id ? "The deck list is deleted. Cards tagged in its deck box go back where they came from." : "The deck list is deleted. Your collection isn't touched.", "Delete")) {
    for (const i of Store.rows("items").filter(i => d.box_id && i.folder_id === d.box_id)) moveQty(i, i.qty, i.prev_folder_id && Store.get("folders", i.prev_folder_id) ? i.prev_folder_id : null);
    if (d.box_id) Store.remove("folders", d.box_id); cs.forEach(c => Store.remove("deck_cards", c.id)); Store.remove("decks", id); back(); } }
}
function buyMissing(id) {
  const rows = deckCards(id).filter(c => c.board !== "maybe").map(c => ({ qty: c.qty - lineOwn(Store.get("decks", id), c), name: c.name })).filter(r => r.qty);
  if (!rows.length) return toast("You own everything!");
  buyCards(rows, `Buy ${rows.reduce((t, r) => t + r.qty, 0)} missing cards`);
}
/** Stores that take a whole card list. url(lines) opens the store with the list filled in where the store supports a
    link for it; the list is also copied, so a store that doesn't fill it in just needs a paste. */
const SELLERS = [
  { id: "tcg", name: "TCGplayer", note: "list fills in", sets: true, how: "Check the list, then tap Add to Cart.",
    url: ls => `https://www.tcgplayer.com/massentry?productline=Magic&c=${encodeURIComponent(ls.join("||"))}` },
  { id: "ck", name: "Card Kingdom", note: "list fills in", how: "Tap Search, then add the cards to your cart.",
    url: ls => `https://www.cardkingdom.com/builder?c=${encodeURIComponent(ls.join("\n"))}` },
  { id: "mp", name: "Mana Pool", note: "paste", how: "Paste the list (it's copied) and tap Search.", url: () => "https://manapool.com/add-deck" },
  { id: "scg", name: "Star City Games", note: "paste", how: "Paste the list (it's copied) into the Deck Builder.", url: () => "https://starcitygames.com/shop/deck-builder/" },
  { id: "csi", name: "CoolStuffInc", note: "paste", how: "Paste the list (it's copied) into the Deck Builder.", url: () => "https://www.coolstuffinc.com/main_deckBuilder.php" },
  { id: "cm", name: "Cardmarket (Europe)", note: "paste", how: "Wants → new list → Add deck list → paste (it's copied).", url: () => "https://www.cardmarket.com/en/Magic/Wants" },
  { id: "f2f", name: "Face to Face (Canada)", note: "paste", how: "Paste the list (it's copied) into the Deck Builder.", url: () => "https://facetofacegames.com/pages/deck-builder" },
  { id: "copy", name: "Just copy the list", how: "Copied: paste it anywhere." },
];
async function buyCards(rows, title = "Buy cards") {
  let last = ""; try { last = localStorage.getItem("buySeller") || ""; } catch (e) {}
  const list = [...SELLERS].sort((a, b) => (b.id === last) - (a.id === last));
  const k = await menu(title, list.map(x => [x.id, x.url ? "cart" : "copy", `${x.name}${x.note ? ` <small class="muted">· ${x.note}</small>` : ""}${x.id === last ? ` <small class="muted">· last used</small>` : ""}`])); if (!k) return;
  const sel = SELLERS.find(x => x.id === k); try { localStorage.setItem("buySeller", k); } catch (e) {}
  const lines = rows.map(r => `${r.qty} ${r.name.split(" // ")[0]}${sel.sets && r.set ? ` [${r.set.toUpperCase()}]` : ""}`);
  try { await navigator.clipboard?.writeText(lines.join("\n")); } catch (e) {}
  toast(`${sel.name}: ${sel.how}`, 6000);
  if (!sel.url) return;
  const url = sel.url(lines);
  if (PHONE) location.href = url;                                   // the phone app hands store links to the browser
  else window.open(url, "_blank", "noopener");
}

// ------------------------------------------------------------------------------------------------ stats
const CAT = { W: ["White", COLOR_HEX.W], U: ["Blue", COLOR_HEX.U], B: ["Black", COLOR_HEX.B], R: ["Red", COLOR_HEX.R], G: ["Green", COLOR_HEX.G], C: ["Colorless", COLOR_HEX.C], M: ["Multicolor", COLOR_HEX.M] };
function deckStatsTab(d, cs) {
  const main = cs.filter(c => c.board === "main" || c.board === "commander"), get = c => DV.cards.get(c.card_id);
  if (main.length && DV.cards.size < new Set(main.map(c => c.card_id)).size * 0.5) return `<div class="empty"><span class="spinner"></span></div>`;
  const nonland = main.filter(c => typeOf(c.type_line) !== "Land");
  const catOf = c => { if (DV.mvBy === "type") return typeOf(c.type_line); const x = (get(c)?.colors || "").replace(/[^WUBRG]/g, ""); return !x ? "C" : x.length > 1 ? "M" : x; };
  const cats = DV.mvBy === "type" ? TYPE_ORDER.filter(t => t !== "Land").concat("Other") : ["W", "U", "B", "R", "G", "C", "M"];
  const catColor = k => DV.mvBy === "type" ? TYPE_COLOR[k] : CAT[k][1], catName = k => DV.mvBy === "type" ? TYPE_PLURAL[k] : CAT[k][0];
  const cols = Array.from({ length: 8 }, () => ({})), totals = {};
  let mvSum = 0, nCards = 0;
  for (const c of nonland) { const mv = c.mana_value ?? get(c)?.manaValue ?? 0, b = Math.min(7, Math.floor(mv)), k = catOf(c); cols[b][k] = (cols[b][k] || 0) + c.qty; totals[k] = (totals[k] || 0) + c.qty; mvSum += mv * c.qty; nCards += c.qty; }
  const colTot = cols.map(o => Object.values(o).reduce((a, b) => a + b, 0)), max = Math.max(1, ...colTot);
  const mvCard = `<div class="card-s"><div class="t">Mana value</div>${legend(cats.map(k => ({ v: totals[k] || 0, c: catColor(k), label: catName(k) })))}
    <div class="sbars">${cols.map((o, i) => `<div class="col">${colTot[i] ? `<div class="v">${colTot[i]}</div>` : ""}<div class="stk" style="height:${colTot[i] / max * 190}px">${cats.filter(k => o[k]).map(k => `<div style="flex:${o[k]};background:${catColor(k)}"></div>`).join("")}</div><div class="x">${i === 7 ? "7+" : i}</div></div>`).join("")}</div>
    <div class="row center" style="margin-top:14px;gap:22px">${dropBtn(DV.mvBy === "type" ? "Type" : "Color", "DV.mvBy=DV.mvBy==='type'?'color':'type';redraw()", { cls: "dark" })}<div style="font-size:17px;line-height:1.5">Average <b>${nCards ? (mvSum / nCards).toFixed(2) : "0"}</b><br>Total <b>${Math.round(mvSum)}</b></div></div></div>`;
  // mana costs (pips) and mana production
  const pips = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }; let generic = 0;
  for (const c of nonland) { for (const m of (get(c)?.manaCost || "").matchAll(/\{([^}]+)\}/g)) { const s = m[1]; if (/^\d+$/.test(s)) generic += +s * c.qty; else for (const k of Object.keys(pips)) if (s.includes(k)) pips[k] += c.qty; } }
  const prod = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  for (const c of main) { const cd = get(c), t = cd?.oracleText || "", tl = c.type_line || ""; if (typeOf(tl) !== "Land" && !/\{T\}[^.]*: Add/.test(t)) continue;
    for (const k of Object.keys(prod)) if (new RegExp(`Add[^.]*\\{${k}\\}`).test(t) || (k === "W" && /Plains/.test(tl)) || (k === "U" && /Island/.test(tl)) || (k === "B" && /Swamp/.test(tl)) || (k === "R" && /Mountain/.test(tl)) || (k === "G" && /Forest/.test(tl)) || (/any color/.test(t) && k !== "C")) prod[k] += c.qty; }
  const pdata = o => Object.entries(o).map(([k, v]) => ({ v, c: CAT[k][1], label: CAT[k][0] }));
  const costData = pdata(pips).concat(DV.generic ? [{ v: generic, c: "#8a8a8a", label: "Generic" }] : []);
  const costCard = `<div class="card-s"><div class="t">Mana costs</div>${legend(costData)}<div class="center row">${pie(costData)}</div><div class="togrow center" style="justify-content:center;gap:16px;font-weight:500">Generic mana ${sw(DV.generic, "DV.generic=!DV.generic;redraw()")}</div></div>`;
  const prodCard = `<div class="card-s"><div class="t">Mana production</div>${legend(pdata(prod))}<div class="center row">${pie(pdata(prod))}</div></div>`;
  // card types
  const types = {}; for (const c of main) { const t = typeOf(c.type_line); types[t] = (types[t] || 0) + c.qty; }
  const tdata = Object.entries(types).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ v, c: TYPE_COLOR[k], label: TYPE_PLURAL[k] }));
  const typeCard = `<div class="card-s"><div class="t">Card types</div>${legend(tdata)}<div class="center row">${pie(tdata, { labels: true })}</div></div>`;
  // subtypes
  const subs = {}; let subN = 0;
  for (const c of main.filter(c => DV.subT === "All" || typeOf(c.type_line) === DV.subT)) { const st = (c.type_line || "").split(" // ")[0].split(" — ")[1]; if (!st) continue; subN += c.qty; for (const w of st.split(/\s+/).filter(Boolean)) subs[w] = (subs[w] || 0) + c.qty; }
  const sl = Object.entries(subs).sort((a, b) => b[1] - a[1]), top = DV.subMore ? sl : sl.slice(0, 5), other = DV.subMore ? 0 : sl.slice(5).reduce((t, [, v]) => t + v, 0);
  const smax = Math.max(1, ...top.map(x => x[1]), other);
  const hb = (n, v) => `<div class="hbar"><div class="row"><b style="font-weight:400">${esc(n)}</b><div>${v} <span>(${subN ? (v / subN * 100).toFixed(v / subN < 0.1 ? 1 : 0) : 0}%)</span></div></div><div class="tr"><div style="width:${v / smax * 100}%"></div></div></div>`;
  const subCard = `<div class="card-s"><div class="t">Subtypes</div>${top.map(([n, v]) => hb(n, v)).join("")}${other ? hb("Other", other) : ""}${!sl.length ? `<div class="muted center" style="text-align:center">No subtypes</div>` : ""}
    <div class="row center" style="margin-top:10px;gap:20px">${dropBtn(DV.subT === "All" ? "All types" : TYPE_PLURAL[DV.subT], "deckSubT()", { cls: "dark" })}${sl.length > 5 ? `<button class="btn text" onclick="DV.subMore=!DV.subMore;redraw()">${icon("unfold")} ${DV.subMore ? "Less" : "More"}</button>` : ""}</div></div>`;
  // tokens
  const need = new Map();
  for (const c of cs.filter(c => c.board !== "maybe")) for (const t of get(c)?.tokens || []) { const e = need.get(t.name) || { id: t.id, by: [] }; e.by.push(c.name); need.set(t.name, e); }
  const own = n => Store.rows("items").filter(i => (i.type_line || "").includes("Token") && i.name.split(" // ").some(x => x.trim() === n)).reduce((t, i) => t + i.qty, 0);
  const tokCard = `<div class="card-s"><div class="t">Tokens</div>${need.size ? [...need.entries()].sort().map(([n, e]) => `<div class="tok" onclick="go('card','${e.id}')"><div class="thumb" style="background-image:url('${cardImg(e.id)}')"></div>
      <div class="grow"><div class="n">${esc(n)} ${own(n) ? `<span class="tag teal">own ${own(n)}</span>` : ""}</div><div class="g">Generated by:</div><div>${[...new Set(e.by)].map(esc).join(", ")}</div></div></div>`).join("") : `<div class="muted" style="text-align:center">This deck doesn't make any tokens.</div>`}</div>`;
  return `<div style="margin-top:12px">${mvCard}${costCard}${prodCard}${typeCard}${subCard}${tokCard}</div>`;
}
async function deckSubT() { const v = await pick("Subtypes of", [["All", "All types"], ...TYPE_ORDER.map(t => [t, TYPE_PLURAL[t]])], DV.subT); if (v) { DV.subT = v; DV.subMore = false; redraw(); } }

// ------------------------------------------------------------------------------------------------ info
function deckInfoTab(d, cs) {
  const main = cs.filter(c => c.board === "main" || c.board === "commander"), get = c => DV.cards.get(c.card_id), counted = cs.filter(c => c.board !== "maybe");
  const gc = main.filter(c => get(c)?.gameChanger);
  const sum = f => counted.reduce((t, c) => t + (f(get(c)) || 0) * c.qty, 0);
  const market = counted.reduce((t, c) => t + (rowPrice(c) || 0) * c.qty, 0), foil = sum(cd => cd?.prices?.usd_foil ?? Cards.price(cd)), eur = sum(cd => cd?.prices?.eur);
  const rows = counted.map(c => ({ c, own: lineOwn(d, c) })), miss = rows.filter(r => r.own < r.c.qty), missCost = miss.reduce((t, r) => t + (rowPrice(r.c) || 0) * (r.c.qty - r.own), 0);
  const isCmd = ["commander", "brawl", "oathbreaker"].includes(d.format);
  const tracked = counted.filter(c => !isBasic(c)), inBox = tracked.reduce((t, c) => t + Math.min(c.qty, cardStatus(d, c).mine), 0), need = tracked.reduce((t, c) => t + c.qty, 0);
  return `<div style="margin-top:12px">
    ${legalityCard(d)}
    <div class="card-s"><div class="togrow" style="margin:0"><span>${d.built ? "Built" : "Not built (idea / list)"}<br><small>${d.built ? `${inBox} of ${need} cards tagged in its deck box` : inBox ? `${inBox} of ${need} cards already set aside for it` : "Cards stay in your binders"}</small></span>${sw(d.built, `deckBuiltToggle('${d.id}')`)}</div></div>
    ${(r => r ? `<div class="card-s" onclick="go('games')" style="cursor:pointer"><div class="row"><div class="grow"><div class="t" style="margin:0">Record</div><div class="muted small">from the life counter</div></div><b style="font-size:22px">${r.w}–${r.g - r.w}</b><span class="muted" style="margin-left:10px">${pct(r)}</span></div></div>` : "")(deckRecord(d.id))}
    ${isCmd ? bracketCard(d, cs) + powerCard(d, cs) : ""}
    ${tokensCard(cs)}
    <div class="card-s"><div class="t">Total value <small>(${counted.reduce((t, c) => t + c.qty, 0)} cards)</small></div>
      <div class="vtri"><div><div class="k" style="color:var(--blue)">MARKET</div><div class="v">${moneyK(market)}</div></div><div><div class="k warn">ALL FOIL</div><div class="v">${moneyK(foil)}</div></div><div><div class="k" style="color:var(--green)">CARDMARKET</div><div class="v">${eur ? "€" + Math.round(eur).toLocaleString() : "–"}</div></div></div>
      <div class="row center" style="margin-top:16px;gap:10px"><div style="text-align:center"><div class="muted small">You own</div><b style="font-size:20px">${rows.length - miss.length} / ${rows.length}</b></div><div style="text-align:center;margin-left:20px"><div class="muted small">To finish it</div><b style="font-size:20px">${moneyK(missCost)}</b></div></div>
      ${miss.length ? `<div class="row center" style="margin-top:14px;gap:10px"><button class="btn tonal" onclick="buyMissing('${d.id}')">${icon("cart")} Buy missing</button><button class="btn outline" onclick="wishAllMissing('${d.id}')">${icon("wish")} Wishlist missing</button></div>
      <div class="row center" style="margin-top:10px"><button class="btn outline" onclick="deckToCollection('${d.id}')">${icon("libadd")} I have these: add to my collection</button></div>` : ""}</div>
    <div class="card-s"><div class="t" style="position:relative">Notes <button class="ib" style="position:absolute;right:-6px;top:-8px" onclick="deckNotes('${d.id}')" title="Edit the notes">${icon("edit")}</button></div><div style="white-space:pre-wrap;font-size:16px">${d.description ? esc(d.description) : `<span class="muted">Strategy, win conditions, combos to remember…</span>`}</div></div>
    ${miss.length ? `<div class="card-s"><div class="t">Missing</div><div class="divs">${miss.map(r => `<div class="row" style="padding:6px 0"><div class="grow">${r.c.qty - r.own}× ${esc(r.c.name)}</div><div class="muted">${money(rowPrice(r.c))}</div><button class="ib" onclick="wishMissing('${r.c.id}',${r.c.qty - r.own})" title="Add to my wishlist">${icon("wish", "s")}</button></div>`).join("")}</div></div>` : ""}
    </div>`;
}
async function deckNotes(id) { const d = Store.get("decks", id); const t = await askLong("Notes", d.description || ""); if (t != null) { Store.save("decks", { ...d, description: t }); redraw(); } }

/** Paste-in from ManaBox, Moxfield, Arena, MTGO, Archidekt: "4 Lightning Bolt (M11) 146 *F* #Removal".
    Section headers in any style ([COMMANDER], "Commander (1)", "SIDEBOARD:", "// Maybeboard", Arena's Commander/Deck),
    SB: lines and *CMDR*. Tags (#Ramp, #!Staple) are kept on the card. If nothing is marked as the commander, a
    legendary creature (or "can be your commander") that sits on its own at the top or bottom of the list, or in the
    sideboard, becomes the commander. */
const DECK_HEADS = { commander: "commander", commanders: "commander", "command zone": "commander", deck: "main", main: "main", mainboard: "main", "main deck": "main",
  companion: "side", sideboard: "side", side: "side", maybeboard: "maybe", maybe: "maybe", considering: "maybe", tokens: "tokens", token: "tokens" };
const TYPE_HEADS = /^(creatures?|planeswalkers?|artifacts?|enchantments?|instants?|sorcer(y|ies)|lands?|battles?|other|spells?|nonland|kindred|tribal)$/;
const importCanLead = c => !!c && ((/Legendary/.test(c.typeLine || "") && /Creature/.test(c.typeLine || "")) || /can be your commander/i.test(c.oracleText || "") || /Background/.test(c.typeLine || ""));
async function importDeckList(deckId, text, opts = {}) {
  const o = { side: true, maybe: true, tags: true, prints: true, ...opts };
  let board = "main", block = 0, marked = false; const lines = [];
  for (let raw of text.split(/\r?\n/)) {
    let s = raw.trim();
    if (!s) { if (lines.length && lines[lines.length - 1].block === block) block++; continue; }
    const head = s.replace(/^\/\/\s*|^#+\s*/, "").replace(/[\[\]:()]/g, " ").replace(/\s\d+\s*$/, "").replace(/\s+/g, " ").trim().toLowerCase();
    const isHead = !/^\d+x?\s/.test(s) && (DECK_HEADS[head] || TYPE_HEADS.test(head) || s.startsWith("//") || /^\[.*\]$/.test(s));
    if (isHead) { board = DECK_HEADS[head] || (TYPE_HEADS.test(head) ? "main" : board); if (board === "commander") marked = true; block++; continue; }
    if (/^(name|about|description)\b/i.test(s) && !/^\d/.test(s)) continue;
    let b = board; if (/^SB:\s*/i.test(s)) { b = "side"; s = s.replace(/^SB:\s*/i, ""); }
    if (/\*CMDR\*/i.test(s)) { b = "commander"; marked = true; s = s.replace(/\*CMDR\*/i, ""); }
    const foil = /\*F\*/i.test(s) ? "foil" : /\*E\*/i.test(s) ? "etched" : null;
    const tags = [...s.matchAll(/#!?([^#]+?)(?=\s+#|\s*$)/g)].map(m => m[1].trim()).filter(Boolean);
    s = s.replace(/\s#.*$/, "").replace(/\*[A-Z]+\*/gi, "").replace(/\s\^[^^]*\^/g, "").trim();
    const m = s.match(/^(\d+)x?\s+(.+?)(?:\s+[(\[]([A-Za-z0-9]{2,6})[)\]]\s*([\w★\-]+)?)?\s*$/) || ["", "1", s];
    lines.push({ qty: +m[1] || 1, name: m[2].trim(), set: m[3], num: m[4], board: b, block, tags, foil });
  }
  for (const l of lines) { if (l.board === "tokens") l.board = "maybe"; if (!o.prints) l.set = l.num = undefined; if (!o.tags) l.tags = []; }
  const missed = await importResolve(lines);
  const d = Store.get("decks", deckId), cmdFmt = !d || CMD_FMTS.includes(d.format);
  const found = lines.filter(l => l.c);
  if (cmdFmt && !marked && !found.some(l => l.board === "commander") && !deckCards(deckId).some(x => x.board === "commander")) {
    // where lists put the commander when they don't label it: the sideboard (MTGO), or a block of 1–2 cards on its own
    const blocks = [...new Set(found.map(l => l.block))], inBlock = k => found.filter(l => l.block === k);
    const side = found.filter(l => l.board === "side");
    const tries = [side, inBlock(blocks[blocks.length - 1]), inBlock(blocks[0])];
    const lead = tries.find(g => g.length >= 1 && g.length <= 2 && g.length < found.length && g.every(l => l.qty === 1 && importCanLead(l.c)));
    if (lead) lead.forEach(l => l.board = "commander");
  }
  // left-out boards go after the commander check (MTGO lists keep the commander in the sideboard)
  for (let i = found.length - 1; i >= 0; i--) if ((found[i].board === "side" && !o.side) || (found[i].board === "maybe" && !o.maybe)) found.splice(i, 1);
  // foil when the list says so (and the card it found comes that way); a list that names printings keeps each on its own line
  const lineFin = l => l.foil && l.c.finishes?.includes(l.foil) ? l.foil : l.foil && l.c.finishes?.includes("foil") ? "foil" : l.set && l.num ? quickFinish(l.c) : null;
  let n = 0;
  for (const l of found) {
    const row = deckAdd(deckId, l.c, l.qty, l.board, lineFin(l)); n += l.qty;
    l.tags = l.tags.filter(t => !/^(commander|commanders|maybeboard|sideboard)$/i.test(t));
    if (l.tags.length && row) Store.save("deck_cards", { ...row, category: [...new Set([...(row.category || "").split(",").filter(Boolean), ...l.tags])].join(",") });
  }
  const cmd = found.filter(l => l.board === "commander").map(l => l.c.name);
  if (cmd.length && d && /^(Imported deck|New deck)$/.test(d.name || "")) Store.save("decks", { ...Store.get("decks", deckId), name: cmd.map(x => x.split(",")[0]).join(" & ") });
  toast(`${cmd.length ? `Commander: ${cmd.join(" & ")}. ` : cmdFmt ? "No commander found: tap a card → Move to Commander. " : ""}${missed.length ? `Couldn't find: ${missed.slice(0, 5).join(", ")}${missed.length > 5 ? "…" : ""}` : `${n} cards added.`}`, 6000);
  return { commander: cmd, missed };
}

/** Find each line's card. Online: Scryfall's collection lookup, 75 at a time (one request instead of one per card), with
    the set + number printing when the list gives one and its name matches; name-only lines get the standard printing. */
async function importResolve(lines) {
  const front = x => (x || "").split(" // ")[0].trim().toLowerCase(), wait = ms => new Promise(r => setTimeout(r, ms));
  const same = (c, l) => c && (front(c.name) === front(l.name) || c.name.toLowerCase() === l.name.toLowerCase());
  if (Cards.offline()) {
    for (const l of lines) {
      let c = l.set && l.num ? await Cards.printingAt(l.set, l.num).catch(() => null) : null; if (!same(c, l)) c = null;
      if (!c) { c = await Cards.named(l.name).catch(() => null); if (c) c = await Cards.standard(c); }
      if (c) l.c = c;
    }
  } else {
    const ask = async (ids) => { const out = [];
      for (let i = 0; i < ids.length; i += 75) {
        const r = await Cards.api("/cards/collection", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifiers: ids.slice(i, i + 75) }) }).catch(() => null);
        out.push(...(r?.data || []).map(x => Cards.fromScryfall(x))); await wait(120); }
      return out; };
    const printed = lines.filter(l => l.set && l.num);
    const got = await ask(printed.map(l => ({ set: l.set.toLowerCase(), collector_number: String(l.num).replace(/^0+/, "") })));
    for (const l of printed) { const c = got.find(c => c.setCode === l.set.toUpperCase() && String(c.number).replace(/^0+/, "") === String(l.num).replace(/^0+/, "")); if (same(c, l)) l.c = c; }
    const rest = lines.filter(l => !l.c), names = [...new Set(rest.map(l => l.name))];
    const byName = await ask(names.map(name => ({ name })));
    let k = 0;
    for (const l of rest) {
      const c = byName.find(c => c.name.toLowerCase() === l.name.toLowerCase()) || byName.find(c => same(c, l)); if (!c) continue;
      if (++k % 8 === 0) toast(`Picking printings… ${k}/${rest.length}`);
      l.c = await Cards.standard(c).catch(() => c) || c; await wait(90);
    }
    // anything the exact lookup missed (typos, old names): one fuzzy try each
    for (const l of lines.filter(l => !l.c)) { const c = await Cards.named(l.name).catch(() => null); if (c) l.c = await Cards.standard(c).catch(() => c) || c; await wait(110); }
  }
  return lines.filter(l => !l.c).map(l => l.name);
}

function askLong(title, value = "") {
  return new Promise(ok => sheet(`<div class="shead" style="margin:-14px -18px 14px">${esc(title)}</div><textarea id="al" rows="12">${esc(value)}</textarea><div class="row" style="margin-top:12px;justify-content:flex-end"><button class="btn text" data-a="0">Cancel</button><button class="btn primary" data-a="1">OK</button></div>`,
    e => { const b = e.target.closest("[data-a]"); if (!b) return; const v = $("#al").value; closeSheet(); ok(b.dataset.a === "1" ? v : null); }));
}

async function wishMissing(dcId, n) { const dc = Store.get("deck_cards", dcId); const c = await Cards.get(dc.card_id); if (c) { addCopies(c, { qty: n, finish: rowFin(dc, c), folder_id: wishFolder() }); toast(`Wishlisted ${c.name}`); } }
async function wishAllMissing(deckId) {
  const f = wishFolder(); let n = 0;
  for (const dc of deckCards(deckId).filter(c => c.board !== "maybe")) { const miss = dc.qty - lineOwn(Store.get("decks", deckId), dc); if (miss > 0) { const c = DV.cards.get(dc.card_id) || await Cards.get(dc.card_id); if (c) { addCopies(c, { qty: miss, finish: rowFin(dc, c), folder_id: f }); n++; } } }
  toast(`Added ${n} cards to your wishlist.`);
}

// ------------------------------------------------------------------------------------------------ built decks, deck boxes, where each card is
const BASICS = /^(Plains|Island|Swamp|Mountain|Forest|Wastes|Snow-Covered (Plains|Island|Swamp|Mountain|Forest))$/;
const isBasic = c => BASICS.test(c.name) || /Basic Land/.test(c.type_line || "");
const boxDeck = fid => fid && Store.rows("decks").find(d => d.box_id === fid);
function deckBox(d) {
  let f = d.box_id && Store.get("folders", d.box_id);
  if (!f) { f = Store.save("folders", { name: d.name, kind: "deckbox", note: "Deck box" }); Store.save("decks", { ...Store.get("decks", d.id), box_id: f.id }); }
  else if (f.name !== d.name) f = Store.save("folders", { ...f, name: d.name });
  return f;
}
/** Where your copies of a card are: [{fid, label, qty, deck}] (deck = the deck whose box holds them). */
function whereIs(name) {
  const m = new Map();
  for (const i of Store.byName(name)) { if (isWish(i)) continue; const k = i.folder_id && Store.get("folders", i.folder_id) ? i.folder_id : "";
    const e = m.get(k) || m.set(k, { fid: k, qty: 0, deck: boxDeck(k), label: k ? folderName(k) : "Not in a binder" }).get(k); e.qty += i.qty; }
  return [...m.values()].sort((a, b) => (!!a.deck - !!b.deck) || b.qty - a.qty);
}
/** A card on several lines of a deck (two printings, or main and sideboard) shares the copies you own: each line gets its
    own printing and finish first, then whatever is left, from this deck's box, then free ones, then other decks. The
    same shape as cardStatus, or null for a card on one line. skip(item): lines that don't count as owned. */
function ownShare(d, c, skip) {
  if (!d || c.board === "maybe") return null;
  const order = { commander: 0, main: 1, side: 2 }, lines = deckCards(d.id).filter(x => x.name === c.name && x.board !== "maybe"); if (lines.length < 2) return null;
  lines.sort((a, b) => order[a.board] - order[b.board] || (a.id < b.id ? -1 : 1));
  const pool = Store.byName(c.name).filter(i => !skip(i)).map(i => { const fid = i.folder_id && Store.get("folders", i.folder_id) ? i.folder_id : "", deck = boxDeck(fid) || null;
    return { i, fid, deck, left: i.qty, at: d.box_id && fid === d.box_id ? 0 : deck ? 2 : 1 }; }).sort((a, b) => a.at - b.at);
  const got = new Map(lines.map(l => [l.id, { need: l.qty, by: [0, 0, 0], free: new Map(), other: new Map() }]));
  for (const exact of [true, false]) for (const l of lines) { const g = got.get(l.id), fin = rowFin(l, DV.cards?.get(l.card_id));
    for (const p of pool) { const n = Math.min(g.need, p.left); if (!n || (exact && (p.i.card_id !== l.card_id || p.i.finish !== fin))) continue;
      g.need -= n; p.left -= n; g.by[p.at] += n;
      if (p.at) { const m = p.at === 1 ? g.free : g.other, e = m.get(p.fid) || m.set(p.fid, { fid: p.fid, qty: 0, deck: p.deck, label: p.fid ? folderName(p.fid) : "Not in a binder" }).get(p.fid); e.qty += n; } } }
  const g = got.get(c.id); return g ? { mine: g.by[0], freeN: g.by[1], otherN: g.by[2], free: [...g.free.values()], other: [...g.other.values()], need: c.qty } : null;
}
/** How many copies of a deck line you own, up to the number it needs. */
function lineOwn(d, c) { const s = ownShare(d, c, isWant); return Math.min(c.qty, s ? s.mine + s.freeN + s.otherN : ownedCount(c.name)); }
/** For one card of a deck: how many are in this deck's box, free elsewhere, and in other decks. */
function cardStatus(d, c) {
  const split = ownShare(d, c, isWish); if (split) return split;
  const w = whereIs(c.name), mine = w.filter(x => d.box_id && x.fid === d.box_id).reduce((t, x) => t + x.qty, 0);
  const free = w.filter(x => !x.deck), other = w.filter(x => x.deck && x.deck.id !== d.id);
  return { mine, free, freeN: free.reduce((t, x) => t + x.qty, 0), other, otherN: other.reduce((t, x) => t + x.qty, 0), need: c.qty };
}
/** Move qty copies of a collection line into another folder (splitting the line), remembering where they came from. */
function moveQty(item, qty, to) {
  if (qty <= 0) return;
  if (qty >= item.qty) { Store.save("items", { ...item, folder_id: to || null, prev_folder_id: item.folder_id || null }); return; }
  Store.save("items", { ...item, qty: item.qty - qty });
  const { id, ...rest } = item; Store.save("items", { ...rest, qty, folder_id: to || null, prev_folder_id: item.folder_id || null });
}
/** Tag copies of a deck line's card into a folder: its own printing and finish first, then the cheapest. */
function takeCopies(row, qty, to, fromFilter) {
  let left = qty; const name = row.name, fin = rowFin(row, DV.cards?.get(row.card_id)), off = i => i.card_id !== row.card_id ? 2 : i.finish !== fin ? 1 : 0;
  const its = Store.byName(name).filter(i => !isWish(i) && fromFilter(i)).sort((a, b) => off(a) - off(b) || isSpecial(a) - isSpecial(b) || (a.price || 0) - (b.price || 0));
  for (const i of its) { if (left <= 0) break; const n = Math.min(left, i.qty); moveQty(i, n, to); left -= n; }
  return qty - left;
}
/** Build: pull the deck's cards out of your binders into its deck box. Shows the plan first. */
async function deckBuild(id) {
  const d = Store.get("decks", id); if (!d) return;
  const cs = deckCards(id).filter(c => c.board !== "maybe" && c.board !== "side" && !isBasic(c));
  const plan = cs.map(c => { const s = cardStatus(d, c), short = Math.max(0, c.qty - s.mine); const fromFree = Math.min(short, s.freeN); return { c, s, fromFree, short: short - fromFree }; });
  const take = new Set();
  const body = () => { const fromB = plan.filter(p => p.fromFree), inOther = plan.filter(p => p.short && p.s.otherN), miss = plan.filter(p => p.short && !p.s.otherN);
    return `<div class="shead" style="margin:-14px -18px 10px">Build ${esc(d.name)}</div>
    <p class="muted" style="margin-top:0">These cards get tagged as being in the <b>${esc(d.name)}</b> deck box. Basic lands aren't tracked.</p>
    ${fromB.length ? `<div class="hd">From your binders (${fromB.reduce((t, p) => t + p.fromFree, 0)})</div><div class="divs">${fromB.map(p => `<div class="row small" style="padding:4px 0"><div class="grow">${p.fromFree}× ${esc(p.c.name)}</div><span class="muted">${p.s.free.map(x => esc(x.label)).join(", ")}</span></div>`).join("")}</div>` : ""}
    ${inOther.length ? `<div class="hd warn">Already in another deck</div><p class="muted small" style="margin:0 0 6px">Tick the ones you're taking out of that deck for this one.</p><div class="divs">${inOther.map((p, k) => `<label class="row" style="padding:6px 0"><button class="cb ${take.has(k) ? "on" : ""}" data-t="${k}" title="Take it out of that deck for this one"></button><div class="grow">${p.short}× ${esc(p.c.name)}</div><span class="muted small">in ${p.s.other.map(x => esc(x.deck.name)).join(", ")}</span></label>`).join("")}</div>` : ""}
    ${miss.length ? `<div class="hd bad">Missing (${miss.reduce((t, p) => t + p.short, 0)})</div><div class="divs">${miss.map(p => `<div class="small" style="padding:3px 0">${p.short}× ${esc(p.c.name)}</div>`).join("")}</div><button class="btn text small" data-w="1">${icon("wish", "s")} Add the missing ones to my wishlist</button>` : ""}
    ${!plan.length ? `<p class="muted">No cards to tag yet.</p>` : ""}
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn text" data-x="1">Cancel</button><button class="btn primary" data-go="1">${icon("check")} Mark as built</button></div>`; };
  const inOther = () => plan.filter(p => p.short && p.s.otherN);
  const sh = sheet(body(), async e => {
    const t = e.target.closest("[data-t],[data-x],[data-go],[data-w]"); if (!t) return;
    if (t.dataset.x) return closeSheet();
    if (t.dataset.t) { const k = +t.dataset.t; take.has(k) ? take.delete(k) : take.add(k); }
    else if (t.dataset.w) { await wishAllMissing(id); }
    else if (t.dataset.go) {
      closeSheet(); const box = deckBox(Store.get("decks", id)); let n = 0;
      for (const p of plan) if (p.fromFree) n += takeCopies(p.c, p.fromFree, box.id, i => !boxDeck(i.folder_id));
      inOther().forEach((p, k) => { if (take.has(k)) n += takeCopies(p.c, p.short, box.id, i => { const bd = boxDeck(i.folder_id); return bd && bd.id !== id; }); });
      Store.save("decks", { ...Store.get("decks", id), built: true }); toast(`Built: ${n} cards tagged in the ${box.name} deck box.`); return redraw();
    }
    sh.querySelector(".box").innerHTML = body();
  });
}
/** Take apart: optionally re-tag where the cards go: first into other decks being built, then binders. */
async function deckUnbuild(id) {
  const d = Store.get("decks", id); if (!d) return;
  const retag = await pick(`Take apart ${d.name}`, [["yes", "Yes, tell me where the cards go now"], ["no", "No, they stay tagged in the deck box"]], "");
  if (!retag) return;
  if (retag === "no") { Store.save("decks", { ...d, built: false }); toast("Marked as not built. The deck list is kept."); return redraw(); }
  const inBox = Store.rows("items").filter(i => d.box_id && i.folder_id === d.box_id);
  const basics = inBox.filter(isBasic), cards = inBox.filter(i => !isBasic(i));
  // other decks still being built that use these cards
  const others = Store.rows("decks").filter(x => x.id !== id && !x.built);
  const wants = new Map(); // item.id -> [{deck, need}]
  for (const i of cards) for (const o of others) { const need = deckCards(o.id).filter(c => c.name === i.name && c.board !== "maybe").reduce((t, c) => t + Math.max(0, c.qty - cardStatus(o, c).mine), 0); if (need > 0) (wants.get(i.id) || wants.set(i.id, []).get(i.id)).push({ deck: o, need }); }
  const st = { to: {}, rest: "back", per: {} }; // to[item.id] = deckId
  const dests = folders().filter(f => ["binder", "box", "trade"].includes(f.kind));
  const opt = (v, cur) => `<option value="back" ${cur === "back" ? "selected" : ""}>Where it came from</option><option value="" ${cur === "" ? "selected" : ""}>Not in a binder</option>${dests.map(f => `<option value="${f.id}" ${cur === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}`;
  const body = () => { const moving = cards.filter(i => wants.has(i.id)), rest = cards.filter(i => !st.to[i.id]);
    return `<div class="shead" style="margin:-14px -18px 10px">Take apart ${esc(d.name)}</div>
    ${moving.length ? `<div class="hd">Move to decks you're building?</div><div class="divs">${moving.map(i => `<div class="row" style="padding:5px 0;gap:8px"><div class="grow">${i.qty}× ${esc(i.name)}</div><select data-mv="${i.id}" style="width:auto;padding:8px;font-size:15px"><option value="">Don't move</option>${wants.get(i.id).map(w => `<option value="${w.deck.id}" ${st.to[i.id] === w.deck.id ? "selected" : ""}>→ ${esc(w.deck.name)} (needs ${w.need})</option>`).join("")}</select></div>`).join("")}</div>` : ""}
    <div class="hd">Where does the rest go?</div><select data-rest="1">${opt("", st.rest)}</select>
    ${rest.length ? `<details style="margin-top:8px"><summary class="muted">Pick per card (${rest.length})</summary><div class="divs">${rest.map(i => `<div class="row" style="padding:4px 0;gap:8px"><div class="grow small">${i.qty}× ${esc(i.name)}${i.prev_folder_id && Store.get("folders", i.prev_folder_id) ? ` <span class="muted">(from ${esc(folderName(i.prev_folder_id))})</span>` : ""}</div><select data-per="${i.id}" style="width:auto;padding:6px;font-size:14px">${opt("", st.per[i.id] ?? st.rest)}</select></div>`).join("")}</div></details>` : ""}
    ${basics.length ? `<p class="muted small">${basics.reduce((t, i) => t + i.qty, 0)} basic lands go back where they came from.</p>` : ""}
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn text" data-x="1">Cancel</button><button class="btn primary" data-go="1">${icon("check")} Take apart</button></div>`; };
  const sh = sheet(body(), e => {
    const t = e.target.closest("[data-x],[data-go]"); if (!t) return;
    if (t.dataset.x) return closeSheet();
    closeSheet(); let moved = 0;
    for (const i of cards) {
      if (st.to[i.id]) { const o = Store.get("decks", st.to[i.id]); const need = (wants.get(i.id) || []).find(w => w.deck.id === o.id)?.need || i.qty; moveQty(i, Math.min(need, i.qty), deckBox(o).id); moved++;
        const left = Store.get("items", i.id); if (left && left.folder_id === d.box_id) { const dest = st.per[i.id] ?? st.rest; moveQty(left, left.qty, dest === "back" ? (left.prev_folder_id && Store.get("folders", left.prev_folder_id) ? left.prev_folder_id : null) : dest); } continue; }
      const dest = st.per[i.id] ?? st.rest; moveQty(i, i.qty, dest === "back" ? (i.prev_folder_id && Store.get("folders", i.prev_folder_id) ? i.prev_folder_id : null) : dest);
    }
    for (const i of basics) moveQty(i, i.qty, i.prev_folder_id && Store.get("folders", i.prev_folder_id) ? i.prev_folder_id : null);
    Store.save("decks", { ...Store.get("decks", id), built: false });
    toast(`${d.name} taken apart.${moved ? ` ${moved} cards moved to other decks.` : ""}`); redraw();
  });
  sh.addEventListener("change", e => { const el = e.target; if (el.dataset.mv) st.to[el.dataset.mv] = el.value; else if (el.dataset.rest) st.rest = el.value; else if (el.dataset.per) st.per[el.dataset.per] = el.value; if (el.dataset.mv) sh.querySelector(".box").innerHTML = body(); });
}
function deckBuiltToggle(id) { const d = Store.get("decks", id); return d.built ? deckUnbuild(id) : deckBuild(id); }
/** Short "where is it" text for a deck line. */
function whereChip(d, c) {
  if (isBasic(c)) return "";
  const s = cardStatus(d, c);
  if (s.mine >= c.qty) return `<span class="ownchip ok" title="These copies are in this deck's box">${icon("decks", "s")} in deck box</span>`;
  if (s.mine + s.freeN >= c.qty) return `<span class="ownchip ok" title="${esc(s.free.map(x => x.label).join(", "))}">${icon("inbox", "s")} ${esc(s.free[0]?.label || "")}${s.free.length > 1 ? " +" : ""}</span>`;
  if (s.mine + s.freeN + s.otherN >= c.qty) return `<span class="ownchip" style="color:var(--gold)" title="Your copy is in another deck">${icon("decks", "s")} in ${esc(s.other[0].deck.name)}</span>`;
  const have = s.mine + s.freeN + s.otherN, any = ownedCount(c.name); if (!any) return "";       // the marker already says you don't own it
  return `<span class="ownchip" style="color:var(--red)" title="${have ? `You own ${have} of the ${c.qty} needed` : "Your copies are on this card's other lines in the deck"}">${have ? `${have}/${c.qty}` : icon("close", "s")} ${icon("inbox", "s")}</span>`;
}

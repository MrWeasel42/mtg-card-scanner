/* Library views: sign in, home, search, card page, collection, binders & lists, import / export, settings. */
"use strict";

// ------------------------------------------------------------------------------------------------ sign in
V.login = () => `<div style="max-width:420px;margin:30px auto;text-align:center">
    <img src="icon-512.png" style="width:150px;border-radius:24px" alt=""><h1 style="margin-top:14px">Schmidt TCG</h1>
    <p class="muted">Your collection, decks and binders on your phone, the web and the card sorter, all in sync.</p>
    <div class="panel" style="text-align:left"><label class="f"><span>Email</span><input id="lg_email" type="email" autocomplete="email"></label>
      <label class="f"><span>Password</span><input id="lg_pw" type="password" autocomplete="current-password"></label>
      <div class="row"><button class="btn primary grow" onclick="doLogin(false)">Sign in</button><button class="btn grow" onclick="doLogin(true)">Create account</button></div>
      <p id="lg_msg" class="small warn"></p></div></div>`;
async function doLogin(create) {
  const e = $("#lg_email").value.trim(), p = $("#lg_pw").value;
  if (!e || p.length < 6) return $("#lg_msg").textContent = "Enter your email and a password of at least 6 characters.";
  $("#lg_msg").textContent = "…";
  const err = create ? await Sync.signUp(e, p) : await Sync.signIn(e, p);
  $("#lg_msg").textContent = err || "";
  if (!err) go("home", null, false);
}

// ------------------------------------------------------------------------------------------------ home
V.home = () => {
  const items = Store.rows("items"), coll = items.filter(i => Store.get("folders", i.folder_id)?.kind !== "wishlist");
  const cards = coll.reduce((t, i) => t + i.qty, 0), value = coll.reduce((t, i) => t + (i.price || 0) * i.qty, 0);
  const tiles = PHONE ? [["scan", "📷", "Scan cards", "Add to collection, wishlist or a deck"], ["search", "🔍", "Search", "Any card, prices, rules text"],
    ["life", "❤", "Life counter", "2–6 players, commander damage"], ["rules", "📖", "Rules", "Search the rules, ask a question"],
    ["trade", "⇄", "Trade", "Compare values both sides"], ["decks", "🃏", "Decks", "Lists, curve, tokens"], ["folders", "🗂", "Binders & lists", "Wishlist, trade binder, boxes"],
    ["collection", "📚", "Collection", `${cards} cards`], ["settings", "⚙", "Settings", "Account, offline data"]]
    : [["collection", "📚", "Collection", `${cards} cards`], ["folders", "🗂", "Binders & lists", "Organize, wishlist, trade binder"], ["decks", "🃏", "Decks", "Build and edit"],
      ["search", "🔍", "Search", "Cards and prices"], ["import", "⇅", "Import / export", "ManaBox, Moxfield, CSV"], ["settings", "⚙", "Account", ""]];
  return `<div class="stats" style="margin-bottom:12px"><div class="stat"><div class="v">${cards.toLocaleString()}</div><div class="k">cards</div></div>
      <div class="stat"><div class="v">${money(value)}</div><div class="k">collection value</div></div><div class="stat"><div class="v">${Store.rows("decks").length}</div><div class="k">decks</div></div></div>
    ${PHONE && !Cards.offline() ? `<div class="panel"><b>Offline card data</b><p class="muted small">Download the card database (about 60 MB) so search, prices and scanning work with no signal at the LGS.</p><button class="btn primary" onclick="go('settings')">Set it up</button></div>` : ""}
    <div class="tiles">${tiles.map(([v, i, t, s]) => `<button class="tile" onclick="go('${v}')"><div class="i">${i}</div><div class="t">${t}</div><div class="s">${esc(s)}</div></button>`).join("")}</div>`;
};

// ------------------------------------------------------------------------------------------------ search
let SR = { q: "", res: null, busy: false, prints: false };
V.search = () => `<div class="row"><div class="grow">${sugBox("sq", "Card name, or t:dragon c:r mv<=4 s:mh3 o:draw…", "searchPick", SR.q)}</div><button class="btn primary" onclick="runSearch()">Go</button></div>
    <div class="row small muted" style="margin:6px 0 10px"><label><input type="checkbox" style="width:auto" ${SR.prints ? "checked" : ""} onchange="SR.prints=this.checked;runSearch()"> every printing</label>
      <span class="grow"></span>${Cards.offline() ? "offline card data" : "Scryfall"}</div>
    ${SR.busy ? `<div class="empty"><span class="spinner"></span></div>` : SR.res ? (SR.res.length ? `<div class="muted small" style="margin-bottom:8px">${SR.res.length} cards</div><div class="grid">${SR.res.map(c => cardTile(c)).join("")}</div>` : `<div class="empty">No cards match.</div>`)
      : `<div class="panel small muted">Tips: <b>t:</b>type, <b>c:</b>colors, <b>id:</b>commander colors, <b>mv</b>&lt;=3, <b>s:</b>set code, <b>r:</b>rarity, <b>o:</b>rules text, <b>f:</b>format, <b>is:gamechanger</b>.</div>`}`;
V.search.after = () => { const i = $("#sq"); i.addEventListener("keydown", e => { if (e.key === "Enter" && !i.parentElement.querySelector("[data-pick]")) runSearch(); }); };
function searchPick(name) { SR.q = name; Cards.named(name).then(c => c ? go("card", c.id) : runSearch()); }
async function runSearch() { SR.q = $("#sq")?.value.trim() ?? SR.q; if (!SR.q) return; SR.busy = true; redraw(); try { SR.res = await Cards.search(SR.q, { unique: !SR.prints }); } catch (e) { SR.res = []; toast(String(e.message)); } SR.busy = false; redraw(); }

// ------------------------------------------------------------------------------------------------ card page
let CP = { id: null, c: null, prints: null, rulings: null };
V.card = id => {
  if (CP.id !== id) { CP = { id, c: null }; Cards.get(id).then(c => { CP.c = c; redraw(); if (c) { Cards.printings(c.name).then(p => { CP.prints = p; redraw(); }); Cards.rulings(c).then(r => { CP.rulings = r; redraw(); }); } }); }
  const c = CP.c; if (!c) return `<div class="empty"><span class="spinner"></span></div>`;
  const own = Store.rows("items").filter(i => i.name === c.name);
  const ownN = own.filter(i => Store.get("folders", i.folder_id)?.kind !== "wishlist").reduce((t, i) => t + i.qty, 0);
  const inDecks = Store.rows("deck_cards").filter(d => d.name === c.name && Store.get("decks", d.deck_id));
  const fmts = ["standard", "pioneer", "modern", "legacy", "vintage", "commander", "pauper"];
  return `<div class="row wrap" style="align-items:flex-start;gap:16px"><div style="flex:1 1 280px">${flipCard(c.image, c.imageBack)}</div>
    <div style="flex:2 1 320px"><h1 style="margin-bottom:2px">${esc(c.name)} ${mana(c.manaCost)}</h1><div class="muted">${esc(c.typeLine)}</div>
      <div style="margin:6px 0">${c.gameChanger ? `<span class="tag gold">Game Changer</span>` : ""}${c.reserved ? `<span class="tag">Reserved List</span>` : ""}${c.banned.map(f => `<span class="tag red">Banned: ${esc(f)}</span>`).join("")}</div>
      <div class="panel"><div class="ruletext">${mana(c.oracleText)}</div>${c.power != null ? `<div style="margin-top:6px;font-weight:800">${esc(c.power)}/${esc(c.toughness)}</div>` : c.loyalty ? `<div style="margin-top:6px">Loyalty ${esc(c.loyalty)}</div>` : ""}</div>
      <div class="stats"><div class="stat"><div class="v">${money(c.prices.usd)}</div><div class="k">market</div></div><div class="stat"><div class="v">${money(c.prices.usd_foil)}</div><div class="k">foil</div></div>
        <div class="stat"><div class="v">${ownN}</div><div class="k">you own</div></div></div>
      <div class="row wrap" style="margin-top:10px"><button class="btn primary grow" onclick="addSheet(CP.c)">＋ Add to…</button><button class="btn grow" onclick="addSheet(CP.c,{dest:'wishlist'})">☆ Wishlist</button>
        ${c.tcgplayerId ? `<a class="btn grow" target="_blank" href="https://www.tcgplayer.com/product/${esc(c.tcgplayerId)}">TCGplayer ↗</a>` : ""}</div>
      <h3>${esc(c.setName || c.setCode)} · ${esc(c.setCode)} #${esc(c.number)} · ${esc(c.rarity)}</h3>
      ${own.length ? `<div class="small">${own.map(i => `${i.qty}× ${esc(i.set_code)} ${esc(i.finish)} ${COND_SHORT[i.condition] || ""} · ${esc(folderName(i.folder_id) || "collection")}`).join("<br>")}</div>` : ""}
      ${inDecks.length ? `<div class="small muted" style="margin-top:4px">In decks: ${inDecks.map(d => esc(Store.get("decks", d.deck_id).name)).join(", ")}</div>` : ""}
      <h3>Formats</h3><div>${fmts.map(f => `<span class="tag ${c.legal.includes(f) ? "teal" : c.banned.includes(f) ? "red" : ""}">${f}</span>`).join("")}</div>
      ${c.tokens.length ? `<h3>Makes tokens</h3><div class="small">${c.tokens.map(t => `<a href="#card/${t.id}">${esc(t.name)}</a>`).join(", ")}</div>` : ""}
      <h3>Printings ${CP.prints ? `(${CP.prints.length})` : ""}</h3><div class="list">${(CP.prints || []).slice(0, 40).map(p => `<div class="li" onclick="go('card','${p.id}')"><div class="grow small"><b>${esc(p.setName || p.setCode)}</b> · ${esc(p.setCode)} #${esc(p.number)}</div><div class="small">${money(p.prices.usd)}${p.prices.usd_foil ? ` / ${money(p.prices.usd_foil)}★` : ""}</div></div>`).join("") || `<span class="spinner"></span>`}</div>
      <h3>Rulings</h3>${CP.rulings ? (CP.rulings.length ? CP.rulings.map(r => `<p class="small"><b>${esc(r.date)}</b> ${mana(r.text)}</p>`).join("") : `<p class="small muted">No rulings.</p>`) : `<span class="spinner"></span>`}</div></div>`;
};

// ------------------------------------------------------------------------------------------------ collection
let CL = { q: "", folder: "", sort: "name", sel: new Set(), limit: 200 };
const SORTS = { name: (a, b) => a.name.localeCompare(b.name), price: (a, b) => (b.price || 0) - (a.price || 0), value: (a, b) => (b.price || 0) * b.qty - (a.price || 0) * a.qty,
  set: (a, b) => a.set_code.localeCompare(b.set_code) || (parseInt(a.number) - parseInt(b.number)), added: (a, b) => (b.added_at || "").localeCompare(a.added_at || "") };
function collectionRows(folderId) {
  const q = CL.q.toLowerCase();
  return Store.rows("items").filter(i => {
    const f = Store.get("folders", i.folder_id);
    if (folderId !== undefined) { if ((i.folder_id || "") !== folderId) return false; }
    else if (f?.kind === "wishlist") return false;
    if (CL.folder && (i.folder_id || "none") !== CL.folder) return false;
    return !q || i.name.toLowerCase().includes(q) || (i.set_code || "").toLowerCase() === q || (i.tags || []).some(t => t.toLowerCase().includes(q)) || (i.type_line || "").toLowerCase().includes(q);
  }).sort(SORTS[CL.sort] || SORTS.name);
}
function itemRows(rows) {
  return rows.slice(0, CL.limit).map(i => `<div class="li" onclick="editItem('${i.id}')"><div style="width:34px;font-weight:800">${i.qty}×</div>
      <div class="grow"><b>${esc(i.name)}</b> ${i.finish !== "nonfoil" ? `<span class="tag gold">${esc(i.finish)}</span>` : ""}
        <div class="muted small">${esc(i.set_code)} #${esc(i.number)} · ${COND_SHORT[i.condition] || ""}${i.lang !== "en" ? " · " + esc(i.lang) : ""}${i.folder_id ? " · " + esc(folderName(i.folder_id)) : ""}${(i.tags || []).length ? " · " + i.tags.map(esc).join(", ") : ""}${i.source === "sorter" ? " · 🤖" : ""}</div></div>
      <div style="text-align:right"><div>${money(i.price)}</div>${i.qty > 1 ? `<div class="muted small">${money((i.price || 0) * i.qty)}</div>` : ""}</div></div>`).join("")
    + (rows.length > CL.limit ? `<div class="li" onclick="CL.limit+=500;redraw()"><div class="grow muted">Show more (${rows.length - CL.limit} more)…</div></div>` : "");
}
V.collection = () => {
  const rows = collectionRows();
  const cards = rows.reduce((t, i) => t + i.qty, 0), value = rows.reduce((t, i) => t + (i.price || 0) * i.qty, 0);
  return `<div class="row wrap" style="margin-bottom:8px"><input class="grow" style="min-width:180px" id="cq" placeholder="🔍 Name, set code, type or tag" value="${esc(CL.q)}">
      <select style="width:auto" onchange="CL.folder=this.value;redraw()"><option value="">All binders</option><option value="none" ${CL.folder === "none" ? "selected" : ""}>Not in a binder</option>${folders().filter(f => f.kind !== "wishlist" && f.kind !== "deckfolder").map(f => `<option value="${f.id}" ${CL.folder === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select>
      <select style="width:auto" onchange="CL.sort=this.value;redraw()">${[["name", "Name"], ["price", "Price"], ["value", "Total value"], ["set", "Set"], ["added", "Newest"]].map(([k, l]) => `<option value="${k}" ${CL.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div class="row" style="margin-bottom:8px"><div class="grow"><b>${cards.toLocaleString()}</b> cards · <b>${money(value)}</b> <span class="muted small">${rows.length} lines</span></div>
      <button class="btn small" onclick="go('search')">＋ Add</button></div>
    <div class="panel list" style="padding:4px 10px">${itemRows(rows) || `<div class="empty">Nothing here yet. Scan cards, search and add them, import a ManaBox CSV, or sync from the sorter.</div>`}</div>`;
};
V.collection.after = () => { let t; $("#cq").oninput = e => { clearTimeout(t); t = setTimeout(() => { CL.q = e.target.value; CL.limit = 200; redraw(); $("#cq").focus(); }, 250); }; };
function editItem(id) {
  const i = Store.get("items", id); if (!i) return;
  const st = { ...i, tags: [...(i.tags || [])] };
  const body = () => `<div class="row"><div class="grow"><h2 style="margin:0">${esc(i.name)}</h2><div class="muted small">${esc(i.set_code)} #${esc(i.number)} · ${money(i.price)} each</div></div><button class="btn small" onclick="closeSheet();go('card','${i.card_id}')">Card ›</button></div>
    <h3>Quantity</h3><div class="row"><button class="btn" data-q="-1">−</button><div style="font-size:22px;font-weight:800;width:50px;text-align:center">${st.qty}</div><button class="btn" data-q="1">＋</button></div>
    <h3>Finish</h3><div class="seg">${FINISHES.map(([k, l]) => `<button class="${st.finish === k ? "on" : ""}" data-fin="${k}">${l}</button>`).join("")}</div>
    <h3>Condition</h3><div class="seg">${CONDITIONS.map(x => `<button class="${st.condition === x ? "on" : ""}" data-cond="${x}">${COND_SHORT[x]}</button>`).join("")}</div>
    <label class="f" style="margin-top:12px"><span>Binder / list</span><select id="ei_f"><option value="">None</option>${folders().filter(f => f.kind !== "deckfolder").map(f => `<option value="${f.id}" ${st.folder_id === f.id ? "selected" : ""}>${esc(f.name)} · ${KIND_LABEL[f.kind]}</option>`).join("")}</select></label>
    <label class="f"><span>Tags (comma separated)</span><input id="ei_t" value="${esc(st.tags.join(", "))}"></label>
    <label class="f"><span>Note</span><input id="ei_n" value="${esc(st.note || "")}"></label>
    <label class="f"><span>What you paid (each, optional)</span><input id="ei_pp" inputmode="decimal" value="${st.purchase_price ?? ""}"></label>
    <div class="row"><button class="btn danger" data-a="del">Delete</button><span class="grow"></span><button class="btn" data-a="x">Cancel</button><button class="btn primary" data-a="save">Save</button></div>`;
  const read = () => { st.folder_id = $("#ei_f").value || null; st.tags = $("#ei_t").value.split(",").map(x => x.trim()).filter(Boolean); st.note = $("#ei_n").value; const pp = parseFloat($("#ei_pp").value); st.purchase_price = isNaN(pp) ? null : pp; };
  const d = sheet(body(), e => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.q) { read(); st.qty = Math.max(0, st.qty + +t.dataset.q); }
    else if (t.dataset.fin) { read(); st.finish = t.dataset.fin; }
    else if (t.dataset.cond) { read(); st.condition = t.dataset.cond; }
    else if (t.dataset.a === "x") return closeSheet();
    else if (t.dataset.a === "del") { Store.remove("items", id); closeSheet(); toast("Deleted."); return redraw(); }
    else if (t.dataset.a === "save") { read(); closeSheet(); if (st.qty <= 0) Store.remove("items", id); else Store.save("items", st); return redraw(); }
    else return;
    d.querySelector(".box").innerHTML = body();
  });
}

// ------------------------------------------------------------------------------------------------ binders & lists
V.folders = () => {
  const by = {};
  for (const i of Store.rows("items")) { const k = i.folder_id || ""; (by[k] = by[k] || { n: 0, v: 0 }); by[k].n += i.qty; by[k].v += (i.price || 0) * i.qty; }
  const groups = [["wishlist", "Wishlists"], ["binder", "Binders"], ["trade", "Trade binders"], ["box", "Boxes"], ["list", "Lists"]];
  return `<div class="row wrap" style="margin-bottom:10px"><button class="btn primary" onclick="newFolder()">＋ New binder or list</button></div>
    ${groups.map(([k, l]) => { const fs = folders(k); return fs.length ? `<h3>${l}</h3><div class="panel list" style="padding:4px 10px">${fs.map(f => `<div class="li" onclick="go('folder','${f.id}')"><div class="grow"><b>${esc(f.name)}</b><div class="muted small">${(by[f.id] || {}).n || 0} cards</div></div><div>${money((by[f.id] || {}).v || 0)}</div></div>`).join("")}</div>` : ""; }).join("")}
    ${!folders().filter(f => f.kind !== "deckfolder").length ? `<div class="empty">No binders yet. Make a Wishlist, a Trade binder, or one per box of cards.</div>` : ""}`;
};
async function newFolder(kind) {
  const d = sheet(`<h2 style="margin-top:0">New</h2><label class="f"><span>Name</span><input id="nf_n" placeholder="e.g. Trade binder, Box 3, Wishlist"></label>
    <div class="seg">${["binder", "wishlist", "trade", "box", "list"].map(k => `<button class="${(kind || "binder") === k ? "on" : ""}" data-k="${k}">${KIND_LABEL[k]}</button>`).join("")}</div>
    <div class="row" style="margin-top:12px"><button class="btn grow" data-a="x">Cancel</button><button class="btn primary grow" data-a="ok">Create</button></div>`, e => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.k) { kind = t.dataset.k; d.querySelectorAll("[data-k]").forEach(b => b.classList.toggle("on", b === t)); }
    if (t.dataset.a === "x") closeSheet();
    if (t.dataset.a === "ok") { const n = $("#nf_n").value.trim(); if (!n) return; closeSheet(); const f = Store.save("folders", { name: n, kind: kind || "binder" }); go("folder", f.id); }
  });
  setTimeout(() => $("#nf_n")?.focus(), 50);
}
V.folder = id => {
  const f = Store.get("folders", id); if (!f) return `<div class="empty">This binder was deleted.</div>`;
  const rows = collectionRows(id), cards = rows.reduce((t, i) => t + i.qty, 0), value = rows.reduce((t, i) => t + (i.price || 0) * i.qty, 0);
  const wish = f.kind === "wishlist";
  return `<div class="row"><div class="grow"><h1 style="margin:0">${esc(f.name)}</h1><div class="muted small">${KIND_LABEL[f.kind]} · ${cards} cards · ${money(value)}</div></div>
      <button class="btn small" onclick="renameFolder('${id}')">Rename</button><button class="btn small danger" onclick="deleteFolder('${id}')">Delete</button></div>
    <div class="row" style="margin:10px 0">${sugBox("fadd", `Add a card to ${f.name}…`, "folderAdd")}</div>
    <div class="row wrap" style="margin-bottom:8px"><input class="grow" id="cq" placeholder="🔍 Filter" value="${esc(CL.q)}"><button class="btn small" onclick="exportRows(collectionRows('${id}'),'${esc(f.name)}')">⇩ CSV</button>${wish ? `<button class="btn small" onclick="tcgMassEntry('${id}')">TCGplayer list</button>` : ""}</div>
    <div class="panel list" style="padding:4px 10px">${itemRows(rows) || `<div class="empty">Empty. Add cards above, by scanning, or from a card's page.</div>`}</div>`;
};
V.folder.after = V.collection.after;
async function folderAdd(name) { const c = await Cards.named(name); if (!c) return toast("Card not found."); addCopies(c, { folder_id: route.arg }); toast(`Added ${c.name}`); redraw(); }
async function renameFolder(id) { const f = Store.get("folders", id); const n = await ask("Rename", f.name); if (n) { Store.save("folders", { ...f, name: n }); redraw(); } }
async function deleteFolder(id) {
  const f = Store.get("folders", id);
  if (!await confirmBox(`Delete ${f.name}?`, f.kind === "wishlist" ? "Its cards are removed too." : "The cards stay in your collection, just not in this binder.", "Delete")) return;
  for (const i of Store.rows("items").filter(i => i.folder_id === id)) f.kind === "wishlist" ? Store.remove("items", i.id) : Store.save("items", { ...i, folder_id: null });
  Store.remove("folders", id); back();
}
function tcgMassEntry(id) { const t = collectionRows(id).map(i => `${i.qty} ${i.name.split(" // ")[0]} [${i.set_code}]`).join("\n"); navigator.clipboard?.writeText(t); toast("Copied: paste it at tcgplayer.com/massentry"); }

// ------------------------------------------------------------------------------------------------ import / export
function exportRows(rows, name = "Collection") {
  const out = [["Name", "Set code", "Set name", "Collector number", "Foil", "Rarity", "Quantity", "Scryfall ID", "Purchase price", "Misprint", "Altered", "Condition", "Language", "Binder Name", "Binder Type"]];
  for (const i of rows) out.push([i.name, i.set_code, i.set_name, i.number, i.finish === "nonfoil" ? "normal" : i.finish, i.rarity, i.qty, i.card_id, i.purchase_price ?? "", false, !!i.altered,
    (i.condition || "Near Mint").toLowerCase().replace(/ /g, "_"), i.lang, folderName(i.folder_id), Store.get("folders", i.folder_id)?.kind === "wishlist" ? "wishlist" : "binder"]);
  download(`${name} - ManaBox.csv`, toCsv(out));
}
V.import = () => `<div class="panel"><h2 style="margin-top:0">Import</h2><p class="muted small">ManaBox, Moxfield, Deckbox or the sorter's CSV exports. Each card is matched by its Scryfall ID (or set + number, or name). ManaBox's binder names become binders here.</p>
    <label class="f"><span>Put cards with no binder name into</span><select id="im_f"><option value="">The collection (no binder)</option>${folders().filter(f => f.kind !== "deckfolder").map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join("")}</select></label>
    <input type="file" id="im_file" accept=".csv,text/csv" style="padding:10px"><div id="im_msg" class="small" style="margin-top:8px"></div></div>
  <div class="panel"><h2 style="margin-top:0">Export</h2><p class="muted small">ManaBox-format CSV (also imports into Moxfield and most other sites).</p>
    <div class="row wrap"><button class="btn" onclick="exportRows(collectionRows(),'Collection')">⇩ Whole collection</button>${folders().filter(f => f.kind !== "deckfolder").map(f => `<button class="btn small" onclick="exportRows(collectionRows('${f.id}'),'${esc(f.name)}')">⇩ ${esc(f.name)}</button>`).join("")}</div></div>
  <div class="panel"><h2 style="margin-top:0">Decks</h2><p class="muted small">Paste a deck list on the Decks page (＋ New deck → Paste a list): Moxfield, ManaBox, Arena and plain "4 Card Name" lists all work.</p></div>`;
V.import.after = () => { $("#im_file").onchange = e => { const f = e.target.files[0]; if (f) f.text().then(t => importCsv(t, $("#im_f").value || null)); }; };
async function importCsv(text, defaultFolder) {
  const msg = $("#im_msg"); const rows = parseCsv(text); if (rows.length < 2) return msg.textContent = "That file has no cards.";
  const h = rows[0].map(x => x.trim().toLowerCase());
  const col = (...names) => { for (const n of names) { const i = h.indexOf(n); if (i >= 0) return i; } return -1; };
  const iName = col("name", "card name", "card"), iSet = col("set code", "edition code", "set", "edition"), iNum = col("collector number", "card number", "number", "collector_number");
  const iQty = col("quantity", "count", "qty"), iId = col("scryfall id", "scryfall_id", "scryfallid"), iFoil = col("foil", "finish", "printing"), iCond = col("condition"), iLang = col("language", "lang");
  const iBinder = col("binder name", "binder"), iBType = col("binder type"), iPP = col("purchase price");
  if (iName < 0 && iId < 0) return msg.textContent = "Couldn't find a Name or Scryfall ID column.";
  msg.innerHTML = `<span class="spinner"></span> Reading ${rows.length - 1} lines…`;
  const ids = rows.slice(1).map(r => iId >= 0 ? r[iId] : null).filter(Boolean);
  const byId = await Cards.getMany(ids);
  const binders = new Map(folders().map(f => [f.name.toLowerCase(), f.id]));
  let added = 0, missed = [];
  for (const r of rows.slice(1)) {
    let c = iId >= 0 ? byId.get(r[iId]) : null;
    if (!c && iSet >= 0 && iNum >= 0 && r[iSet] && r[iNum]) c = await Cards.printingAt(r[iSet], r[iNum]).catch(() => null);
    if (!c && iName >= 0 && r[iName]) c = await Cards.named(r[iName]).catch(() => null);
    if (!c) { missed.push(r[iName] || r[iId]); continue; }
    const fv = (iFoil >= 0 ? r[iFoil] : "").toLowerCase();
    const finish = fv.includes("etched") ? "etched" : (fv === "foil" || fv === "true" || fv === "yes" || fv.includes("foil")) && !fv.includes("non") && fv !== "normal" ? "foil" : "nonfoil";
    const cv = (iCond >= 0 ? r[iCond] : "").toLowerCase().replace(/_/g, " ");
    const condition = CONDITIONS.find(x => x.toLowerCase() === cv) || { nm: "Near Mint", lp: "Lightly Played", mp: "Moderately Played", hp: "Heavily Played", dmg: "Damaged", "slightly played": "Lightly Played", excellent: "Lightly Played", good: "Moderately Played", played: "Heavily Played", poor: "Damaged" }[cv] || "Near Mint";
    let folder_id = defaultFolder;
    const bn = iBinder >= 0 ? r[iBinder].trim() : "";
    if (bn) { if (!binders.has(bn.toLowerCase())) binders.set(bn.toLowerCase(), Store.save("folders", { name: bn, kind: (iBType >= 0 && r[iBType].toLowerCase().includes("wish")) ? "wishlist" : (iBType >= 0 && r[iBType].toLowerCase() === "list") ? "list" : "binder" }).id); folder_id = binders.get(bn.toLowerCase()); }
    const it = addCopies(c, { qty: Math.max(1, parseInt(iQty >= 0 ? r[iQty] : "1") || 1), finish, condition, folder_id, source: "import" });
    const pp = iPP >= 0 ? parseFloat(r[iPP]) : NaN; if (!isNaN(pp)) Store.save("items", { ...it, purchase_price: pp });
    if (iLang >= 0 && r[iLang] && !/^en/i.test(r[iLang])) Store.save("items", { ...Store.get("items", it.id), lang: r[iLang].slice(0, 3).toLowerCase() });
    added++;
    if (added % 200 === 0) msg.innerHTML = `<span class="spinner"></span> ${added} added…`;
  }
  msg.innerHTML = `✓ Added ${added} lines.${missed.length ? ` <span class="warn">${missed.length} not found: ${missed.slice(0, 10).map(esc).join(", ")}${missed.length > 10 ? "…" : ""}</span>` : ""}`;
}

// ------------------------------------------------------------------------------------------------ settings
V.settings = () => {
  const cat = PHONE ? JSON.parse(NativeBridge.catalogStatus?.() || "{}") : null;
  const rules = PHONE ? JSON.parse(NativeBridge.rulesStatus?.() || "{}") : null;
  return `<div class="panel"><h2 style="margin-top:0">Account</h2><div>${esc(Sync.user?.email || "")}</div>
      <div class="muted small">Last synced: ${Store.meta.lastSync ? new Date(Store.meta.lastSync).toLocaleString() : "never"}${Sync.error ? ` · <span class="bad">${esc(Sync.error)}</span>` : ""}</div>
      <div class="row" style="margin-top:10px"><button class="btn" onclick="Sync.run()">↻ Sync now</button><button class="btn danger" onclick="signOutNow()">Sign out</button></div>
      <p class="muted small">Your library syncs between this ${PHONE ? "phone" : "browser"}, the web app and the card sorter (sorter: Settings → Account).</p></div>
    ${PHONE ? `<div class="panel"><h2 style="margin-top:0">Offline card data</h2>
      <p class="small">${cat.ready ? `✓ On the phone: ${esc(cat.cards || "")} printings, updated ${esc(cat.updated || "")} (${esc(cat.size || "")})` : cat.downloading ? `Downloading… ${esc(cat.progress || "")}` : "Not downloaded yet: search and prices use the internet."}</p>
      <div class="row wrap"><button class="btn primary" onclick="NativeBridge.catalogDownload();toast('Downloading in the background…');setTimeout(redraw,1500)">${cat.ready ? "↻ Update now" : "⇩ Download (about 60 MB)"}</button>
        <label class="small"><input type="checkbox" style="width:auto" ${cat.wifiOnly !== false ? "checked" : ""} onchange="NativeBridge.setWifiOnly(this.checked)"> Update on Wi-Fi only</label></div></div>
    <div class="panel"><h2 style="margin-top:0">Rules</h2><p class="small">${rules.ready ? `✓ Comprehensive Rules on the phone (effective ${esc(rules.date || "")})` : "Not downloaded yet."}</p>
      <button class="btn" onclick="NativeBridge.rulesDownload();toast('Downloading the rules…');setTimeout(redraw,3000)">${rules.ready ? "↻ Check for new rules" : "⇩ Download the rules"}</button>
      <p class="muted small">Downloaded straight from Wizards of the Coast (magic.wizards.com/rules).</p></div>
    <div class="panel"><h2 style="margin-top:0">Card sorter (PC link)</h2><p class="muted small">The old phone-camera link to the Windows app.</p><button class="btn" onclick="NativeBridge.openPcLink()">Open PC link scanner</button></div>` : ""}
    <div class="panel small muted">Schmidt TCG ${PHONE ? esc(NativeBridge.version?.() || "") : "web"} · Card data and images © Wizards of the Coast, via Scryfall. Not affiliated with Wizards of the Coast.</div>`;
};
async function signOutNow() { if (await confirmBox("Sign out?", "Your library stays safe online; this device's copy is cleared.", "Sign out")) { await Sync.signOut(); go("login", null, false); } }

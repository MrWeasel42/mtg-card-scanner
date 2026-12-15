/* Library views: sign in, home, the collection hub, binders and the card grid, editing a line, import / export, settings. */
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
  const coll = Store.rows("items").filter(i => Store.get("folders", i.folder_id)?.kind !== "wishlist");
  const cards = coll.reduce((t, i) => t + i.qty, 0), value = coll.reduce((t, i) => t + (i.price || 0) * i.qty, 0);
  const recent = [...coll].sort((a, b) => (b.created_at || b.updated_at || "").localeCompare(a.created_at || a.updated_at || "")).slice(0, 12);
  const decks = Store.rows("decks").sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || "")).slice(0, 8);
  const tiles = (PHONE ? [["scan", "camera", "Scan"], ["life", "heart", "Life"], ["rules", "gavel", "Rules"], ["trade", "swap", "Trade"]]
    : [["search", "search", "Search"], ["import", "upload", "Import"], ["trade", "swap", "Trade"], ["settings", "settings", "Account"]]);
  return `<div class="row" style="padding:14px 4px 6px"><img src="icon-512.png" alt="" style="width:40px;height:40px;border-radius:10px"><div class="grow" style="font-size:22px;font-weight:700">Schmidt TCG</div>
      <span class="sync" onclick="Sync.run()" style="color:var(--muted)">${Sync.busy ? `<span class="spinner" style="width:16px;height:16px;border-width:2px"></span>` : Sync.error ? `<span class="bad">${icon("sync", "s")}</span>` : ""}</span>
      <button class="ib" onclick="go('settings')">${icon("settings")}</button></div>
    <div class="card-s" onclick="go('collection')" style="cursor:pointer;display:flex;align-items:center;gap:16px"><div class="ico-c" style="background:var(--teal2);color:#cdeee8">${icon("inbox")}</div>
      <div class="grow"><div class="muted small">Collection value</div><div style="font-size:30px;font-weight:700">${moneyK(value)}</div><div class="muted">${cards.toLocaleString()} cards · ${Store.rows("decks").length} decks</div></div>${icon("chev")}</div>
    ${PHONE && !Cards.offline() ? `<div class="card-s"><div style="font-weight:600;font-size:17px">Offline card data</div><p class="muted" style="margin:6px 0 12px">Download the card database (about 60 MB) so search, prices and scanning work with no signal at the LGS.</p><button class="btn primary" onclick="go('settings')">Set it up</button></div>` : ""}
    <div class="tiles">${tiles.map(([v, i, t]) => `<button class="tile" onclick="go('${v}')"><div class="ico-c">${icon(i)}</div>${t}</button>`).join("")}</div>
    ${decks.length ? `<div class="row" style="margin-top:8px"><div class="hd grow">Recent decks</div><button class="btn text" onclick="go('decks')">All</button></div><div class="hscroll">${decks.map(deckTile).join("")}</div>` : ""}
    ${recent.length ? `<div class="row"><div class="hd grow">Recently added</div><button class="btn text" onclick="go('folder','all')">All</button></div><div class="hscroll">${recent.map(i => `<div class="gc" onclick="editItem('${i.id}')"><div class="img" style="background-image:url('${cardImg(i.card_id)}')"><span class="badge p" style="font-size:14px;height:26px">${moneyK(i.price)}</span></div></div>`).join("")}</div>` : ""}`;
};

// ------------------------------------------------------------------------------------------------ collection hub
const FOLDER_COLORS = { green: "#4caf50", blue: "#2196f3", black: "#5f5f5f", white: "#f5f5f5", red: "#f44336", land: "#795548", lands: "#795548", colorless: "#9e9e9e", "multi color": "#ffc107", multicolor: "#ffc107", multi: "#ffc107", gold: "#ffc107", artifacts: "#9e9e9e", wishlist: "#ab47bc", trade: "#26a69a" };
const PALETTE = ["#26a69a", "#ab47bc", "#ef6c00", "#5c6bc0", "#d4e157", "#ec407a", "#29b6f6", "#8d6e63", "#66bb6a", "#ffa726"];
function folderColor(f) {
  if (!f) return "#3d3d3d";
  if (f.color) return f.color;
  const k = f.name.trim().toLowerCase(); if (FOLDER_COLORS[k]) return FOLDER_COLORS[k];
  let h = 0; for (const ch of f.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length];
}
const isWish = i => Store.get("folders", i.folder_id)?.kind === "wishlist";
function folderStats() {
  const by = {};
  for (const i of Store.rows("items")) { const k = i.folder_id && Store.get("folders", i.folder_id) ? i.folder_id : ""; const e = by[k] || (by[k] = { n: 0, v: 0 }); e.n += i.qty; e.v += (i.price || 0) * i.qty; }
  return by;
}
let CH = { tab: "collection", q: "", sort: "custom" };
V.collection = () => {
  const by = folderStats(), lists = CH.tab === "lists";
  const kinds = lists ? ["wishlist", "list"] : ["binder", "box", "trade"];
  let fs = folders().filter(f => kinds.includes(f.kind));
  const coll = Store.rows("items").filter(i => !isWish(i)), cards = coll.reduce((t, i) => t + i.qty, 0), value = coll.reduce((t, i) => t + (i.price || 0) * i.qty, 0);
  const sorter = { name: (a, b) => a.name.localeCompare(b.name), value: (a, b) => ((by[b.id] || {}).v || 0) - ((by[a.id] || {}).v || 0), cards: (a, b) => ((by[b.id] || {}).n || 0) - ((by[a.id] || {}).n || 0) }[CH.sort];
  if (sorter) fs = [...fs].sort(sorter);
  const parts = folders().filter(f => ["binder", "box", "trade"].includes(f.kind)).map(f => ({ v: (by[f.id] || {}).v || 0, c: folderColor(f) }));
  if (by[""]) parts.push({ v: by[""].v, c: "#3d3d3d" });
  const q = CH.q.toLowerCase(); fs = fs.filter(f => !q || f.name.toLowerCase().includes(q));
  const card = (f, id, name, kind) => { const s = by[id] || { n: 0, v: 0 };
    return `<div class="binder" style="--c:${f ? folderColor(f) : "#3d3d3d"}" onclick="go('folder','${id || "none"}')"><div class="grow"><div class="n">${esc(name)}</div><div class="c">${s.n.toLocaleString()} card${s.n === 1 ? "" : "s"}</div><div class="k">${icon(KIND_ICON[kind] || "inbox", "s")} ${KIND_LABEL[kind] || "Not in a binder"}</div></div><div class="v">${moneyK(s.v)}</div></div>`; };
  return `${donut(parts, `<b>${moneyK(value)}</b><span>${cards.toLocaleString()} cards</span>`)}
    <div class="tabbar"><button class="${!lists ? "on" : ""}" onclick="CH.tab='collection';redraw()">${icon("inbox")} Collection</button><button class="${lists ? "on" : ""}" onclick="CH.tab='lists';redraw()">${icon("wish")} Lists</button></div>
    ${!lists ? `<button class="allbtn" onclick="go('folder','all')">${icon("inbox")} All collection</button>` : `<div style="height:14px"></div>`}
    <div class="searchbar" style="margin-bottom:14px">${icon("search")}<input id="chq" placeholder="Search ${lists ? "lists" : "binders"}" value="${esc(CH.q)}" autocomplete="off"></div>
    ${fs.map(f => card(f, f.id, f.name, f.kind)).join("")}${!lists && by[""] && !q ? card(null, "", "Not in a binder", "") : ""}
    ${!fs.length && !(by[""] && !lists) ? `<div class="empty">${icon(lists ? "wish" : "inbox")}${lists ? "No lists yet. Make a wishlist or a list with the button below." : "No binders yet. Scan, search or import cards, or make a binder below."}</div>` : ""}
    <div style="height:90px"></div>
    <div class="fabs"><button class="fab mini" onclick="collSort()">${icon("sort")}</button><button class="fab" onclick="newFolder('${lists ? "wishlist" : "binder"}')">${icon("newfolder")}</button></div>`;
};
V.collection.title = () => "Collection";
V.collection.actions = () => `<button class="ib" onclick="collMenu()">${icon("more")}</button>`;
V.collection.after = () => { const i = $("#chq"); if (i) { let t; i.oninput = () => { clearTimeout(t); t = setTimeout(() => { CH.q = i.value; redraw(); }, 200); }; } };
async function collSort() { const v = await pick("Sort binders", [["custom", "Custom"], ["name", "Name"], ["value", "Value"], ["cards", "Number of cards"]], CH.sort); if (v) { CH.sort = v; redraw(); } }
async function collMenu() {
  const k = await menu("", [["imp", "upload", "Import / export"], ["new", "newfolder", "New binder, box or list"], ["set", "settings", "Settings"]]);
  if (k === "imp") go("import"); else if (k === "new") newFolder(); else if (k === "set") go("settings");
}
async function newFolder(kind = "binder") {
  const d = sheet(`<div class="shead" style="margin:-14px -18px 14px">New</div><label class="f"><span>Name</span><input id="nf_n" placeholder="e.g. Trade binder, Box 3, Wishlist"></label>
    <div class="chips">${["binder", "box", "trade", "wishlist", "list", "deckfolder"].map(k => `<button class="chip ${kind === k ? "on" : ""}" data-k="${k}">${icon(KIND_ICON[k], "s")} ${KIND_LABEL[k]}</button>`).join("")}</div>
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn text" data-a="x">Cancel</button><button class="btn primary" data-a="ok">Create</button></div>`, e => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.k) { kind = t.dataset.k; d.querySelectorAll("[data-k]").forEach(b => b.classList.toggle("on", b === t)); }
    if (t.dataset.a === "x") closeSheet();
    if (t.dataset.a === "ok") { const n = $("#nf_n").value.trim(); if (!n) return; closeSheet(); const f = Store.save("folders", { name: n, kind }); if (kind === "deckfolder") go("deckfolder", f.id); else go("folder", f.id); }
  });
  setTimeout(() => $("#nf_n")?.focus(), 50);
}

// ------------------------------------------------------------------------------------------------ All collection / one binder: card grid
const IB_SORTS = [["created", "Create date"], ["edited", "Edit date"], ["name", "Name"], ["number", "Number"], ["price", "Price"], ["purchase", "Purchase price"], ["value", "Total value"], ["qty", "Quantity"], ["mv", "Mana value"], ["set", "Set"], ["rarity", "Rarity"]];
const IB_GROUPS = [["none", "No group"], ["binder", "Binder"], ["set", "Set"], ["color", "Color"], ["rarity", "Rarity"], ["type", "Type"], ["finish", "Finish"]];
const RANKR = { common: 0, uncommon: 1, rare: 2, mythic: 3, special: 4, bonus: 5 };
const IF_DEFAULT = () => ({ cond: [], finish: [], lang: [], folder: [], tags: "", cmode: ">=", colors: [], type: "", rarity: [], pmin: "", pmax: "", mvmin: "", mvmax: "", set: "" });
let IB = { key: null, q: "", sort: "price", dir: "desc", group: "none", mode: "grid", f: IF_DEFAULT(), limit: 150, all: false };
function ibRows(key) {
  const q = IB.q.trim().toLowerCase(), f = IB.f;
  const num = x => x === "" || x == null ? null : Number(x);
  const pmin = num(f.pmin), pmax = num(f.pmax), mmin = num(f.mvmin), mmax = num(f.mvmax), tl = f.type.toLowerCase().split(/[,\s]+/).filter(Boolean);
  let rows = Store.rows("items").filter(i => {
    if (key === "all") { if (isWish(i)) return false; } else if (key === "none") { if (i.folder_id && Store.get("folders", i.folder_id)) return false; } else if (i.folder_id !== key) return false;
    if (q && !(i.name.toLowerCase().includes(q) || (i.set_code || "").toLowerCase() === q || (i.type_line || "").toLowerCase().includes(q) || (i.tags || []).some(t => t.toLowerCase().includes(q)))) return false;
    if (f.cond.length && !f.cond.includes(i.condition)) return false;
    if (f.finish.length && !f.finish.includes(i.finish)) return false;
    if (f.lang.length && !f.lang.includes(i.lang || "en")) return false;
    if (f.folder.length && !f.folder.includes(i.folder_id || "")) return false;
    if (f.tags && !(i.tags || []).some(t => t.toLowerCase().includes(f.tags.toLowerCase()))) return false;
    if (f.rarity.length && !f.rarity.includes(i.rarity)) return false;
    if (f.set && (i.set_code || "").toLowerCase() !== f.set.toLowerCase() && !(i.set_name || "").toLowerCase().includes(f.set.toLowerCase())) return false;
    if (pmin != null && (i.price ?? -1) < pmin) return false; if (pmax != null && (i.price ?? 0) > pmax) return false;
    if (mmin != null && (i.mana_value ?? -1) < mmin) return false; if (mmax != null && (i.mana_value ?? 99) > mmax) return false;
    if (tl.length && !tl.every(w => (i.type_line || "").toLowerCase().includes(w))) return false;
    if (f.colors.length) { const cs = (i.colors || "").replace(/[^WUBRG]/g, ""), want = f.colors.filter(c => c !== "C");
      if (f.colors.includes("C") && !want.length) { if (cs) return false; }
      else if (f.cmode === ">=" && !want.every(c => cs.includes(c))) return false;
      else if (f.cmode === "=" && (cs.length !== want.length || !want.every(c => cs.includes(c)))) return false;
      else if (f.cmode === "<=" && ![...cs].every(c => want.includes(c))) return false; }
    return true;
  });
  const d = IB.dir === "asc" ? 1 : -1;
  const by = { created: i => i.created_at || i.added_at || "", edited: i => i.updated_at || "", name: i => i.name, number: i => (parseInt(i.number) || 0) + (i.set_code || "") , price: i => i.price ?? -1, purchase: i => i.purchase_price ?? -1,
    value: i => (i.price || 0) * i.qty, qty: i => i.qty, mv: i => i.mana_value ?? 99, set: i => (i.set_code || "") + String(parseInt(i.number) || 0).padStart(5, "0"), rarity: i => RANKR[i.rarity] ?? 9 }[IB.sort] || (i => i.name);
  rows.sort((a, b) => { const x = by(a), y = by(b); return (x < y ? -1 : x > y ? 1 : 0) * d || a.name.localeCompare(b.name); });
  return rows;
}
function itemTile(i, showBinder) {
  const f = Store.get("folders", i.folder_id);
  return `<div class="gc icard" onclick="editItem('${i.id}')"><div class="img" style="background-image:url('${cardImg(i.card_id)}')"><span class="badge q">${i.qty}</span>
      ${i.price != null ? `<span class="badge p">${i.finish !== "nonfoil" ? `<span class="fbadge">${i.finish === "etched" ? "E" : "F"}</span>` : ""}${moneyK(i.price)}</span>` : ""}${i.lang && i.lang !== "en" ? `<span class="badge tl">${esc(i.lang.toUpperCase())}</span>` : ""}</div>
    <div class="sl">${setIcon(i.set_code)} <span>${esc((i.set_code || "").toUpperCase())}</span><span class="n">#${esc(i.number)}</span></div>
    ${showBinder && f ? `<div class="bnd"><span>${icon(KIND_ICON[f.kind] || "inbox", "s")}${esc(f.name)}</span></div>` : ""}</div>`;
}
const groupKey = i => ({ binder: () => folderName(i.folder_id) || "Not in a binder", set: () => i.set_name || (i.set_code || "").toUpperCase(),
  color: () => { const c = (i.colors || "").replace(/[^WUBRG]/g, ""); return !c ? ((i.type_line || "").includes("Land") ? "Land" : "Colorless") : c.length > 1 ? "Multicolor" : { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" }[c]; },
  rarity: () => cap(i.rarity || "other"), type: () => typeOf(i.type_line), finish: () => (FINISHES.find(f => f[0] === i.finish) || ["", "Normal"])[1] }[IB.group] || (() => ""))();
V.folder = key => {
  if (IB.key !== key) { IB = { ...IB, key, q: "", f: IF_DEFAULT(), limit: 150 }; }
  const f = Store.get("folders", key);
  if (key !== "all" && key !== "none" && !f) return `<div class="empty">This binder was deleted.</div>`;
  const rows = ibRows(key), cards = rows.reduce((t, i) => t + i.qty, 0), value = rows.reduce((t, i) => t + (i.price || 0) * i.qty, 0);
  const fon = JSON.stringify(IB.f) !== JSON.stringify(IF_DEFAULT());
  const head = `<div class="sbar"><div class="searchbar">${icon("search")}<input id="ibq" placeholder="Search" value="${esc(IB.q)}" autocomplete="off">${IB.q ? `<button class="ib" onclick="IB.q='';redraw()">${icon("close")}</button>` : ""}
      <button class="ib f ${fon ? "on" : ""}" onclick="itemFilters()">${icon("filter")}</button></div><button class="ib sq" onclick="ibMode()">${icon("caret")}</button></div>`;
  let body;
  if (IB.mode === "collector") body = collectorView(rows);
  else {
    const showB = key === "all", lim = rows.slice(0, IB.limit);
    const render = xs => IB.mode === "list" ? `<div class="list">${xs.map(i => `<div class="li" onclick="editItem('${i.id}')"><div class="thumb" style="background-image:url('${cardImg(i.card_id)}')"></div><div class="grow"><div class="t1">${esc(i.name)}</div><div class="t2">${setIcon(i.set_code)} ${esc((i.set_code || "").toUpperCase())} #${esc(i.number)} · ${COND_SHORT[i.condition] || ""}${i.finish !== "nonfoil" ? ` · <span class="warn">${esc(i.finish)}</span>` : ""}${showB && i.folder_id ? " · " + esc(folderName(i.folder_id)) : ""}</div></div><div class="end"><span class="qty" style="background:var(--s3)">${i.qty}</span><div class="price">${money(i.price)}</div></div></div>`).join("")}</div>`
      : `<div class="grid">${xs.map(i => itemTile(i, showB)).join("")}</div>`;
    if (IB.group === "none") body = render(lim);
    else { const g = new Map(); for (const i of lim) { const k = groupKey(i); (g.get(k) || g.set(k, []).get(k)).push(i); }
      body = [...g.entries()].map(([k, xs]) => `<div class="grp" style="margin-top:10px;margin-bottom:10px"><div class="t" style="text-transform:none">${esc(k)}</div><div class="r">${xs.reduce((t, i) => t + i.qty, 0)} cards<br>${moneyK(xs.reduce((t, i) => t + (i.price || 0) * i.qty, 0))}</div></div>${render(xs)}`).join(""); }
    if (rows.length > IB.limit) body += `<div class="row center" style="margin:16px 0"><button class="btn tonal" onclick="IB.limit+=300;redraw()">Show more (${(rows.length - IB.limit).toLocaleString()} more)</button></div>`;
    if (!rows.length) body = `<div class="empty">${icon("inbox")}${IB.q || fon ? "No cards match." : "Nothing here yet. Scan cards, search and add them, import a CSV, or sync from the sorter."}</div>`;
  }
  return `${head}<div class="count">${cards.toLocaleString()} cards · ${moneyK(value)}</div>${body}<div style="height:90px"></div>
    <div class="fabs"><button class="fab wide ${IB.mode === "collector" ? "" : "mini"}" style="${IB.mode === "collector" ? "" : "width:auto;padding:0 18px;margin-bottom:9px"}" onclick="IB.mode=IB.mode==='collector'?'grid':'collector';redraw()">${IB.mode === "collector" ? icon("check") : ""} Collector</button><button class="fab mini" onclick="ibSort()">${icon("sort")}</button></div>`;
};
V.folder.title = key => key === "all" ? "All collection" : key === "none" ? "Not in a binder" : esc(Store.get("folders", key)?.name || "");
V.folder.actions = () => `<button class="ib" onclick="folderMenu()">${icon("more")}</button>`;
V.folder.after = () => { const i = $("#ibq"); if (i) { let t; i.oninput = () => { clearTimeout(t); t = setTimeout(() => { IB.q = i.value; IB.limit = 150; redraw(); }, 220); }; } };
async function ibMode() { const v = await pick("Show as", [["grid", "Grid", icon("grid")], ["list", "List", icon("list")], ["collector", "Set completion", icon("box")]], IB.mode); if (v) { IB.mode = v; redraw(); } }
function ibSort() {
  const body = () => `<div class="shead" style="margin:-14px -18px 14px">Sort</div><div class="sortbox"><div class="dir" data-dir="1">${icon(IB.dir === "asc" ? "up" : "down", "l")}${IB.dir.toUpperCase()}</div>
      <div class="chips grow">${IB_SORTS.map(([k, l]) => `<button class="chip ${IB.sort === k ? "on" : ""}" data-s="${k}">${l}</button>`).join("")}</div></div>
    <div class="hd" style="margin-top:18px">${icon("folder", "s")} Group by</div><div class="chips">${IB_GROUPS.map(([k, l]) => `<button class="chip ${IB.group === k ? "on" : ""}" data-g="${k}">${l}</button>`).join("")}</div>
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn primary" data-x="1">Done</button></div>`;
  const d = sheet(body(), e => { const t = e.target.closest("[data-dir],[data-s],[data-g],[data-x]"); if (!t) return;
    if (t.dataset.x) return closeSheet();
    if (t.dataset.dir) IB.dir = IB.dir === "asc" ? "desc" : "asc"; else if (t.dataset.s) { IB.sort = t.dataset.s; IB.dir = ["name", "number", "set"].includes(IB.sort) ? "asc" : "desc"; } else if (t.dataset.g) IB.group = t.dataset.g;
    d.querySelector(".box").innerHTML = body(); redraw(); document.body.appendChild(d); });
}
/** ManaBox's Filters sheet for the collection: Collection (condition, finish, language, binder, tags) and General (card) tabs. */
function itemFilters() {
  const f = JSON.parse(JSON.stringify(IB.f)); let tab = "collection";
  const langs = [...new Set(Store.rows("items").map(i => i.lang || "en"))].sort();
  const chipset = (arr, items, key) => `<div class="chips">${items.map(([v, l]) => `<button class="chip ${arr.includes(v) ? "on" : ""}" data-t="${key}" data-v="${esc(v)}">${l}</button>`).join("")}</div>`;
  const read = () => { for (const k of ["tags", "type", "pmin", "pmax", "mvmin", "mvmax", "set"]) { const e = $("#if_" + k); if (e) f[k] = e.value; } };
  const body = () => `<div class="shead" style="margin:-14px -18px 10px"><span class="l"><button class="ib" data-x="1">${icon("close")}</button></span>Filters</div>
    <div class="row" style="gap:10px;margin-bottom:6px"><button class="fchip ${tab === "collection" ? "on" : ""}" data-tab="collection">Collection</button><button class="fchip ${tab === "general" ? "on" : ""}" data-tab="general">General</button></div>
    ${tab === "collection" ? `<div class="flt"><div class="lbl">Condition</div>${chipset(f.cond, CONDITIONS.map(c => [c, COND_SHORT[c]]), "cond")}</div>
      <div class="flt"><div class="lbl">Finish</div>${chipset(f.finish, FINISHES, "finish")}</div>
      <div class="flt"><div class="lbl">Language</div>${chipset(f.lang, langs.map(l => [l, l.toUpperCase()]), "lang")}</div>
      ${IB.key === "all" ? `<div class="flt"><div class="lbl">Binder</div>${chipset(f.folder, [["", "Not in a binder"], ...folders().filter(x => !["wishlist", "deckfolder"].includes(x.kind)).map(x => [x.id, esc(x.name)])], "folder")}</div>` : ""}
      <div class="flt"><div class="lbl">Tag</div><input id="if_tags" value="${esc(f.tags)}" placeholder="e.g. traded"></div>`
    : `<div class="flt"><div class="lbl">Colors</div><div class="seg">${[[">=", "Including"], ["=", "Exactly"], ["<=", "At most"]].map(([v, l]) => `<button class="${f.cmode === v ? "on" : ""}" data-cm="${v}">${l}</button>`).join("")}</div>
        <div class="pips6">${["W", "U", "B", "R", "G", "C"].map(k => `<button class="${f.colors.includes(k) ? "on" : ""}" data-t="colors" data-v="${k}"><i class="ms ms-${k.toLowerCase()} ms-cost"></i></button>`).join("")}</div></div>
      <div class="flt"><div class="lbl">Type line</div><input id="if_type" value="${esc(f.type)}" placeholder="Legendary, Creature, Angel"></div>
      <div class="flt"><div class="lbl">Rarity</div>${chipset(f.rarity, RARITY.slice(0, 5).map(([k, l, c]) => [k, `${star(c)} ${l}`]), "rarity")}</div>
      <div class="flt"><div class="lbl">Price</div><div class="line"><input id="if_pmin" inputmode="decimal" placeholder="from $0" value="${esc(f.pmin)}"><input id="if_pmax" inputmode="decimal" placeholder="to ∞" value="${esc(f.pmax)}"></div></div>
      <div class="flt"><div class="lbl">Mana value</div><div class="line"><input id="if_mvmin" inputmode="numeric" placeholder="from 0" value="${esc(f.mvmin)}"><input id="if_mvmax" inputmode="numeric" placeholder="to ∞" value="${esc(f.mvmax)}"></div></div>
      <div class="flt"><div class="lbl">Set</div><input id="if_set" value="${esc(f.set)}" placeholder="Set code or name"></div>`}
    <div class="bottombar"><button data-a="clear">${icon("trash")} Clear</button><button data-a="apply" style="color:var(--teal)">${icon("check")} Apply</button></div>`;
  const d = sheet(body(), e => {
    const t = e.target.closest("[data-x],[data-tab],[data-t],[data-cm],[data-a]"); if (!t) return; read();
    if (t.dataset.x) return closeSheet();
    if (t.dataset.tab) tab = t.dataset.tab;
    else if (t.dataset.t) { const arr = f[t.dataset.t], v = t.dataset.v, k = arr.indexOf(v); k >= 0 ? arr.splice(k, 1) : arr.push(v); }
    else if (t.dataset.cm) f.cmode = t.dataset.cm;
    else if (t.dataset.a === "clear") { IB.f = IF_DEFAULT(); closeSheet(); return redraw(); }
    else if (t.dataset.a === "apply") { IB.f = f; IB.limit = 150; closeSheet(); return redraw(); }
    d.querySelector(".box").innerHTML = body();
  });
}
/** Set completion: for each set you own cards from, how many of its cards you have. */
function collectorView(rows) {
  if (!SETS_LIST) { Cards.sets().then(s => { SETS_LIST = s; if (route.v === "folder") redraw(); }); return `<div class="empty"><span class="spinner"></span></div>`; }
  const own = new Map(); for (const i of rows) { const k = (i.set_code || "").toUpperCase(); (own.get(k) || own.set(k, new Set()).get(k)).add(i.number); }
  const list = SETS_LIST.filter(s => own.has(s.code) || IB.all).slice(0, IB.all ? 400 : 1000);
  return `<div class="row" style="margin:4px 0 12px"><span class="grow muted">${own.size} sets</span><label class="row small">Show all sets ${sw(IB.all, "IB.all=!IB.all;redraw()")}</label></div>
    <div class="grid2">${list.map(s => { const n = (own.get(s.code) || new Set()).size, pc = s.n ? Math.min(100, Math.round(n / s.n * 100)) : 0;
      return `<div class="setc" onclick="go('set','${esc(s.code)}')"><div class="si">${setIcon(s.code)}</div><div class="nm">${esc(s.name)}</div><div class="ct">${n} / ${s.n || "?"}</div><div class="bar" style="width:${pc}%"></div><div class="pc">${pc} %</div></div>`; }).join("")}</div>`;
}
async function folderMenu() {
  const key = route.arg, f = Store.get("folders", key), rows = ibRows(key);
  const items = [["csv", "download", "Export CSV (ManaBox format)"]];
  if (f?.kind === "wishlist" || f?.kind === "list") items.push(["tcg", "cart", "Copy TCGplayer Mass Entry list"]);
  items.push(["add", "add", "Add a card"]);
  if (f) items.push(["ren", "edit", "Rename"], ["kind", "folder", "Change type"], ["del", "trash", "Delete", "bad"]);
  const k = await menu("", items);
  if (k === "csv") exportRows(rows, f ? f.name : "Collection");
  else if (k === "tcg") tcgMassEntry(key);
  else if (k === "add") { const n = await ask("Add a card", "", "Card name"); if (n) folderAdd(n); }
  else if (k === "ren") renameFolder(key);
  else if (k === "kind") { const v = await pick("Type", ["binder", "box", "trade", "wishlist", "list"].map(x => [x, KIND_LABEL[x], icon(KIND_ICON[x])]), f.kind); if (v) { Store.save("folders", { ...f, kind: v }); redraw(); } }
  else if (k === "del") deleteFolder(key);
}
async function folderAdd(name) { const c = await Cards.named(name); if (!c) return toast("Card not found."); const fid = ["all", "none"].includes(route.arg) ? "" : route.arg; addSheet(c, { dest: isWish({ folder_id: fid }) ? "wishlist" : "collection", folder: fid }); }
async function renameFolder(id) { const f = Store.get("folders", id); const n = await ask("Rename", f.name); if (n) { Store.save("folders", { ...f, name: n }); redraw(); } }
async function deleteFolder(id) {
  const f = Store.get("folders", id);
  if (!await confirmBox(`Delete ${f.name}?`, f.kind === "wishlist" || f.kind === "list" ? "Its cards are removed too." : "The cards stay in your collection, just not in this binder.", "Delete")) return;
  for (const i of Store.rows("items").filter(i => i.folder_id === id)) f.kind === "wishlist" || f.kind === "list" ? Store.remove("items", i.id) : Store.save("items", { ...i, folder_id: null });
  Store.remove("folders", id); back();
}
function tcgMassEntry(id) { const t = ibRows(id).map(i => `${i.qty} ${i.name.split(" // ")[0]} [${(i.set_code || "").toUpperCase()}]`).join("\n"); navigator.clipboard?.writeText(t); toast("Copied: paste it at tcgplayer.com/massentry"); }
function collectionRows(folderId) { return ibRows(folderId === undefined ? "all" : folderId); }

/** One collection line: the card big, quantity, finish, condition, binder, tags, what you paid. */
function editItem(id) {
  const i = Store.get("items", id); if (!i) return;
  const st = { ...i, tags: [...(i.tags || [])] };
  const body = () => `<div class="row" style="gap:16px;align-items:flex-start"><div class="gc" style="width:120px;flex:none" onclick="closeSheet();go('card','${i.card_id}')"><div class="img" style="background-image:url('${cardImg(i.card_id)}')"></div></div>
      <div class="grow"><div style="font-size:20px;font-weight:600">${esc(i.name)}</div><div class="muted" style="margin:4px 0">${setIcon(i.set_code)} ${esc(i.set_name || i.set_code)} #${esc(i.number)}</div>
        <div style="font-size:22px">${money(i.price)}</div><button class="btn text" style="padding:0;margin-top:4px" data-a="card">Card page ›</button></div></div>
    <div class="row center" style="margin:14px 0"><button class="ib" data-q="-1">${icon("remove")}</button><span style="font-size:26px;min-width:44px;text-align:center">${st.qty}</span><button class="ib" data-q="1">${icon("add")}</button></div>
    <div class="row center wrap" style="gap:10px"><div class="seg">${FINISHES.map(([k, l]) => `<button class="${st.finish === k ? "on" : ""}" data-fin="${k}">${l}</button>`).join("")}</div>
      <div class="seg">${CONDITIONS.map(x => `<button class="${st.condition === x ? "on" : ""}" data-cond="${x}">${COND_SHORT[x]}</button>`).join("")}</div></div>
    <label class="f" style="margin-top:14px"><span>Binder / list</span><select id="ei_f"><option value="">None</option>${folders().filter(f => f.kind !== "deckfolder").map(f => `<option value="${f.id}" ${st.folder_id === f.id ? "selected" : ""}>${esc(f.name)} · ${KIND_LABEL[f.kind]}</option>`).join("")}</select></label>
    <label class="f"><span>Tags (comma separated)</span><input id="ei_t" value="${esc(st.tags.join(", "))}"></label>
    <div class="row" style="gap:10px"><label class="f grow"><span>Language</span><input id="ei_l" value="${esc(st.lang || "en")}"></label><label class="f grow"><span>Paid (each)</span><input id="ei_pp" inputmode="decimal" value="${st.purchase_price ?? ""}"></label></div>
    <label class="f"><span>Note</span><input id="ei_n" value="${esc(st.note || "")}"></label>
    <div class="row"><button class="btn text danger" data-a="del">${icon("trash")} Delete</button><span class="grow"></span><button class="btn text" data-a="x">Cancel</button><button class="btn primary" data-a="save">Save</button></div>`;
  const read = () => { st.folder_id = $("#ei_f").value || null; st.tags = $("#ei_t").value.split(",").map(x => x.trim()).filter(Boolean); st.note = $("#ei_n").value; st.lang = ($("#ei_l").value.trim() || "en").toLowerCase(); const pp = parseFloat($("#ei_pp").value); st.purchase_price = isNaN(pp) ? null : pp; };
  const d = sheet(body(), e => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.q) { read(); st.qty = Math.max(0, st.qty + +t.dataset.q); }
    else if (t.dataset.fin) { read(); st.finish = t.dataset.fin; }
    else if (t.dataset.cond) { read(); st.condition = t.dataset.cond; }
    else if (t.dataset.a === "x") return closeSheet();
    else if (t.dataset.a === "card") { closeSheet(); return go("card", i.card_id); }
    else if (t.dataset.a === "del") { Store.remove("items", id); closeSheet(); toast("Deleted."); return redraw(); }
    else if (t.dataset.a === "save") { read(); closeSheet(); if (st.qty <= 0) Store.remove("items", id); else Store.save("items", st); return redraw(); }
    else return;
    d.querySelector(".box").innerHTML = body();
  });
}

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

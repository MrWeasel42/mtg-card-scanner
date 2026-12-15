/* Router, header/nav, bottom sheet, card-name autocomplete, and the "add this card to…" sheet. */
"use strict";

const V = {};                 // views: V.name(arg) -> html; V.name.after?.(arg) runs after it's drawn
let route = { v: "home", arg: null }, history_ = [];
function go(v, arg = null, push = true) {
  if (push && (route.v !== v || route.arg !== arg)) history_.push(route);
  route = { v, arg }; location.hash = arg ? `${v}/${encodeURIComponent(arg)}` : v;
  draw(); window.scrollTo(0, 0);
}
function back() { const r = history_.pop(); if (r) { route = r; location.hash = r.arg ? `${r.v}/${encodeURIComponent(r.arg)}` : r.v; draw(); } else go("home", null, false); }
function draw() {
  if (!Sync.user && route.v !== "login") return drawShell(V.login());
  const html = V[route.v] ? V[route.v](route.arg) : V.home();
  drawShell(html);
  V[route.v]?.after?.(route.arg);
}
function redraw() { const y = window.scrollY; draw(); window.scrollTo(0, y); }
const NAV = () => PHONE
  ? [["home", "⌂", "Home"], ["search", "🔍", "Search"], ["scan", "📷", "Scan"], ["collection", "📚", "Collection"], ["decks", "🃏", "Decks"]]
  : [["home", "⌂", "Home"], ["search", "🔍", "Search"], ["collection", "📚", "Collection"], ["folders", "🗂", "Binders & lists"], ["decks", "🃏", "Decks"], ["import", "⇅", "Import / export"], ["settings", "⚙", "Account"]];
const TITLES = { home: "Schmidt TCG", search: "Search", card: "Card", collection: "Collection", folders: "Binders & lists", folder: "Binder",
  decks: "Decks", deck: "Deck", scan: "Scan cards", life: "Life", rules: "Rules", trade: "Trade", settings: "Settings", import: "Import / export", login: "Sign in" };
function drawShell(body) {
  const navKey = { card: "search", folder: "folders", deck: "decks" }[route.v] || route.v;
  const st = !Sync.user ? "" : Sync.busy ? `<span class="spinner" style="width:14px;height:14px;border-width:2px"></span> syncing`
    : Sync.error ? `<span class="bad" title="${esc(Sync.error)}">⚠ sync</span>` : navigator.onLine === false ? "offline" : Sync.last ? "✓ synced" : "";
  document.body.innerHTML = `<header class="top">${route.v !== "home" && history_.length ? `<button class="btn small" onclick="back()">‹</button>` : `<img src="icon-192.png" alt="">`}
      <div class="title">${esc(TITLES[route.v] || "Schmidt TCG")}</div><div class="sync" onclick="Sync.run()">${st}</div></header>
    <main>${body}</main>
    ${Sync.user ? `<nav class="tabs">${NAV().map(([k, i, l]) => `<button class="${navKey === k ? "on" : ""}" onclick="history_=[];go('${k}')"><span class="i">${i}</span>${l}</button>`).join("")}</nav>` : ""}
    <div id="toast" hidden></div>`;
}
Sync.on(() => { if (!Sync.user || route.v === "login") return draw(); drawShellSyncOnly(); });
function drawShellSyncOnly() {
  const s = $("header.top .sync"); if (!s) return;
  s.innerHTML = Sync.busy ? `<span class="spinner" style="width:14px;height:14px;border-width:2px"></span> syncing` : Sync.error ? `<span class="bad" title="${esc(Sync.error)}">⚠ sync</span>` : Sync.last ? "✓ synced" : "";
  if (!Sync.busy && ["home", "collection", "folders", "folder", "decks", "deck"].includes(route.v) && !document.activeElement?.matches("input,textarea,select") && !$("#sheet")) redraw();
}
window.addEventListener("hashchange", () => {
  const [v, a] = location.hash.slice(1).split("/");
  const arg = a ? decodeURIComponent(a) : null;
  if (v && (v !== route.v || arg !== route.arg)) { route = { v, arg }; draw(); }
});

// ------------------------------------------------------------------------------------------------ bottom sheet
function sheet(html, onclick) {
  closeSheet();
  const d = document.createElement("div"); d.id = "sheet";
  d.innerHTML = `<div class="box">${html}</div>`;
  d.addEventListener("click", e => { if (e.target === d) closeSheet(); else onclick?.(e); });
  document.body.appendChild(d);
  return d;
}
function closeSheet() { $("#sheet")?.remove(); }
function ask(title, value = "", placeholder = "") {
  return new Promise(ok => {
    sheet(`<h2 style="margin-top:0">${esc(title)}</h2><input id="askv" value="${esc(value)}" placeholder="${esc(placeholder)}"><div class="row" style="margin-top:12px"><button class="btn grow" data-a="0">Cancel</button><button class="btn primary grow" data-a="1">OK</button></div>`,
      e => { const b = e.target.closest("[data-a]"); if (!b) return; const v = $("#askv").value.trim(); closeSheet(); ok(b.dataset.a === "1" ? v : null); });
    setTimeout(() => $("#askv")?.focus(), 50);
  });
}
function confirmBox(title, text, yes = "OK") {
  return new Promise(ok => sheet(`<h2 style="margin-top:0">${esc(title)}</h2><p class="muted">${esc(text)}</p><div class="row"><button class="btn grow" data-a="0">Cancel</button><button class="btn primary grow" data-a="1">${esc(yes)}</button></div>`,
    e => { const b = e.target.closest("[data-a]"); if (b) { closeSheet(); ok(b.dataset.a === "1"); } }));
}

// ------------------------------------------------------------------------------------------------ card-name autocomplete
// <div class="sug" data-sug="id"><input id="id"><div class="drop" hidden></div></div>; on pick calls window[data-onpick](name)
function sugBox(id, placeholder, onpick, value = "") {
  return `<div class="sug" data-onpick="${onpick}"><input id="${id}" data-sugin autocomplete="off" placeholder="${esc(placeholder)}" value="${esc(value)}"><div class="drop" hidden></div></div>`;
}
let sugTimer = null;
document.addEventListener("input", e => {
  const inp = e.target.closest?.("[data-sugin]"); if (!inp) return;
  clearTimeout(sugTimer);
  sugTimer = setTimeout(async () => {
    const q = inp.value, drop = inp.parentElement.querySelector(".drop");
    const names = await Cards.autocomplete(q).catch(() => []);
    if (inp.value !== q) return;
    drop.innerHTML = names.map(n => `<div data-pick="${esc(n)}">${esc(n)}</div>`).join("");
    drop.hidden = !names.length;
  }, 180);
});
document.addEventListener("click", e => {
  const p = e.target.closest?.("[data-pick]");
  if (p) { const box = p.closest(".sug"), inp = box.querySelector("input"); box.querySelector(".drop").hidden = true; inp.value = ""; window[box.dataset.onpick]?.(p.dataset.pick); return; }
  if (!e.target.closest?.(".sug")) $$(".sug .drop").forEach(d => d.hidden = true);
});
document.addEventListener("keydown", e => {
  const inp = e.target.closest?.("[data-sugin]"); if (!inp || e.key !== "Enter") return;
  e.preventDefault(); const first = inp.parentElement.querySelector("[data-pick]");
  const box = inp.closest(".sug"); const name = first ? first.dataset.pick : inp.value.trim();
  if (name) { inp.value = ""; box.querySelector(".drop").hidden = true; window[box.dataset.onpick]?.(name); }
});

// ------------------------------------------------------------------------------------------------ helpers shared by views
const FINISHES = [["nonfoil", "Non-foil"], ["foil", "Foil"], ["etched", "Etched"]];
const CONDITIONS = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"];
const COND_SHORT = { "Near Mint": "NM", "Lightly Played": "LP", "Moderately Played": "MP", "Heavily Played": "HP", "Damaged": "DMG" };
const folders = kind => Store.rows("folders").filter(f => !kind || f.kind === kind).sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name));
const folderName = id => Store.get("folders", id)?.name || "";
const KIND_LABEL = { binder: "Binder", list: "List", wishlist: "Wishlist", box: "Box", trade: "Trade binder", deckfolder: "Deck folder" };
function itemFromCard(c, extra = {}) {
  return { card_id: c.id, name: c.name, set_code: c.setCode, set_name: c.setName || "", number: c.number || "", rarity: c.rarity || "",
    type_line: c.typeLine || "", mana_value: c.manaValue ?? null, colors: c.colors || "", lang: c.lang || "en",
    price: Cards.price(c, extra.finish || "nonfoil") ?? null, ...extra };
}
/** Add copies of a card: merges into an existing line with the same printing, finish, condition and folder. */
function addCopies(c, { qty = 1, finish = "nonfoil", condition = "Near Mint", folder_id = null, source = PHONE ? "phone" : "web", tags = [] } = {}) {
  const same = Store.rows("items").find(i => i.card_id === c.id && i.finish === finish && i.condition === condition && (i.folder_id || null) === (folder_id || null));
  if (same) return Store.save("items", { ...same, qty: same.qty + qty });
  return Store.save("items", itemFromCard(c, { qty, finish, condition, folder_id, source, tags }));
}
/** The "Add to…" sheet: collection (a binder/box), wishlist or a deck. */
function addSheet(c, preset = {}) {
  const fs = folders().filter(f => f.kind !== "deckfolder"), decks = Store.rows("decks").sort((a, b) => a.name.localeCompare(b.name));
  const st = { qty: 1, finish: c.finishes?.includes("nonfoil") || !c.finishes?.length ? "nonfoil" : c.finishes[0], condition: "Near Mint", dest: preset.dest || "collection", folder: preset.folder || "", deck: preset.deck || "" };
  const body = () => `<div class="row"><div class="thumb" style="background-image:url('${esc(c.image)}')"></div><div class="grow"><b>${esc(c.name)}</b><div class="muted small">${esc(c.setCode)} #${esc(c.number)} · ${money(Cards.price(c, st.finish))}</div></div></div>
    <h3>Add to</h3><div class="seg">${[["collection", "Collection"], ["wishlist", "Wishlist"], ["deck", "Deck"]].map(([k, l]) => `<button class="${st.dest === k ? "on" : ""}" data-dest="${k}">${l}</button>`).join("")}</div>
    ${st.dest === "deck" ? `<label class="f" style="margin-top:10px"><span>Deck</span><select id="as_deck">${decks.map(d => `<option value="${d.id}" ${st.deck === d.id ? "selected" : ""}>${esc(d.name)}</option>`).join("")}<option value="new">＋ New deck…</option></select></label>`
      : `<label class="f" style="margin-top:10px"><span>${st.dest === "wishlist" ? "Wishlist" : "Binder / box (optional)"}</span><select id="as_folder"><option value="">${st.dest === "wishlist" ? "Wishlist" : "No binder (just the collection)"}</option>${fs.filter(f => st.dest === "wishlist" ? f.kind === "wishlist" : f.kind !== "wishlist").map(f => `<option value="${f.id}" ${st.folder === f.id ? "selected" : ""}>${esc(f.name)} · ${KIND_LABEL[f.kind]}</option>`).join("")}<option value="new">＋ New…</option></select></label>`}
    <div class="row wrap"><div class="seg">${[1, 2, 3, 4].map(n => `<button class="${st.qty === n ? "on" : ""}" data-qty="${n}">${n}</button>`).join("")}</div>
      ${st.dest !== "deck" ? `<div class="seg">${FINISHES.filter(([k]) => !c.finishes?.length || c.finishes.includes(k)).map(([k, l]) => `<button class="${st.finish === k ? "on" : ""}" data-fin="${k}">${l}</button>`).join("")}</div>` : ""}</div>
    ${st.dest === "collection" ? `<div class="seg" style="margin-top:8px">${CONDITIONS.map(x => `<button class="${st.condition === x ? "on" : ""}" data-cond="${x}">${COND_SHORT[x]}</button>`).join("")}</div>` : ""}
    <div class="row" style="margin-top:14px"><button class="btn grow" data-a="cancel">Cancel</button><button class="btn primary grow" data-a="add">Add ${st.qty}</button></div>`;
  const d = sheet(body(), async e => {
    const t = e.target.closest("button"); if (!t) return;
    const sel = () => { st.folder = $("#as_folder")?.value ?? st.folder; st.deck = $("#as_deck")?.value ?? st.deck; };
    if (t.dataset.dest) { sel(); st.dest = t.dataset.dest; }
    else if (t.dataset.qty) { sel(); st.qty = +t.dataset.qty; }
    else if (t.dataset.fin) { sel(); st.finish = t.dataset.fin; }
    else if (t.dataset.cond) { sel(); st.condition = t.dataset.cond; }
    else if (t.dataset.a === "cancel") return closeSheet();
    else if (t.dataset.a === "add") {
      sel(); closeSheet();
      if (st.dest === "deck") {
        let id = st.deck;
        if (id === "new" || !id) { const n = await ask("New deck name"); if (!n) return; id = Store.save("decks", { name: n, format: "commander" }).id; }
        deckAdd(id, c, st.qty); toast(`Added to ${Store.get("decks", id).name}`);
      } else {
        let fid = st.folder;
        if (fid === "new" || (st.dest === "wishlist" && !fid && !folders("wishlist").length)) {
          const n = fid === "new" ? await ask(st.dest === "wishlist" ? "New wishlist name" : "New binder name") : "Wishlist"; if (!n) return;
          fid = Store.save("folders", { name: n, kind: st.dest === "wishlist" ? "wishlist" : "binder" }).id;
        } else if (st.dest === "wishlist" && !fid) fid = folders("wishlist")[0].id;
        addCopies(c, { qty: st.qty, finish: st.finish, condition: st.condition, folder_id: fid || null });
        toast(`Added ${st.qty}× ${c.name}${fid ? " to " + folderName(fid) : " to your collection"}`);
      }
      preset.done?.();
      return;
    } else return;
    d.querySelector(".box").innerHTML = body();
  });
}
function cardTile(c, extra = "") {
  return `<div class="card" onclick="go('card','${c.id}')"><div class="img" style="background-image:url('${esc(c.image)}')"></div><div class="n">${esc(c.name)}</div><div class="p">${money(Cards.price(c))} ${extra}</div></div>`;
}
function flipCard(front, back) {
  return `<div class="flip"><div class="in"><div class="face" style="background-image:url('${esc(front)}')"></div><div class="face b" style="background-image:url('${esc(back || "")}')"></div></div>${back ? `<button class="fb" onclick="this.closest('.flip').classList.toggle('on')">⟳</button>` : ""}</div>`;
}
function download(name, text, type = "text/csv") {
  if (PHONE && NativeBridge.saveFile) { NativeBridge.saveFile(name, text); return; }
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
}
const csvCell = x => { const s = String(x ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCsv = rows => rows.map(r => r.map(csvCell).join(",")).join("\n");
function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

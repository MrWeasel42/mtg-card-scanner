/* Game night (phone app): scanner, life counter, rules (search + on-phone AI answers), trade. */
"use strict";

// ------------------------------------------------------------------------------------------------ scanner
// The camera screen is native (fast OCR on the phone, works offline). It hands back the cards it read; here you check
// them and send them to the collection, a binder, the wishlist or a deck.
let SC = { list: [], dest: "collection", folder: "", deck: "", finish: "nonfoil", condition: "Near Mint" };
window.onNative = (ev, data) => {
  try { data = typeof data === "string" ? JSON.parse(data) : data; } catch { /* plain */ }
  if (ev === "scan") { scanResults(data); }
  else if (ev === "insets") setInsets(data);
  else if (ev === "catalog" || ev === "rules") { if (route.v === "settings" || route.v === "home") redraw(); if (data?.message) toast(data.message, 4000); }
  else if (ev === "ask") { RU.answer = data; RU.asking = false; redraw(); }
  else if (ev === "back") {
    if ($("#sheet")) closeSheet();
    else if ($(".life")) { $(".life").remove(); LF.open = false; lifeSave(); go("life"); }
    else if (route.v === "home" || route.v === "login") NativeBridge.exit();
    else back();
  }
};
SC.opt = (() => { try { return { preferFoil: false, showValue: true, ignoreLow: false, showOwned: true, ...JSON.parse(localStorage.getItem("scanOpt") || "{}") }; } catch { return { preferFoil: false, showValue: true, ignoreLow: false, showOwned: true }; } })();
SC.lang = "en"; SC.target = null;
const scanSaveOpt = () => { try { localStorage.setItem("scanOpt", JSON.stringify(SC.opt)); } catch { /* full */ } };
/** Cards the camera read. They go to the scan list, or straight into one side of a trade when scanning from the trade. */
async function scanResults(cards) {
  const ids = (cards || []).map(c => c.id).filter(Boolean);
  const m = await Cards.getMany(ids);
  const t = SC.target; SC.target = null;
  if (t && t.startsWith("trade:")) {
    const side = +t.slice(6);
    for (const s of cards || []) { const c = m.get(s.id); if (c) tradePush(side, c, s.foil ? "foil" : "nonfoil", s.sure === false); }
    if (route.v !== "trade") go("trade"); else redraw();
    if (cards?.length) toast(`Added ${cards.length} to ${TR.names[side]}`);
    return;
  }
  for (const s of cards || []) { const c = m.get(s.id); if (!c) continue;
    const finish = s.foil ? "foil" : SC.opt.preferFoil && c.finishes?.includes("foil") ? "foil" : SC.finish;
    SC.list.unshift({ c, qty: 1, finish, condition: SC.condition, lang: SC.lang, sure: s.sure !== false }); }
  if (route.v !== "scan") go("scan"); else redraw();
}
const scanTotal = () => SC.list.reduce((t, x) => { const p = Cards.price(x.c, x.finish) || 0; return t + (SC.opt.ignoreLow && p < 1 ? 0 : p * x.qty); }, 0);
V.scan = arg => {
  if (arg && arg.startsWith("deck:") && !SC.deck) { SC.dest = "deck"; SC.deck = arg.slice(5); }
  const n = SC.list.reduce((t, x) => t + x.qty, 0), owned = SC.opt.showOwned ? ownedMap() : null;
  return `<div class="camzone">${SC.opt.showValue ? `<div class="val">${money(scanTotal())}</div>` : ""}
      <div class="tools"><button class="ib" onclick="scanCommitSheet()" title="Add them to…">${icon("download")}</button><button class="ib" onclick="scanSettings()">${icon("settings")}</button></div>
      ${PHONE ? `<button class="go" onclick="startScan()">${icon("camera")}Scan</button>` : `<div class="muted" style="text-align:center;padding:0 30px">Scanning uses the phone's camera: open this in the Schmidt TCG phone app.</div>`}
      <div class="defs"><button onclick="scanDef('finish')">${FINISHES.find(f => f[0] === SC.finish)[1]}</button><button onclick="scanDef('cond')">${COND_SHORT[SC.condition]}</button><button onclick="scanDef('lang')">${SC.lang.toUpperCase()}</button></div></div>
    <div class="scansheet"><div class="sbar"><div class="grow">${sugBox("scadd", "Search cards", "scanAddName")}</div><button class="ib" onclick="$('#scadd').focus()">${icon("add")}</button></div>
      ${!n ? `<div class="bigc"><svg viewBox="0 0 24 24" width="74" height="74"><path fill="#ccc" d="M12 2 3 7v10l9 5 9-5V7z" opacity=".25"/><path fill="#f5c542" d="M12 2l4.5 2.5-4.5 2.5-4.5-2.5z"/><path fill="#4f7df7" d="M21 7v5l-4.5-2.5V4.5z"/><path fill="#e8473f" d="M12 22l-4.5-2.5 4.5-2.5 4.5 2.5z"/><path fill="#55c24a" d="M3 7v5l4.5-2.5V4.5z"/></svg><b>0 cards scanned</b></div>`
        : `<div class="row" style="margin:8px 2px"><div class="grow muted">${n} card${n === 1 ? "" : "s"} scanned</div><button class="btn text danger" onclick="scanClear()">Clear</button><button class="btn tonal small" onclick="scanCommitSheet()">${icon("check", "s")} Add all</button></div>
          ${SC.list.map((x, i) => { const p = Cards.price(x.c, x.finish); return `<div class="dline"><div class="art" style="background-image:url('${esc(artCrop(x.c.image))}')" onclick="viewCard(SC.list[${i}].c,SC.list[${i}].finish)">${p != null ? `<span class="badge p">${x.finish !== "nonfoil" ? `<span class="fbadge">F</span>` : ""}${moneyK(p)}</span>` : ""}</div>
            <div class="info" onclick="scanFix(${i})"><div class="n">${esc(x.c.name)}</div><div class="muted" style="margin-top:2px">${setIcon(x.c.setCode)} ${esc(x.c.setCode)} #${esc(x.c.number)} · ${COND_SHORT[x.condition] || ""}${x.lang !== "en" ? " · " + esc(x.lang.toUpperCase()) : ""}</div>
              ${x.sure ? "" : `<span class="tag gold" style="margin-top:4px">check printing</span>`}${owned?.get(x.c.name) ? `<span class="ownchip ok" style="margin-top:4px">${icon("inbox", "s")} own ${owned.get(x.c.name)}</span>` : ""}</div>
            <div class="qc"><div class="q"><button class="ib" onclick="scanQty(${i},-1)">${icon("remove")}</button><b>${x.qty}</b><button class="ib" onclick="scanQty(${i},1)">${icon("add")}</button></div></div></div>`; }).join("")}`}
      <div style="height:30px"></div></div>`;
};
V.scan.after = () => {};
function scanQty(i, d) { const x = SC.list[i]; x.qty += d; if (x.qty <= 0) SC.list.splice(i, 1); redraw(); }
async function scanClear() { if (await confirmBox("Clear the scanned cards?", "They haven't been added anywhere yet.", "Clear")) { SC.list = []; redraw(); } }
async function scanDef(k) {
  if (k === "finish") { const v = await pick("Finish for new scans", FINISHES, SC.finish); if (v) SC.finish = v; }
  if (k === "cond") { const v = await pick("Condition for new scans", CONDITIONS.map(c => [c, c]), SC.condition); if (v) SC.condition = v; }
  if (k === "lang") { const v = await pick("Language for new scans", LANGS.filter(l => l[0] !== "any"), SC.lang); if (v) SC.lang = v; }
  redraw();
}
function scanSettings() {
  const row = (k, l, sub = "") => `<div class="togrow" style="font-weight:500"><span>${l}${sub ? `<br><small>${sub}</small>` : ""}</span>${cb(SC.opt[k], `SC.opt.${k}=!SC.opt.${k};scanSaveOpt();this.classList.toggle('on')`)}</div>`;
  sheet(`<div class="shead" style="margin:-14px -18px 10px">Settings</div><div class="hd muted" style="font-size:18px">Filters</div>${row("preferFoil", "Prefer foil if possible")}
    <div class="hd muted" style="font-size:18px">On screen</div>${row("showValue", "Display total value")}${row("ignoreLow", "Ignore low values (< $1)")}${row("showOwned", "Display copies in collection")}
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn primary" onclick="closeSheet();redraw()">Done</button></div>`);
}
async function scanAddName(name) {
  const c = await Cards.named(name); if (!c) return toast("Card not found.");
  addSheet(c, { noDest: true, addLabel: "Add to scans", done: (c2, st) => { SC.list.unshift({ c: c2, qty: st.qty, finish: st.finish, condition: SC.condition, lang: SC.lang, sure: true }); redraw(); } });
}
function startScan(target = null) { SC.target = target; NativeBridge.scanStart(Cards.offline() ? "offline" : "online"); }
async function scanFix(i) {
  const x = SC.list[i];
  addSheet(x.c, { noDest: true, addLabel: "Save", done: (c2, st) => { Object.assign(x, { c: c2, qty: st.qty, finish: st.finish, sure: true }); redraw(); } });
}
function scanCommitSheet() {
  if (!SC.list.length) return toast("Nothing scanned yet.");
  const n = SC.list.reduce((t, x) => t + x.qty, 0);
  const body = () => `<div class="shead" style="margin:-14px -18px 10px">Add ${n} card${n === 1 ? "" : "s"} to</div>
    <div class="tabbar" style="margin:0 -18px 14px">${[["collection", "Collection"], ["wishlist", "Wishlist"], ["deck", "Deck"], ["trade", "Trade"]].map(([k, l]) => `<button class="${SC.dest === k ? "on" : ""}" data-d="${k}">${l}</button>`).join("")}</div>
    ${SC.dest === "deck" ? `<label class="f"><span>Deck</span><select id="scd">${Store.rows("decks").map(d => `<option value="${d.id}" ${SC.deck === d.id ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select></label>`
      : SC.dest === "collection" ? `<label class="f"><span>Binder or box</span><select id="scf"><option value="">None (just the collection)</option>${folders().filter(f => !["wishlist", "deckfolder", "list"].includes(f.kind)).map(f => `<option value="${f.id}" ${SC.folder === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>`
      : SC.dest === "trade" ? `<div class="seg">${TR.names.map((nm, k) => `<button class="${TR.active === k ? "on" : ""}" data-side="${k}">${esc(nm)}</button>`).join("")}</div>` : `<p class="muted">They go on your wishlist.</p>`}
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn text" data-x="1">Cancel</button><button class="btn primary" data-go="1">${icon("check")} Add</button></div>`;
  const d = sheet(body(), e => {
    const t = e.target.closest("[data-d],[data-side],[data-x],[data-go]"); if (!t) return;
    SC.deck = $("#scd")?.value ?? SC.deck; SC.folder = $("#scf")?.value ?? SC.folder;
    if (t.dataset.x) return closeSheet();
    if (t.dataset.d) SC.dest = t.dataset.d; else if (t.dataset.side) TR.active = +t.dataset.side;
    else if (t.dataset.go) { closeSheet(); return scanCommit(); }
    d.querySelector(".box").innerHTML = body();
  });
}
function scanCommit() {
  const n = SC.list.reduce((t, x) => t + x.qty, 0);
  if (SC.dest === "trade") { for (const x of SC.list) for (let k = 0; k < x.qty; k++) tradePush(TR.active, x.c, x.finish); SC.list = []; return go("trade"); }
  if (SC.dest === "deck") { const id = SC.deck || Store.rows("decks")[0]?.id; if (!id) return toast("Make a deck first."); for (const x of SC.list) deckAdd(id, x.c, x.qty); toast(`Added ${n} cards to ${Store.get("decks", id).name}`); }
  else { const fid = SC.dest === "wishlist" ? wishFolder() : SC.folder || null;
    for (const x of SC.list) { const it = addCopies(x.c, { qty: x.qty, finish: x.finish, condition: x.condition || SC.condition, folder_id: fid }); if (x.lang && x.lang !== "en") Store.save("items", { ...it, lang: x.lang }); }
    toast(`Added ${n} cards${fid ? " to " + folderName(fid) : ""}.`); }
  SC.list = []; redraw();
}

// ------------------------------------------------------------------------------------------------ life counter
const LF_COLORS = ["#2a6f97", "#9d4edd", "#d1495b", "#2a9d8f", "#e9a03b", "#6a994e"];
let LF = JSON.parse(localStorage.getItem("life") || "null") || { n: 2, start: 20, p: [], open: false };
function lifeReset(n = LF.n, start = LF.start) {
  LF = { n, start, open: true, p: Array.from({ length: n }, (_, i) => ({ name: `Player ${i + 1}`, life: start, poison: 0, cmd: Array(n).fill(0), color: LF_COLORS[i] })), turn: 0, started: Date.now() };
  lifeSave();
}
const lifeSave = () => { try { localStorage.setItem("life", JSON.stringify(LF)); } catch { /* full */ } };
V.life = () => {
  if (!LF.p.length) lifeReset(2, 20);
  return `<div class="panel"><h2 style="margin-top:0">New game</h2><div class="hd" style="margin-top:4px">Players</div><div class="chips">${[2, 3, 4, 5, 6].map(n => `<button class="chip ${LF.n === n ? "on" : ""}" onclick="LF.n=${n};redraw()">${n}</button>`).join("")}</div>
      <div class="hd">Starting life</div><div class="chips">${[20, 30, 40].map(s => `<button class="chip ${LF.start === s ? "on" : ""}" onclick="LF.start=${s};redraw()">${s}</button>`).join("")}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary big grow" onclick="lifeReset();lifeOpen()">Start</button>${LF.p.some(p => p.life !== LF.start) ? `<button class="btn big grow" onclick="lifeOpen()">Resume game</button>` : ""}</div></div>
    <div class="panel small muted">Tap the left or right half of a player to lose or gain 1; hold to change by 10. The ⚔ button tracks commander damage and poison; 🎲 rolls dice and flips coins.</div>`;
};
function lifeOpen() { LF.open = true; lifeSave(); lifeDraw(); }
function lifeDraw() {
  const n = LF.p.length, cols = n <= 2 ? 1 : 2, rows = Math.ceil(n / cols);
  let el = $(".life"); if (!el) { el = document.createElement("div"); el.className = "life"; document.body.appendChild(el); }
  el.style.gridTemplateColumns = `repeat(${cols},1fr)`; el.style.gridTemplateRows = `repeat(${rows},1fr)`;
  el.innerHTML = LF.p.map((p, i) => { const flip = (cols === 1 && i === 0) || (cols === 2 && i < cols && n > 2);
    const cmdMax = Math.max(0, ...p.cmd);
    return `<div class="p ${flip ? "rot" : ""}" style="background:${p.color}${n % 2 && i === n - 1 && cols === 2 ? ";grid-column:span 2" : ""}">
      <div class="nm">${esc(p.name)}</div><div class="v">${p.life}</div><div class="delta" id="ld${i}"></div>
      <button class="minus" data-l="${i}" data-d="-1">−</button><button class="plus" data-l="${i}" data-d="1">＋</button>
      <div class="ex">${p.poison ? `<span>☠ ${p.poison}</span>` : ""}${cmdMax ? `<span>⚔ ${cmdMax}</span>` : ""}</div></div>`; }).join("")
    + `<div class="mid"><button data-m="menu">⚔</button><button data-m="dice">🎲</button><button data-m="close">✕</button></div>`;
  let hold = null, pending = {};
  el.onpointerdown = e => { const b = e.target.closest("[data-l]"); if (!b) return; hold = setTimeout(() => { hold = "long"; bump(+b.dataset.l, +b.dataset.d * 10); }, 500); };
  el.onpointerup = e => { const b = e.target.closest("[data-l]"); if (hold === "long") { hold = null; return; } clearTimeout(hold); hold = null; if (b) bump(+b.dataset.l, +b.dataset.d); };
  el.onclick = e => { const m = e.target.closest("[data-m]"); if (!m) return; if (m.dataset.m === "close") { LF.open = false; lifeSave(); el.remove(); go("life"); } else if (m.dataset.m === "dice") lifeDice(); else lifeMenu(); };
  function bump(i, d) {
    LF.p[i].life += d; lifeSave();
    el.querySelectorAll(".p .v")[i].textContent = LF.p[i].life;
    pending[i] = (pending[i] || 0) + d; const dl = $("#ld" + i); dl.textContent = (pending[i] > 0 ? "+" : "") + pending[i];
    clearTimeout(bump["t" + i]); bump["t" + i] = setTimeout(() => { pending[i] = 0; dl.textContent = ""; }, 1500);
  }
}
function lifeMenu() {
  const body = () => `<h2 style="margin-top:0">Commander damage & poison</h2>${LF.p.map((p, i) => `<div class="panel" style="border-left:6px solid ${p.color}"><div class="row"><input value="${esc(p.name)}" data-nm="${i}" style="font-weight:700"><span class="tag">${p.life}</span></div>
      <div class="row wrap small" style="margin-top:6px">☠ Poison <button class="btn small" data-pz="${i}" data-d="-1">−</button><b>${p.poison}</b><button class="btn small" data-pz="${i}" data-d="1">＋</button>${p.poison >= 10 ? `<span class="bad">dead</span>` : ""}</div>
      ${LF.p.map((q, j) => j === i ? "" : `<div class="row small" style="margin-top:4px"><span class="grow">⚔ from ${esc(q.name)}</span><button class="btn small" data-cd="${i},${j}" data-d="-1">−</button><b style="width:28px;text-align:center">${p.cmd[j]}</b><button class="btn small" data-cd="${i},${j}" data-d="1">＋</button>${p.cmd[j] >= 21 ? `<span class="bad">dead</span>` : ""}</div>`).join("")}</div>`).join("")}
    <p class="muted small">Commander damage also takes the same amount of life.</p><div class="row"><button class="btn grow" data-x="reset">Reset game</button><button class="btn primary grow" data-x="close">Done</button></div>`;
  const d = sheet(body(), e => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.pz) LF.p[+t.dataset.pz].poison = Math.max(0, LF.p[+t.dataset.pz].poison + +t.dataset.d);
    else if (t.dataset.cd) { const [i, j] = t.dataset.cd.split(",").map(Number), dd = +t.dataset.d; if (LF.p[i].cmd[j] + dd >= 0) { LF.p[i].cmd[j] += dd; LF.p[i].life -= dd; } }
    else if (t.dataset.x === "reset") { lifeReset(); closeSheet(); return lifeDraw(); }
    else if (t.dataset.x === "close") { closeSheet(); return lifeDraw(); }
    lifeSave(); d.querySelector(".box").innerHTML = body();
  });
  d.addEventListener("change", e => { const i = e.target.dataset?.nm; if (i != null) { LF.p[+i].name = e.target.value; lifeSave(); } });
}
function lifeDice() {
  const roll = s => 1 + Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * s);
  sheet(`<h2 style="margin-top:0">Dice</h2><div class="row wrap">${[["Coin", 2], ["d6", 6], ["d20", 20], ["Pick a player", LF.p.length]].map(([l, s]) => `<button class="btn big" data-s="${s}" data-l="${l}">${l}</button>`).join("")}</div><div id="dr" style="font-size:48px;font-weight:800;text-align:center;margin:20px 0">—</div>`,
    e => { const b = e.target.closest("[data-s]"); if (!b) return; const r = roll(+b.dataset.s); $("#dr").textContent = b.dataset.l === "Coin" ? (r === 1 ? "Heads" : "Tails") : b.dataset.l === "Pick a player" ? LF.p[r - 1].name : r; });
}

// ------------------------------------------------------------------------------------------------ rules
let RU = { q: "", hits: null, card: null, answer: null, asking: false, text: null };
function rulesText() {
  if (RU.text) return RU.text;
  const t = PHONE && NativeBridge.rulesText ? NativeBridge.rulesText() : "";
  if (!t) return null;
  // one entry per numbered rule: "702.85a ..." and glossary terms
  const lines = t.split(/\r?\n/), out = []; let gl = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim(); if (!l) continue;
    if (/^Glossary$/i.test(l) && i > 500) { gl = true; continue; }
    if (/^Credits$/i.test(l) && gl) break;
    const m = l.match(/^(\d{3}(?:\.\d+[a-z]?)?)\.?\s+(.*)$/);
    if (m && !gl) out.push({ id: m[1], text: m[2] });
    else if (gl) { if (lines[i + 1]?.trim() && !/^\d/.test(l) && l.length < 60 && !/[.:]$/.test(l)) out.push({ id: l, text: lines[i + 1].trim(), glossary: true }); }
    else if (out.length) out[out.length - 1].text += "\n" + l;
  }
  RU.text = out; return out;
}
const STOP = new Set("a an the is are do does can i you my it its to of in on at if when what how with and or for be that this from by as your their they there have has into".split(" "));
function rulesSearch(q) {
  const rules = rulesText(); if (!rules) return [];
  const words = q.toLowerCase().replace(/[^\w\s.']/g, " ").split(/\s+/).filter(w => w && !STOP.has(w));
  if (!words.length) return [];
  const direct = q.trim().match(/^\d{3}(\.\d+[a-z]?)?$/);
  if (direct) return rules.filter(r => r.id.startsWith(q.trim())).slice(0, 30);
  const stems = words.map(w => w.replace(/(ing|ed|es|s)$/, "")).filter(w => w.length > 1);
  const scored = [];
  for (const r of rules) {
    const t = r.text.toLowerCase(); let s = 0, hit = 0;
    for (const w of stems) { const k = t.split(w).length - 1; if (k) { hit++; s += Math.min(k, 3) * (w.length > 5 ? 2 : 1); } }
    if (!hit) continue;
    s += hit * hit * 3 + (r.glossary && stems.some(w => r.id.toLowerCase().includes(w)) ? 25 : 0) + (hit === stems.length ? 10 : 0);
    if (r.id.length <= 6) s += 2;
    scored.push([s, r]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, 25).map(x => x[1]);
}
V.rules = () => {
  const has = !!rulesText();
  const hl = t => { let h = esc(t); for (const w of RU.q.toLowerCase().split(/\s+/).filter(w => w.length > 3 && !STOP.has(w))) h = h.replace(new RegExp(`(${w.replace(/[^\w]/g, "")})`, "ig"), "<mark>$1</mark>"); return h; };
  const ai = PHONE && NativeBridge.aiStatus ? NativeBridge.aiStatus() : "unavailable";
  return `<div class="row"><input class="grow" id="rq" placeholder="Ask or search: can I respond to cascade? / deathtouch trample / 702.85" value="${esc(RU.q)}"><button class="btn primary" onclick="rulesGo()">Go</button></div>
    <div class="row wrap small muted" style="margin:6px 0 10px">${sugBox("rcard", "…or a card's rulings: type its name", "rulesCard")}</div>
    ${!has ? `<div class="panel">${PHONE ? `The rules aren't on this phone yet. <button class="btn small" onclick="NativeBridge.rulesDownload();toast('Downloading the rules…')">⇩ Download them</button>` : "Rules search is in the phone app."}</div>` : ""}
    ${RU.asking ? `<div class="panel"><span class="spinner"></span> Thinking (on the phone)…</div>` : RU.answer ? `<div class="panel" style="border-color:var(--teal)"><h3 style="margin-top:0">🤖 Answer (Gemini Nano, on this phone)</h3><div class="ruletext">${esc(RU.answer.text || RU.answer.error || "")}</div>
      <p class="muted small" style="margin-bottom:0">AI can be wrong: the rules below are what it read. A judge has the final word.</p></div>` : ""}
    ${RU.card ? `<div class="panel"><h3 style="margin-top:0">${esc(RU.card.c.name)}</h3><div class="ruletext small">${mana(RU.card.c.oracleText)}</div>${RU.card.r.length ? RU.card.r.map(r => `<p class="small"><b>${esc(r.date)}</b> ${mana(r.text)}</p>`).join("") : `<p class="small muted">No rulings.</p>`}</div>` : ""}
    ${RU.hits ? (RU.hits.length ? RU.hits.map(r => `<div class="panel"><b>${esc(r.id)}</b><div class="ruletext small">${hl(r.text)}</div></div>`).join("") : `<div class="empty">No rules match.</div>`) : ""}
    ${has && ai !== "available" && ai !== "unavailable" ? `<p class="muted small">AI answers: ${esc(ai)}</p>` : ""}`;
};
V.rules.after = () => { $("#rq").addEventListener("keydown", e => { if (e.key === "Enter") rulesGo(); }); };
async function rulesCard(name) { const c = await Cards.named(name); if (c) { RU.card = { c, r: await Cards.rulings(c) }; redraw(); } }
function rulesGo() {
  RU.q = $("#rq").value.trim(); if (!RU.q) return;
  RU.hits = rulesSearch(RU.q); RU.answer = null;
  const question = /\?|^(can|does|do|is|how|what|when|if|who|why|will)\b/i.test(RU.q);
  if (question && PHONE && NativeBridge.aiStatus && NativeBridge.aiStatus() === "available" && RU.hits.length) {
    RU.asking = true;
    const ctx = RU.hits.slice(0, 8).map(r => `${r.id} ${r.text}`.slice(0, 700)).join("\n");
    const card = RU.card ? `\nCard: ${RU.card.c.name}: ${RU.card.c.oracleText}\n` : "";
    NativeBridge.ask(`You are a Magic: The Gathering rules judge. Answer the player's question in 2-4 short sentences using ONLY these Comprehensive Rules excerpts, and cite the rule numbers you used. If the excerpts don't answer it, say so.\n\nRules:\n${ctx}\n${card}\nQuestion: ${RU.q}\nAnswer:`);
  }
  redraw();
}

// ------------------------------------------------------------------------------------------------ trade
// Two sides, any number of cards each, added by search or by scanning straight into a side; cash on either side;
// prices from TCGplayer (USD) or Cardmarket (EUR). The difference shows who is ahead and by how much, and "Do the
// trade" can update your collection.
let TR = (() => { try { const t = JSON.parse(localStorage.getItem("trade") || "null"); if (t?.sides) return { ...t, sides: t.sides.map(s => s.filter(x => x.c)) }; } catch { /* fresh */ } return null; })()
  || { sides: [[], []], cash: [0, 0], src: "tcg", names: ["You give", "You get"], active: 0 };
const tradeSave = () => { try { localStorage.setItem("trade", JSON.stringify(TR)); } catch { /* full */ } };
const TR_SRC = [["tcg", "TCGplayer market (USD)", "$"], ["tcglow", "TCGplayer, foils at normal price", "$"], ["cm", "Cardmarket (EUR)", "€"]];
const trCur = () => TR_SRC.find(s => s[0] === TR.src)[2];
const trMoney = v => v == null ? "–" : trCur() + (v >= 1000 ? Math.round(v).toLocaleString() : v.toFixed(2));
function trPrice(x) {
  const p = x.c.prices || {};
  if (TR.src === "cm") return x.finish !== "nonfoil" ? p.eur_foil ?? p.eur ?? null : p.eur ?? p.eur_foil ?? null;
  if (TR.src === "tcglow") return p.usd ?? p.usd_foil ?? null;
  return Cards.price(x.c, x.finish) ?? null;
}
const trSide = i => TR.sides[i].reduce((t, x) => t + (trPrice(x) || 0) * x.qty, 0) + (+TR.cash[i] || 0);
function tradePush(side, c, finish = "nonfoil", check = false) {
  const same = TR.sides[side].find(x => x.c.id === c.id && x.finish === finish);
  if (same) same.qty++; else TR.sides[side].push({ c, qty: 1, finish, check });
  tradeSave(); if (TR.src === "cm") tradeFillEur();
}
V.trade = () => {
  const a = trSide(0), b = trSide(1), diff = b - a;
  const missing = TR.sides.flat().filter(x => trPrice(x) == null).length;
  const col = i => `<div class="trcol">${TR.sides[i].map((x, k) => { const p = trPrice(x); return `<div class="trline" onclick="tradeEdit(${i},${k})"><div class="thumb" style="background-image:url('${esc(x.c.image)}')"></div>
      <div class="grow" style="min-width:0"><div class="n">${esc(x.c.name)}${x.finish !== "nonfoil" ? ` <span class="fbadge">F</span>` : ""}</div><div class="s">${setIcon(x.c.setCode)} ${esc(x.c.setCode)} #${esc(x.c.number)}${x.check ? ` <span class="warn">check</span>` : ""}</div>
        <div class="p">${x.qty} × ${trMoney(p)} = <b>${trMoney(p == null ? null : p * x.qty)}</b></div></div></div>`; }).join("")}
      ${+TR.cash[i] ? `<div class="trline cash">${icon("cart", "s")} Cash: <b>${trMoney(+TR.cash[i])}</b></div>` : ""}
      ${!TR.sides[i].length && !+TR.cash[i] ? `<div class="muted" style="text-align:center;padding:30px 8px">No cards yet.<br>Search or scan below.</div>` : ""}</div>`;
  return `<div class="trade">
    <div class="trhead"><div>${esc(TR.names[0])}<span>${TR.sides[0].reduce((t, x) => t + x.qty, 0)} cards</span></div><div>${esc(TR.names[1])}<span>${TR.sides[1].reduce((t, x) => t + x.qty, 0)} cards</span></div></div>
    <div class="trcols">${col(0)}<div class="trdiv"></div>${col(1)}</div>
    <div class="trfoot">
      <div class="trside"><div class="row center" style="gap:8px"><button class="fab mini" style="margin:0" onclick="tradeSearch(0)">${icon("add")}</button>${PHONE ? `<button class="fab mini" style="margin:0" onclick="startScan('trade:0')">${icon("camera")}</button>` : ""}</div><div class="tot">${trMoney(a)}</div></div>
      <div class="trmid"><button class="chip" onclick="tradeSource()">${esc(TR.src === "cm" ? "EUR" : "USD")} ${icon("caret", "s")}</button>
        <div class="dv ${Math.abs(diff) < 0.005 ? "" : diff > 0 ? "good" : "bad"}">${Math.abs(diff) < 0.005 ? "=" : `${diff > 0 ? "▲" : "▼"} ${trMoney(Math.abs(diff))}`}</div>
        <button class="btn tonal small" onclick="tradeSource()">${TR.src === "cm" ? "CARDMARKET" : "MARKET"}</button></div>
      <div class="trside"><div class="row center" style="gap:8px"><button class="fab mini" style="margin:0" onclick="tradeSearch(1)">${icon("add")}</button>${PHONE ? `<button class="fab mini" style="margin:0" onclick="startScan('trade:1')">${icon("camera")}</button>` : ""}</div><div class="tot">${trMoney(b)}</div></div>
    </div>
    <div class="row" style="gap:14px;margin:10px 0"><label class="f grow" style="margin:0"><span>Cash you add</span><input inputmode="decimal" placeholder="0" value="${+TR.cash[0] || ""}" onchange="TR.cash[0]=parseFloat(this.value)||0;tradeSave();redraw()"></label>
      <label class="f grow" style="margin:0"><span>Cash they add</span><input inputmode="decimal" placeholder="0" value="${+TR.cash[1] || ""}" onchange="TR.cash[1]=parseFloat(this.value)||0;tradeSave();redraw()"></label></div>
    <div class="card-s" style="text-align:center"><div style="font-size:19px;font-weight:600" class="${Math.abs(diff) < 1 ? "good" : "warn"}">${Math.abs(diff) < 0.005 ? "Even trade" : diff > 0 ? `You come out ${trMoney(diff)} ahead` : `You're giving ${trMoney(-diff)} more`}</div>
      ${Math.abs(diff) >= 0.5 ? `<div class="muted" style="margin-top:4px">${diff > 0 ? "They'd need" : "You'd need"} ${trMoney(Math.abs(diff))} more (cards or cash) to make it even.</div>` : ""}
      ${missing ? `<div class="warn small" style="margin-top:6px">${missing} card${missing === 1 ? " has" : "s have"} no ${TR.src === "cm" ? "Cardmarket" : "TCGplayer"} price and count as 0.</div>` : ""}
      <div class="row" style="margin-top:14px;gap:10px"><button class="btn outline grow" onclick="tradeClear()">${icon("trash")} Clear</button><button class="btn primary grow" onclick="tradeDone()">${icon("check")} Do the trade</button></div></div>
    <div style="height:20px"></div></div>`;
};
V.trade.title = () => `Trade<span class="sub">${TR.src === "cm" ? "Cardmarket prices" : "TCGplayer prices"}</span>`;
V.trade.actions = () => `<button class="ib" onclick="tradeNames()">${icon("edit")}</button>`;
async function tradeSource() {
  const v = await pick("Price source", TR_SRC.map(([k, l]) => [k, l]), TR.src); if (!v) return;
  TR.src = v; tradeSave(); redraw(); if (v === "cm") tradeFillEur();
}
/** Offline catalog cards may lack Cardmarket prices: fill them from Scryfall when there's a connection. */
async function tradeFillEur() {
  const need = TR.sides.flat().filter(x => x.c.prices?.eur == null && x.c.prices?.eur_foil == null && !x.c._eurTried);
  if (!need.length || navigator.onLine === false) return;
  for (const x of need) { x.c._eurTried = true; const d = await Cards.api(`/cards/${x.c.id}`).catch(() => null); if (d?.prices) { x.c.prices = { ...x.c.prices, eur: d.prices.eur ? +d.prices.eur : null, eur_foil: d.prices.eur_foil ? +d.prices.eur_foil : null }; } }
  tradeSave(); if (route.v === "trade") redraw();
}
/** Search sheet that stays open so you can add several cards in a row. */
function tradeSearch(side) {
  TR.active = side;
  const d = sheet(`<div class="shead" style="margin:-14px -18px 12px">Add to: ${esc(TR.names[side])}</div><div class="searchbar">${icon("search")}<input id="tsq" placeholder="Card name" autocomplete="off" enterkeyhint="search"></div>
    <div id="tsr" style="margin-top:8px;min-height:200px"></div><div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn primary" data-x="1">Done</button></div>`, async e => {
    if (e.target.closest("[data-x]")) { closeSheet(); return redraw(); }
    const r = e.target.closest("[data-id]"); if (!r) return;
    const c = (d._res || []).find(x => x.id === r.dataset.id); if (!c) return;
    if (e.target.closest("[data-pr]")) { closeSheet(); return addSheet(c, { noDest: true, addLabel: "Add to trade", done: (c2, st) => { for (let k = 0; k < st.qty; k++) tradePush(side, c2, st.finish); redraw(); } }); }
    tradePush(side, c); r.querySelector(".end").innerHTML = `<span class="good">${icon("check")}</span>`; setTimeout(() => { if (r.isConnected) r.querySelector(".end").innerHTML = icon("add"); }, 900); toast(`${c.name} added`);
  });
  const inp = d.querySelector("#tsq"); let t;
  inp.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
    const q = inp.value.trim(); if (q.length < 2) { d.querySelector("#tsr").innerHTML = ""; return; }
    const res = await Cards.search(q, { unique: true, limit: 30 }).catch(() => []); if (inp.value.trim() !== q) return; d._res = res;
    d.querySelector("#tsr").innerHTML = res.map(c => `<div class="li" data-id="${c.id}"><div class="thumb" style="background-image:url('${esc(c.image)}')"></div><div class="grow"><div class="t1">${esc(c.name)}</div><div class="t2">${setIcon(c.setCode)} ${esc(c.setCode)} · ${trMoney(trPrice({ c, finish: "nonfoil" }))} <button class="btn text small" data-pr="1" style="height:24px">other printing</button></div></div><div class="end">${icon("add")}</div></div>`).join("") || `<div class="empty">No cards found.</div>`;
  }, 250); };
  setTimeout(() => inp.focus(), 60);
}
async function tradeEdit(side, k) {
  const x = TR.sides[side][k]; if (!x) return;
  const v = await menu(x.c.name, [["plus", "add", `More (now ${x.qty})`], ["minus", "remove", "Fewer"], ["fin", "star", x.finish === "nonfoil" ? "Make it foil" : "Make it non-foil"], ["print", "swap", "Change printing"], ["move", "swap", `Move to "${TR.names[1 - side]}"`], ["view", "info", "View card"], ["rm", "trash", "Remove", "bad"]]);
  if (v === "plus") x.qty++; else if (v === "minus") { x.qty--; if (x.qty <= 0) TR.sides[side].splice(k, 1); }
  else if (v === "fin") x.finish = x.finish === "nonfoil" ? "foil" : "nonfoil";
  else if (v === "move") { TR.sides[side].splice(k, 1); TR.sides[1 - side].push(x); }
  else if (v === "rm") TR.sides[side].splice(k, 1);
  else if (v === "view") return viewCard(x.c, x.finish);
  else if (v === "print") { const ps = await Cards.printings(x.c.name).catch(() => []); const id = await pick("Choose a printing", ps.map(p => [p.id, `${esc(p.setName || p.setCode)} <span class="muted">#${esc(p.number)} · ${trMoney(trPrice({ c: p, finish: x.finish }))}</span>`, setIcon(p.setCode)]), x.c.id); if (id) { x.c = ps.find(p => p.id === id) || x.c; x.check = false; } }
  tradeSave(); redraw();
}
async function tradeNames() {
  const a = await ask("Left side name", TR.names[0]); if (a == null) return; const b = await ask("Right side name", TR.names[1]); if (b == null) return;
  TR.names = [a || "You give", b || "You get"]; tradeSave(); redraw();
}
async function tradeClear() { if (await confirmBox("Clear this trade?", "Both sides and the cash are cleared.", "Clear")) { TR.sides = [[], []]; TR.cash = [0, 0]; tradeSave(); redraw(); } }
async function tradeDone() {
  if (!TR.sides[0].length && !TR.sides[1].length) return toast("Add some cards first.");
  const v = await pick("Do the trade", [["update", "Update my collection (remove what I give, add what I get)"], ["clear", "Just clear the trade"]], "");
  if (!v) return;
  if (v === "update") {
    for (const x of TR.sides[0]) { let left = x.qty; for (const i of Store.rows("items").filter(i => i.card_id === x.c.id && !isWish(i)).concat(Store.rows("items").filter(i => i.card_id !== x.c.id && i.name === x.c.name && !isWish(i)))) { if (!left) break; const take = Math.min(left, i.qty); left -= take; i.qty - take ? Store.save("items", { ...i, qty: i.qty - take }) : Store.remove("items", i.id); } }
    for (const x of TR.sides[1]) addCopies(x.c, { qty: x.qty, finish: x.finish, tags: ["traded"] });
    toast("Trade recorded in your collection.");
  }
  TR.sides = [[], []]; TR.cash = [0, 0]; tradeSave(); redraw();
}

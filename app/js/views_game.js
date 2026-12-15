/* Game night (phone app): scanner, life counter, rules (search + on-phone AI answers), trade calculator. */
"use strict";

// ------------------------------------------------------------------------------------------------ scanner
// The camera screen is native (fast OCR on the phone, works offline). It hands back the cards it read; here you check
// them and send them to the collection, a binder, the wishlist or a deck.
let SC = { list: [], dest: "collection", folder: "", deck: "", finish: "nonfoil", condition: "Near Mint" };
window.onNative = (ev, data) => {
  try { data = typeof data === "string" ? JSON.parse(data) : data; } catch { /* plain */ }
  if (ev === "scan") { scanResults(data); }
  else if (ev === "catalog" || ev === "rules") { if (route.v === "settings" || route.v === "home") redraw(); if (data?.message) toast(data.message, 4000); }
  else if (ev === "ask") { RU.answer = data; RU.asking = false; redraw(); }
  else if (ev === "back") {
    if ($("#sheet")) closeSheet();
    else if ($(".life")) { $(".life").remove(); LF.open = false; lifeSave(); go("life"); }
    else if (route.v === "home" || route.v === "login") NativeBridge.exit();
    else back();
  }
};
async function scanResults(cards) {
  const ids = (cards || []).map(c => c.id).filter(Boolean);
  const m = await Cards.getMany(ids);
  for (const s of cards || []) { const c = m.get(s.id); if (c) SC.list.push({ c, qty: 1, finish: s.foil ? "foil" : SC.finish, sure: s.sure !== false, alts: s.alts || [] }); }
  if (route.v !== "scan") go("scan"); else redraw();
}
V.scan = arg => {
  if (arg && arg.startsWith("deck:") && !SC.deck) { SC.dest = "deck"; SC.deck = arg.slice(5); }
  const total = SC.list.reduce((t, x) => t + (Cards.price(x.c, x.finish) || 0) * x.qty, 0);
  if (!PHONE) return `<div class="empty">Scanning is in the phone app.</div>`;
  return `<div class="panel"><div class="row wrap"><button class="btn primary big grow" onclick="startScan()">📷 Scan cards</button></div>
      <p class="muted small" style="margin-bottom:0">Hold each card flat in good light: the phone reads the name and the set + number at the bottom, beeps, and you put the next card down. ${Cards.offline() ? "" : "<b>Tip:</b> download the offline card data in Settings so scanning works with no signal."}</p></div>
    ${SC.list.length ? `<div class="row" style="margin:6px 0"><div class="grow"><b>${SC.list.reduce((t, x) => t + x.qty, 0)}</b> scanned · <b>${money(total)}</b></div><button class="btn small danger" onclick="SC.list=[];redraw()">Clear</button></div>
      <div class="panel list" style="padding:4px 10px">${SC.list.map((x, i) => `<div class="li"><div class="thumb" style="background-image:url('${esc(x.c.image)}')" onclick="go('card','${x.c.id}')"></div>
        <div class="grow" onclick="scanFix(${i})"><b>${esc(x.c.name)}</b>${x.sure ? "" : ` <span class="tag gold">check printing</span>`}<div class="muted small">${esc(x.c.setCode)} #${esc(x.c.number)} · ${x.finish !== "nonfoil" ? esc(x.finish) + " · " : ""}${money(Cards.price(x.c, x.finish))}</div></div>
        <button class="btn small" onclick="SC.list[${i}].qty=Math.max(0,SC.list[${i}].qty-1);if(!SC.list[${i}].qty)SC.list.splice(${i},1);redraw()">−</button><b>${x.qty}</b><button class="btn small" onclick="SC.list[${i}].qty++;redraw()">＋</button></div>`).join("")}</div>
      <div class="panel"><h3 style="margin-top:0">Send them to</h3><div class="seg">${[["collection", "Collection"], ["wishlist", "Wishlist"], ["deck", "Deck"], ["trade", "Trade"]].map(([k, l]) => `<button class="${SC.dest === k ? "on" : ""}" onclick="SC.dest='${k}';redraw()">${l}</button>`).join("")}</div>
        ${SC.dest === "deck" ? `<select style="margin-top:8px" onchange="SC.deck=this.value">${Store.rows("decks").map(d => `<option value="${d.id}" ${SC.deck === d.id ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select>`
          : SC.dest === "collection" ? `<select style="margin-top:8px" onchange="SC.folder=this.value"><option value="">No binder</option>${folders().filter(f => !["wishlist", "deckfolder"].includes(f.kind)).map(f => `<option value="${f.id}" ${SC.folder === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select>
            <div class="seg" style="margin-top:8px">${CONDITIONS.map(x => `<button class="${SC.condition === x ? "on" : ""}" onclick="SC.condition='${x}';redraw()">${COND_SHORT[x]}</button>`).join("")}</div>` : ""}
        <button class="btn primary big" style="width:100%;margin-top:12px" onclick="scanCommit()">✓ Add ${SC.list.reduce((t, x) => t + x.qty, 0)} cards</button></div>` : `<div class="empty">Nothing scanned yet.</div>`}`;
};
function startScan() { NativeBridge.scanStart(Cards.offline() ? "offline" : "online"); }
async function scanFix(i) {
  const x = SC.list[i], ps = await Cards.printings(x.c.name);
  sheet(`<h2 style="margin-top:0">${esc(x.c.name)}</h2><div class="seg" style="margin-bottom:8px">${FINISHES.map(([k, l]) => `<button class="${x.finish === k ? "on" : ""}" data-fin="${k}">${l}</button>`).join("")}</div>
    <h3>Which printing?</h3><div class="list">${ps.map(p => `<div class="li" data-p="${p.id}"><div class="thumb" style="background-image:url('${esc(p.image)}')"></div><div class="grow small"><b>${esc(p.setName)}</b> ${esc(p.setCode)} #${esc(p.number)}</div><div class="small">${money(p.prices.usd)}</div></div>`).join("")}</div>`, e => {
    const f = e.target.closest("[data-fin]"); if (f) { x.finish = f.dataset.fin; closeSheet(); return redraw(); }
    const li = e.target.closest("[data-p]"); if (!li) return; x.c = ps.find(p => p.id === li.dataset.p); x.sure = true; closeSheet(); redraw();
  });
}
function scanCommit() {
  const n = SC.list.reduce((t, x) => t + x.qty, 0);
  if (SC.dest === "trade") { for (const x of SC.list) TR.sides[TR.side].push({ c: x.c, qty: x.qty, finish: x.finish }); SC.list = []; return go("trade"); }
  if (SC.dest === "deck") { const id = SC.deck || Store.rows("decks")[0]?.id; if (!id) return toast("Make a deck first."); for (const x of SC.list) deckAdd(id, x.c, x.qty); toast(`Added ${n} cards to ${Store.get("decks", id).name}`); }
  else { const fid = SC.dest === "wishlist" ? wishFolder() : SC.folder || null; for (const x of SC.list) addCopies(x.c, { qty: x.qty, finish: x.finish, condition: SC.condition, folder_id: fid }); toast(`Added ${n} cards${fid ? " to " + folderName(fid) : ""}.`); }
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
  return `<div class="panel"><h2 style="margin-top:0">New game</h2><div class="row wrap"><div class="seg">${[2, 3, 4, 5, 6].map(n => `<button class="${LF.n === n ? "on" : ""}" onclick="LF.n=${n};redraw()">${n} players</button>`).join("")}</div>
      <div class="seg">${[20, 30, 40].map(s => `<button class="${LF.start === s ? "on" : ""}" onclick="LF.start=${s};redraw()">${s} life</button>`).join("")}</div></div>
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

// ------------------------------------------------------------------------------------------------ trade calculator
let TR = { side: 0, sides: [[], []] };
V.trade = () => {
  const val = s => s.reduce((t, x) => t + (Cards.price(x.c, x.finish) || 0) * x.qty, 0);
  const a = val(TR.sides[0]), b = val(TR.sides[1]), diff = a - b;
  const side = (i, title) => `<div class="panel" style="flex:1 1 260px;${TR.side === i ? "border-color:var(--teal)" : ""}" onclick="TR.side=${i}"><div class="row"><b class="grow">${title}</b><b>${money(val(TR.sides[i]))}</b></div>
      <div class="list">${TR.sides[i].map((x, k) => `<div class="li"><div class="grow small">${x.qty}× ${esc(x.c.name)} <span class="muted">${esc(x.c.setCode)}${x.finish !== "nonfoil" ? " ★" : ""}</span></div><div class="small">${money((Cards.price(x.c, x.finish) || 0) * x.qty)}</div><button class="btn small" onclick="event.stopPropagation();TR.sides[${i}].splice(${k},1);redraw()">✕</button></div>`).join("") || `<div class="muted small" style="padding:6px">Add cards: tap here, then search or scan.</div>`}</div></div>`;
  return `<div class="row">${sugBox("tadd", `Add to ${TR.side ? "their" : "my"} side…`, "tradeAdd")}${PHONE ? `<button class="btn" onclick="SC.dest='trade';startScan()">📷</button>` : ""}</div>
    <div class="row wrap" style="align-items:stretch;margin-top:10px">${side(0, "I give")}${side(1, "I get")}</div>
    <div class="panel" style="text-align:center"><div class="muted small">Difference</div><div style="font-size:26px;font-weight:800" class="${Math.abs(diff) < 1 ? "good" : "warn"}">${Math.abs(diff) < 0.005 ? "Even" : (diff > 0 ? "You give " : "You get ") + money(Math.abs(diff)) + " more"}</div>
      <div class="row" style="margin-top:8px"><button class="btn grow" onclick="TR.sides=[[],[]];redraw()">Clear</button><button class="btn primary grow" onclick="tradeDone()">✓ Do the trade</button></div>
      <p class="muted small">"Do the trade" takes your cards out of the collection and adds theirs (TCGplayer market prices).</p></div>`;
};
async function tradeAdd(name) { const c = await Cards.named(name); if (!c) return; TR.sides[TR.side].push({ c, qty: 1, finish: "nonfoil" }); redraw(); }
async function tradeDone() {
  if (!await confirmBox("Do the trade?", "Removes the cards you give from your collection and adds the ones you get.", "Trade")) return;
  for (const x of TR.sides[0]) { let left = x.qty; for (const i of Store.rows("items").filter(i => i.name === x.c.name && Store.get("folders", i.folder_id)?.kind !== "wishlist")) { if (!left) break; const take = Math.min(left, i.qty); left -= take; i.qty - take ? Store.save("items", { ...i, qty: i.qty - take }) : Store.remove("items", i.id); } }
  for (const x of TR.sides[1]) addCopies(x.c, { qty: x.qty, finish: x.finish, tags: ["traded"] });
  TR.sides = [[], []]; toast("Trade recorded."); redraw();
}

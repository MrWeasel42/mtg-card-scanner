/* Life counter, modeled on Lifetap: 1–6 players facing their own side of the table, card art backgrounds, tap the
   two halves to lose or gain life (hold to keep going), commander damage (with partners), poison, energy, experience,
   treasure, commander tax, monarch, initiative, day/night, turn timer, dice, history. Saved after every change. */
"use strict";

const LF_COLORS = ["#c0392b", "#2471a3", "#1e8449", "#7d3c98", "#b9770e", "#148f77"];
const LF_KEYS = [["poison", "Poison", "ms ms-p"], ["energy", "Energy", "ms ms-e"], ["exp", "Experience", "ms ms-x"], ["treasure", "Treasure", "ms ms-artifact"], ["tax", "Commander tax", "ms ms-commander"], ["rad", "Rad", "ms ms-counter-rad"]];
const lfNew = (n, start, old = []) => Array.from({ length: n }, (_, i) => ({ name: old[i]?.name || `Player ${i + 1}`, color: old[i]?.color || LF_COLORS[i], art: old[i]?.art || "", art2: old[i]?.art2 || "", partner: !!old[i]?.partner, deck_id: old[i]?.deck_id || null, deck_name: old[i]?.deck_name || "",
  life: start, poison: 0, energy: 0, exp: 0, treasure: 0, tax: 0, rad: 0, ko: false, cmd: {} }));
let LF = (() => { try { const x = JSON.parse(localStorage.getItem("life") || "null"); if (x?.players) return x; } catch { /* fresh */ } return null; })()
  || { n: 4, start: 40, players: lfNew(4, 40), open: false, random: false, turn: { on: 0, num: 1, gameStart: 0, turnStart: 0 }, monarch: null, initiative: null, day: null, history: [] };
const lifeSave = () => { try { localStorage.setItem("life", JSON.stringify(LF)); } catch { /* full */ } };
const lfProfiles = () => { try { return JSON.parse(localStorage.getItem("lifeProfiles") || "[]"); } catch { return []; } };
function lifeReset(n = LF.n, start = LF.start) {
  let ps = lfNew(n, start, LF.players);
  if (LF.random) for (let i = ps.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ps[i], ps[j]] = [ps[j], ps[i]]; }
  LF = { ...LF, n, start, players: ps, open: true, turn: (f => ({ on: f, first: f, num: 1, gameStart: Date.now(), turnStart: Date.now() }))(LF.random ? Math.floor(Math.random() * n) : 0), monarch: null, initiative: null, day: null, history: [] };
  lifeSave();
}
const lfDead = p => !!p.ko || p.life <= 0 || p.poison >= 10 || Object.values(p.cmd).some(v => (v[0] || 0) >= 21 || (v[1] || 0) >= 21);

// ------------------------------------------------------------------------------------------------ setup
V.life = () => {
  const ps = LF.players.slice(0, LF.n);
  while (ps.length < LF.n) ps.push(lfNew(LF.n, LF.start)[ps.length]);
  LF.players = ps;
  const going = LF.turn?.gameStart && LF.players.some(p => p.life !== LF.start || p.poison);
  return `<div class="card-s"><div class="hd" style="margin-top:0">Players</div><div class="chips">${[1, 2, 3, 4, 5, 6].map(n => `<button class="chip ${LF.n === n ? "on" : ""}" onclick="LF.n=${n};redraw()">${n}</button>`).join("")}</div>
      <div class="hd">Starting life</div><div class="chips">${[20, 25, 30, 40].map(s => `<button class="chip ${LF.start === s ? "on" : ""}" onclick="LF.start=${s};redraw()">${s}</button>`).join("")}<button class="chip ${[20, 25, 30, 40].includes(LF.start) ? "" : "on"}" onclick="lfCustomLife()">${[20, 25, 30, 40].includes(LF.start) ? "Other" : LF.start}</button></div>
      <div class="togrow" style="font-weight:500"><span>Random seating and first player</span>${sw(LF.random, "LF.random=!LF.random;lifeSave();redraw()")}</div></div>
    <div class="hd">Who's playing</div>
    ${ps.map((p, i) => `<div class="binder" style="--c:${p.color};min-height:84px;padding:14px 14px 14px 22px;background:linear-gradient(90deg,#1c1c1cee 55%,#1c1c1c88),url('${esc(p.art)}') center/cover">
      <div class="grow"><input value="${esc(p.name)}" onchange="LF.players[${i}].name=this.value;lifeSave()" style="background:none;border:0;padding:4px 0;font-size:19px;font-weight:700"><div class="row wrap" style="gap:6px;margin-top:4px">
        <button class="btn small tonal" onclick="lfArt(${i})">${icon("star", "s")} Art</button><button class="btn small" onclick="lfColor(${i})"><span style="width:14px;height:14px;border-radius:7px;background:${p.color};display:inline-block"></span> Color</button>
        <button class="btn small ${p.partner ? "tonal" : ""}" onclick="LF.players[${i}].partner=!LF.players[${i}].partner;lifeSave();redraw()">Partner</button>
        <button class="btn small ${p.deck_name ? "tonal" : ""}" onclick="lfDeck(${i})" style="max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${icon("decks", "s")} ${esc(p.deck_name || "Deck")}</button></div></div>
      <button class="ib" onclick="lfLoadProfile(${i})" title="Saved players">${icon("history")}</button></div>`).join("")}
    <div class="row" style="gap:10px;margin:16px 0 10px"><button class="btn primary big grow" onclick="lifeReset();lifeOpen()">Start game</button>${going ? `<button class="btn big grow" onclick="lifeOpen()">Resume</button>` : ""}</div>
    <button class="btn text" style="margin:0 auto 90px;display:block" onclick="go('games')">${icon("chart", "s")} Game history and win rates</button>`;
};
V.life.title = () => "Life counter";
async function lfCustomLife() { const v = parseInt(await ask("Starting life", String(LF.start))); if (v > 0) { LF.start = v; lifeSave(); redraw(); } }
async function lfColor(i) { const v = await pick("Color", LF_COLORS.concat(["#34495e", "#a04000", "#6c3483"]).map(c => [c, `<span style="display:inline-block;width:120px;height:22px;border-radius:6px;background:${c}"></span>`]), LF.players[i].color); if (v) { LF.players[i].color = v; lifeSave(); redraw(); } }
async function lfArt(i, second = false) {
  const n = await ask(second ? "Partner's card (for the second half of the art)" : "Background card art: type a card name", "", "e.g. Atraxa, Grand Unifier"); if (!n) return;
  const c = await Cards.named(n); if (!c) return toast("Card not found.");
  const ps = await Cards.printings(c).catch(() => [c]);
  const id = ps.length > 1 ? await pick("Which art?", ps.slice(0, 40).map(p => [p.id, `${esc(p.setName || p.setCode)} #${esc(p.number)}`, `<span class="thumb" style="width:52px;aspect-ratio:1.37;background-image:url('${esc(artCrop(p.image))}')"></span>`]), c.id) : c.id;
  const pc = ps.find(p => p.id === id) || c;
  LF.players[i][second ? "art2" : "art"] = artCrop(pc.image); if (!second && !LF.players[i].name.match(/^Player \d$/)) {} lifeSave(); saveProfile(LF.players[i]);
  if (LF.open) lifeDraw(); else redraw();
}
function saveProfile(p) { if (/^Player \d$/.test(p.name)) return; const all = lfProfiles().filter(x => x.name !== p.name); all.unshift({ name: p.name, color: p.color, art: p.art, art2: p.art2, partner: p.partner, deck_id: p.deck_id || null, deck_name: p.deck_name || "" }); try { localStorage.setItem("lifeProfiles", JSON.stringify(all.slice(0, 30))); } catch { /* */ } }
async function lfLoadProfile(i) {
  const all = lfProfiles(); if (!all.length) return toast("Players you set up (name + art) are saved here for next time.");
  const v = await pick("Saved players", all.map((p, k) => [String(k), esc(p.name), `<span class="thumb" style="width:52px;aspect-ratio:1.37;background:${p.color} url('${esc(p.art)}') center/cover"></span>`]), "");
  if (v != null) { Object.assign(LF.players[i], all[+v]); lifeSave(); redraw(); }
}

// ------------------------------------------------------------------------------------------------ the table (Lifetap-style)
function lifeOpen() { LF.open = true; if (!LF.turn?.gameStart) LF.turn = { on: 0, num: 1, gameStart: Date.now(), turnStart: Date.now() }; lifeSave(); lifeDraw(); try { screen.orientation?.lock?.("portrait").catch(() => {}); } catch { /* */ } }
/** Seats: which grid cell each player gets and which way they face (0 = bottom of the phone, 180 = top, 90/-90 = sides). */
function lfSeats(n) {
  if (n === 1) return { cols: 1, rows: 1, s: [[0, 0, 1, 1, 0]] };
  if (n === 2) return { cols: 1, rows: 2, s: [[0, 0, 1, 1, 180], [0, 1, 1, 1, 0]] };
  if (n === 3) return { cols: 2, rows: 2, s: [[0, 0, 2, 1, 180], [0, 1, 1, 1, 90], [1, 1, 1, 1, -90]] };
  if (n === 4) return { cols: 2, rows: 2, s: [[0, 0, 1, 1, 90], [1, 0, 1, 1, -90], [1, 1, 1, 1, -90], [0, 1, 1, 1, 90]] };
  if (n === 5) return { cols: 2, rows: 3, s: [[0, 0, 2, 1, 180], [1, 1, 1, 1, -90], [1, 2, 1, 1, -90], [0, 2, 1, 1, 90], [0, 1, 1, 1, 90]] };
  return { cols: 2, rows: 3, s: [[0, 0, 1, 1, 90], [1, 0, 1, 1, -90], [1, 1, 1, 1, -90], [1, 2, 1, 1, -90], [0, 2, 1, 1, 90], [0, 1, 1, 1, 90]] };
}
/** Grid rows with the icon bar slotted in the middle (row index for a seat, and the bar's row). */
function lfGrid(L) { const split = Math.max(1, Math.floor(L.rows / 2)), t = []; for (let r = 0; r < L.rows; r++) { if (r === split) t.push("auto"); t.push("1fr"); } if (L.rows === 1) t.push("auto"); return { tpl: t.join(" "), row: r => r < split ? r + 1 : r + 2, bar: split + 1 }; }
const fmtClock = ms => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s % 60).padStart(2, "0"); };
const lfCmdFrom = (i, j) => { const v = LF.players[i].cmd[j] || []; return (v[0] || 0) + (v[1] || 0); };
/** The little map of the table on each panel: my seat says "me", the others show commander damage I took from them.
    It's turned back to the phone's own frame so each cell sits where that player really sits; the numbers face me. */
function lfMini(i, L) {
  const rot = L.s[i][4];
  return `<div class="mini" data-pm="${i}" style="grid-template-columns:repeat(${L.cols},1fr);grid-template-rows:repeat(${L.rows},1fr);transform:rotate(${-rot}deg)">${L.s.slice(0, LF.players.length).map(([c, r, w, h], j) => { const v = j === i ? "me" : lfCmdFrom(i, j);
    return `<span class="${j === i ? "me" : ""} ${v >= 21 ? "lethal" : ""}" style="grid-column:${c + 1}/span ${w};grid-row:${r + 1}/span ${h}"><b style="transform:rotate(${rot}deg)">${v}</b></span>`; }).join("")}</div>`;
}
function lifeDraw() {
  const n = LF.players.length, L = lfSeats(n), G = lfGrid(L);
  let el = $(".life"); if (!el) { el = document.createElement("div"); el.className = "life lt lt2"; document.body.appendChild(el); }
  el.style.gridTemplateColumns = `repeat(${L.cols},1fr)`; el.style.gridTemplateRows = G.tpl;
  const on = LF.players[LF.turn.on];
  el.innerHTML = LF.players.map((p, i) => { const [c, r, w, h, rot] = L.s[i], dead = lfDead(p);
    const badges = [LF.monarch === i ? "👑" : "", LF.initiative === i ? "🏰" : ""].join("");
    return `<div class="p ${dead ? "dead" : ""} ${LF.turn.on === i ? "turn" : ""}" data-p="${i}" data-rot="${rot}" style="grid-column:${c + 1}/span ${w};grid-row:${G.row(r)}/span ${h};--pc:${p.color}">
      <div class="pi"><div class="bg" style="background-image:${p.art ? `url('${esc(p.art)}')` : "none"}${p.partner && p.art2 ? `,url('${esc(p.art2)}')` : ""};${p.partner && p.art2 ? "background-size:50% 100%,50% 100%;background-position:left,right;background-repeat:no-repeat" : ""}"></div>
        <button class="half minus" data-l="${i}" data-d="-1"><span>−</span></button><button class="half plus" data-l="${i}" data-d="1"><span>+</span></button>
        <div class="top"><div class="nm" data-pm="${i}" data-tab="ply">${badges ? `<span class="bd">${badges}</span>` : ""}${esc(p.name)}<span class="grip">⠿</span></div></div>
        <div class="v">${p.life}</div><div class="delta" id="ld${i}"></div>
        <div class="bot">${n > 1 ? lfMini(i, L) : ""}${LF_KEYS.filter(([k]) => p[k]).map(([k, , ic]) => `<span class="ctr" data-pm="${i}" data-tab="cnt"><i class="${ic}"></i>${p[k]}</span>`).join("")}</div>
        ${dead ? `<div class="skull" data-pm="${i}" data-tab="cnt">☠<small>Defeated</small></div>` : ""}</div></div>`; }).join("")
    + `<div class="bar" style="grid-row:${G.bar}">
        <button data-m="reset" title="Restart">${icon("sync")}</button>
        <button data-m="next" class="turn" title="Next turn" style="--tc:${on?.color || "#fff"}"><b>${LF.turn.num}</b></button>
        <button data-m="hist" title="History">${icon("history")}</button>
        <button data-m="menu" class="dots" title="More"><i style="background:#4caf50"></i><i style="background:#fff"></i><i style="background:#29b6f6"></i><i style="background:#f44336"></i><i class="o"></i></button>
        <button data-m="dice" title="Dice">${icon("dice")}</button>
        <span class="clock" id="lclock"></span></div>`;
  requestAnimationFrame(() => el.querySelectorAll(".p").forEach(pe => { const r = pe.getBoundingClientRect(), rot = +pe.dataset.rot, pi = pe.querySelector(".pi");
    const side = Math.abs(rot) === 90; pi.style.width = (side ? r.height : r.width) + "px"; pi.style.height = (side ? r.width : r.height) + "px"; pi.style.transform = `translate(-50%,-50%) rotate(${rot}deg)`;
    pi.style.setProperty("--s", Math.min(r.width, r.height) + "px"); pi.style.setProperty("--l", Math.max(r.width, r.height) + "px"); }));
  let hold = null, rep = null;
  const stop = () => { clearTimeout(hold); clearInterval(rep); hold = rep = null; };
  el.onpointerdown = e => { const b = e.target.closest("[data-l]"); if (!b) return; const i = +b.dataset.l, d = +b.dataset.d; b.classList.add("hit");
    hold = setTimeout(() => { hold = "long"; lfBump(i, d * 10); rep = setInterval(() => lfBump(i, d * 10), 700); }, 450); };
  el.onpointerup = el.onpointercancel = e => { const b = e.target.closest("[data-l]"); el.querySelectorAll(".hit").forEach(x => x.classList.remove("hit")); const was = hold; stop(); if (b && was !== "long" && e.type === "pointerup") lfBump(+b.dataset.l, +b.dataset.d); };
  el.onclick = e => { const pm = e.target.closest("[data-pm]"); if (pm) return lfPlayer(+pm.dataset.pm, pm.dataset.tab || "dmg"); const m = e.target.closest("[data-m]"); if (m) lfBar(m.dataset.m); };
  const tick = () => { const c = $("#lclock"); if (!c) return clearInterval(lifeDraw.tick); c.textContent = fmtClock(Date.now() - LF.turn.gameStart); };
  clearInterval(lifeDraw.tick); tick(); lifeDraw.tick = setInterval(tick, 1000);
}
function lfNext() {
  LF.turn.on = (LF.turn.on + 1) % LF.players.length; let guard = 0;
  while (lfDead(LF.players[LF.turn.on]) && guard++ < 6) LF.turn.on = (LF.turn.on + 1) % LF.players.length;
  if (LF.turn.on === (LF.turn.first ?? 0)) LF.turn.num++; LF.turn.turnStart = Date.now(); lifeSave(); lifeDraw();
}
async function lfBar(k) {
  if (k === "next") lfNext();
  else if (k === "dice") lifeDice();
  else if (k === "hist") lfHistory();
  else if (k === "reset") { if (await confirmBox("Restart the game?", "Same players, decks and art, life back to " + LF.start + ".", "Restart")) { lifeReset(); lifeDraw(); } }
  else if (k === "menu") lfHub();
}
let lfPending = {};
function lfBump(i, d) {
  const p = LF.players[i]; p.life += d; lfLog(i, "life", d); lifeSave();
  const pe = $(`.life .p[data-p="${i}"]`); if (!pe) return;
  pe.querySelector(".v").textContent = p.life; pe.classList.toggle("dead", lfDead(p));
  lfPending[i] = (lfPending[i] || 0) + d; const dl = $("#ld" + i); dl.textContent = (lfPending[i] > 0 ? "+" : "") + lfPending[i]; dl.className = "delta " + (lfPending[i] > 0 ? "up" : "dn");
  clearTimeout(lfBump["t" + i]); lfBump["t" + i] = setTimeout(() => { lfPending[i] = 0; dl.textContent = ""; if (lfDead(p) !== !!pe.querySelector(".skull")) lifeDraw(); }, 1600);
}
function lfLog(i, kind, d, from = null) {
  const h = LF.history, last = h[h.length - 1], now = Date.now();
  if (last && last.i === i && last.k === kind && last.f === from && now - last.t < 2500) { last.d += d; last.t = now; last.after = LF.players[i].life; }
  else h.push({ t: now, i, k: kind, d, f: from, after: LF.players[i].life, turn: LF.turn.num });
  if (h.length > 500) h.splice(0, h.length - 500);
}

// ------------------------------------------------------------------------------------------------ a player's dialog
/** Counters tab tiles: [key, label, icon, kind]: n = a number on the player, g = table-wide marker this player holds,
    d = day/night (table-wide), k = knocked out. */
const LF_TILES = [["monarch", "Monarch", "👑", "g"], ["initiative", "Initiative", "🏰", "g"], ["poison", "Poison", "<i class='ms ms-p'></i>", "n"], ["energy", "Energy", "<i class='ms ms-e'></i>", "n"],
  ["exp", "Experience", "<i class='ms ms-x'></i>", "n"], ["treasure", "Treasure", "<i class='ms ms-artifact'></i>", "n"], ["tax", "Cmdr tax", "<i class='ms ms-commander'></i>", "n"],
  ["rad", "Rad", "<i class='ms ms-counter-rad'></i>", "n"], ["day", "Day / night", "☀", "d"], ["ko", "Knocked out", "☠", "k"]];
const closeLfDlg = () => $(".lfdlg")?.remove();
/** Lifetap's player dialog, turned to face that player: Damage (tap where an opponent sits to take commander damage
    from them), Counters (tap to add, hold for −1 / reset) and Player (name, art, color, deck). */
function lfPlayer(i, tab = "dmg") {
  closeLfDlg();
  const L = lfSeats(LF.players.length), rot = L.s[i][4], side = Math.abs(rot) === 90;
  const W = side ? innerHeight : innerWidth, H = side ? innerWidth : innerHeight, bw = Math.min(W * 0.92, 520);
  const o = document.createElement("div"); o.className = "lfdlg"; document.body.appendChild(o);
  const dmg = () => { const p = LF.players[i], T = Math.min(118, (bw - 40) / (side ? L.rows : L.cols), (H * 0.42) / (side ? L.cols : L.rows)), gw = L.cols * T, gh = L.rows * T;
    if (LF.players.length < 2) return `<p class="muted" style="text-align:center">Solo game: no opponents.</p>`;
    return `<div class="dwrap" style="width:${side ? gh : gw}px;height:${side ? gw : gh}px"><div class="dgrid" style="width:${gw}px;height:${gh}px;grid-template-columns:repeat(${L.cols},1fr);grid-template-rows:repeat(${L.rows},1fr);transform:translate(-50%,-50%) rotate(${-rot}deg)">
      ${L.s.slice(0, LF.players.length).map(([c, r, w, h], j) => { const q = LF.players[j], v = p.cmd[j] || [];
        const cell = `grid-column:${c + 1}/span ${w};grid-row:${r + 1}/span ${h}`;
        if (j === i) return `<div class="dt me" style="${cell}"><b style="transform:rotate(${rot}deg)">me</b></div>`;
        return `<div class="dt ${q.partner ? "split" : ""}" style="${cell};--qc:${q.color}">${[0, ...(q.partner ? [1] : [])].map(k => `<div class="dh ${(v[k] || 0) >= 21 ? "lethal" : ""}" data-t="c:${j}:${k}"><div style="transform:rotate(${rot}deg)"><b>${v[k] || 0}</b><small>${esc(q.name)}${q.partner ? (k ? " · 2nd" : " · 1st") : ""}</small></div></div>`).join("")}</div>`; }).join("")}</div></div>
      <p class="hint">Tap where an opponent sits: +1 commander damage from them (comes off your life too) · hold for more · 21 is lethal</p>`; };
  const cnt = () => { const p = LF.players[i];
    return `<div class="tiles">${LF_TILES.map(([k, l, ic, kind]) => { const onT = kind === "g" ? LF[k] === i : kind === "d" ? !!LF.day : kind === "k" ? !!p.ko : (p[k] || 0) > 0;
      const val = kind === "n" ? `<b>${p[k] || 0}</b>` : kind === "d" ? `<b class="sm">${LF.day || "off"}</b>` : "";
      return `<div class="tile ${onT ? "on" : ""} ${k === "poison" && p.poison >= 10 ? "lethal" : ""}" data-t="${kind}:${k}"><span class="ic">${kind === "d" && LF.day === "night" ? "☾" : ic}</span><span class="lb">${l}</span>${val}</div>`; }).join("")}</div>
      <p class="hint">Tap to add · hold for −1 or reset</p>`; };
  const ply = () => { const p = LF.players[i];
    return `<div class="plist"><button data-a="name">${icon("edit", "s")} Name <span>${esc(p.name)}</span></button><button data-a="deck">${icon("decks", "s")} Deck <span>${esc(p.deck_name || "none")}</span></button>
      <button data-a="art">${icon("star", "s")} Card art</button><button data-a="partner">Partner commander <span>${p.partner ? "on" : "off"}</span></button>${p.partner ? `<button data-a="art2">${icon("star", "s")} Partner's art</button>` : ""}
      <button data-a="color"><i class="sw8" style="background:${p.color}"></i> Color</button><button data-a="win">${icon("star", "s")} Game over: record the winner</button></div>`; };
  const draw = () => { const p = LF.players[i];
    o.innerHTML = `<div class="box" style="width:${bw}px;max-height:${H * 0.9}px;transform:translate(-50%,-50%) rotate(${rot}deg);--pc:${p.color}">
      <div class="dh0"><b>${esc(p.name)}</b><span>${p.life} life</span><button class="x" data-x="1" title="Close">${icon("close")}</button></div>
      <div class="seg">${[["dmg", "Damage"], ["cnt", "Counters"], ["ply", "Player"]].map(([k, l]) => `<button class="${tab === k ? "on" : ""}" data-tab="${k}">${l}</button>`).join("")}</div>
      <div class="body">${tab === "dmg" ? dmg() : tab === "cnt" ? cnt() : ply()}</div></div>`; };
  draw(); o.redraw = draw;
  let hold = null, long = false;
  o.onpointerdown = e => { const t = e.target.closest("[data-t]"); if (!t) return; long = false; t.classList.add("hit"); hold = setTimeout(() => { long = true; t.classList.remove("hit"); lfTileMenu(i, t.dataset.t); }, 500); };
  o.onpointerup = o.onpointercancel = e => { clearTimeout(hold); o.querySelectorAll(".hit").forEach(x => x.classList.remove("hit")); const t = e.target.closest("[data-t]");
    if (t && !long && e.type === "pointerup") { lfTileTap(i, t.dataset.t, 1); draw(); lifeDraw(); } };
  o.onclick = async e => {
    if (e.target === o || e.target.closest("[data-x]")) { closeLfDlg(); return lifeDraw(); }
    const tb = e.target.closest("[data-tab]"); if (tb) { tab = tb.dataset.tab; return draw(); }
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return; const p = LF.players[i];
    if (a === "name") { const v = await ask("Name", p.name); if (v) { p.name = v.trim(); saveProfile(p); lifeSave(); } draw(); lifeDraw(); }
    else if (a === "deck") { await lfDeck(i); draw(); lifeDraw(); }
    else if (a === "partner") { p.partner = !p.partner; lifeSave(); draw(); lifeDraw(); }
    else if (a === "art" || a === "art2") { closeLfDlg(); lfArt(i, a === "art2"); }
    else if (a === "color") { const v = await pick("Color", LF_COLORS.concat(["#34495e", "#a04000", "#6c3483"]).map(c => [c, `<span style="display:inline-block;width:120px;height:22px;border-radius:6px;background:${c}"></span>`]), p.color); if (v) { p.color = v; saveProfile(p); lifeSave(); } draw(); lifeDraw(); }
    else if (a === "win") { closeLfDlg(); lfWinner(); }
  };
}
/** A tap (d = +1) or a chosen option on one tile. Keys: "c:j:k" commander damage from player j (k = 1 for a partner),
    "n:poison" counters, "g:monarch" markers, "d:day" day/night, "k:ko" knocked out. */
function lfTileTap(i, key, d, reset = false) {
  const p = LF.players[i], [kind, a, b] = key.split(":");
  if (kind === "c") { const j = +a, k = +b, v = p.cmd[j] || (p.cmd[j] = [0, 0]); const to = reset ? 0 : Math.max(0, (v[k] || 0) + d), dd = to - (v[k] || 0); if (!dd) return; v[k] = to; p.life -= dd; lfLog(i, "cmd", -dd, j); }
  else if (kind === "n") { const step = a === "tax" ? 2 : 1, to = reset ? 0 : Math.max(0, (p[a] || 0) + d * step), dd = to - (p[a] || 0); if (!dd) return; p[a] = to; lfLog(i, a, dd); }
  else if (kind === "g") LF[a] = reset || LF[a] === i ? null : i;
  else if (kind === "d") LF.day = reset ? null : LF.day === "day" ? "night" : "day";
  else if (kind === "k") p.ko = reset ? false : !p.ko;
  lifeSave();
}
async function lfTileMenu(i, key) {
  const kind = key[0], opts = kind === "c" || kind === "n" ? [["-1", "−1"], ["5", "+5"], ["reset", "Reset to 0"]] : [["reset", "Turn off"]];
  const v = await pick("Options", opts, ""); if (!v) return;
  if (v === "reset") lfTileTap(i, key, 0, true); else lfTileTap(i, key, +v);
  $(".lfdlg")?.redraw?.(); lifeDraw();
}
/** The ⋯ button in the bar: the rest of the table controls. */
async function lfHub() {
  const k = await menu(`Turn ${LF.turn.num} · ${esc(LF.players[LF.turn.on]?.name || "")} · ${fmtClock(Date.now() - LF.turn.gameStart)}`, [["next", "chev", "Next turn"],
    ["day", "flash", `Day / night: ${LF.day || "not started"}`], ["win", "star", "Game over: record the winner"], ["setup", "settings", "Players and settings"], ["close", "close", "Leave the table"]]);
  if (k === "next") lfNext();
  else if (k === "day") { LF.day = LF.day === "day" ? "night" : "day"; lifeSave(); toast(LF.day === "day" ? "☀ It's day" : "☾ It's night"); }
  else if (k === "win") lfWinner();
  else if (k === "setup") { closeLfDlg(); $(".life")?.remove(); LF.open = false; lifeSave(); go("life"); }
  else if (k === "close") { closeLfDlg(); $(".life")?.remove(); LF.open = false; lifeSave(); go("home"); }
}
function lfHistory() {
  const h = [...LF.history].reverse().slice(0, 150), nm = i => esc(LF.players[i]?.name || "?");
  sheet(`<div class="shead" style="margin:-14px -18px 10px">History</div>${h.length ? `<div class="list plain">${h.map(x => `<div class="row" style="padding:7px 2px;border-bottom:1px solid #2a2a2a"><span style="width:8px;height:26px;border-radius:3px;background:${LF.players[x.i]?.color}"></span>
      <div class="grow">${nm(x.i)} ${x.k === "life" ? "life" : x.k === "cmd" ? `commander damage from ${nm(x.f)}` : (LF_KEYS.find(k => k[0] === x.k) || ["", x.k])[1].toLowerCase()} <b class="${x.d > 0 ? "good" : "bad"}">${x.d > 0 ? "+" : ""}${x.d}</b>${x.k === "life" || x.k === "cmd" ? ` <span class="muted">→ ${x.after}</span>` : ""}</div>
      <span class="muted small">T${x.turn} · ${new Date(x.t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span></div>`).join("")}</div>` : `<div class="empty">Nothing yet.</div>`}`);
}
function lifeDice() {
  const roll = s => 1 + Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * s);
  sheet(`<div class="shead" style="margin:-14px -18px 14px">Dice</div><div class="chips center" style="justify-content:center">${[["Coin", 2], ["d4", 4], ["d6", 6], ["d8", 8], ["d10", 10], ["d12", 12], ["d20", 20], ["Random player", LF.players.length], ["Random opponent", -1]].map(([l, s]) => `<button class="chip" data-s="${s}" data-l="${l}">${l}</button>`).join("")}</div>
    <div id="dr" style="font-size:54px;font-weight:800;text-align:center;margin:26px 0">–</div>`,
    e => { const b = e.target.closest("[data-s]"); if (!b) return; const out = $("#dr"); let s = +b.dataset.s, l = b.dataset.l;
      const show = () => { if (l === "Random opponent") { const opp = LF.players.map((p, i) => i).filter(i => i !== LF.turn.on); out.textContent = opp.length ? LF.players[opp[roll(opp.length) - 1]].name : "–"; return; }
        const r = roll(s); out.textContent = l === "Coin" ? (r === 1 ? "Heads" : "Tails") : l === "Random player" ? LF.players[r - 1].name : r; };
      let k = 0; const t = setInterval(() => { show(); if (++k > 8) clearInterval(t); }, 60); });
}

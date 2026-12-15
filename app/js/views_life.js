/* Life counter, modeled on Lifetap: 1–6 players facing their own side of the table, card art backgrounds, tap the
   two halves to lose or gain life (hold to keep going), commander damage (with partners), poison, energy, experience,
   treasure, commander tax, monarch, initiative, day/night, turn timer, dice, history. Saved after every change. */
"use strict";

const LF_COLORS = ["#c0392b", "#2471a3", "#1e8449", "#7d3c98", "#b9770e", "#148f77"];
const LF_KEYS = [["poison", "Poison", "ms ms-p"], ["energy", "Energy", "ms ms-e"], ["exp", "Experience", "ms ms-x"], ["treasure", "Treasure", "ms ms-artifact"], ["tax", "Commander tax", "ms ms-commander"]];
const lfNew = (n, start, old = []) => Array.from({ length: n }, (_, i) => ({ name: old[i]?.name || `Player ${i + 1}`, color: old[i]?.color || LF_COLORS[i], art: old[i]?.art || "", art2: old[i]?.art2 || "", partner: !!old[i]?.partner, deck_id: old[i]?.deck_id || null, deck_name: old[i]?.deck_name || "",
  life: start, poison: 0, energy: 0, exp: 0, treasure: 0, tax: 0, cmd: {} }));
let LF = (() => { try { const x = JSON.parse(localStorage.getItem("life") || "null"); if (x?.players) return x; } catch { /* fresh */ } return null; })()
  || { n: 4, start: 40, players: lfNew(4, 40), open: false, random: false, turn: { on: 0, num: 1, gameStart: 0, turnStart: 0 }, monarch: null, initiative: null, day: null, history: [] };
const lifeSave = () => { try { localStorage.setItem("life", JSON.stringify(LF)); } catch { /* full */ } };
const lfProfiles = () => { try { return JSON.parse(localStorage.getItem("lifeProfiles") || "[]"); } catch { return []; } };
function lifeReset(n = LF.n, start = LF.start) {
  let ps = lfNew(n, start, LF.players);
  if (LF.random) for (let i = ps.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ps[i], ps[j]] = [ps[j], ps[i]]; }
  LF = { ...LF, n, start, players: ps, open: true, turn: { on: LF.random ? Math.floor(Math.random() * n) : 0, num: 1, gameStart: Date.now(), turnStart: Date.now() }, monarch: null, initiative: null, day: null, history: [] };
  lifeSave();
}
const lfDead = p => p.life <= 0 || p.poison >= 10 || Object.values(p.cmd).some(v => (v[0] || 0) >= 21 || (v[1] || 0) >= 21);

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
  const ps = await Cards.printings(c.name).catch(() => [c]);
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

// ------------------------------------------------------------------------------------------------ the table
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
const fmtClock = ms => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s % 60).padStart(2, "0"); };
function lifeDraw() {
  const n = LF.players.length, L = lfSeats(n);
  let el = $(".life"); if (!el) { el = document.createElement("div"); el.className = "life lt"; document.body.appendChild(el); }
  el.style.gridTemplateColumns = `repeat(${L.cols},1fr)`; el.style.gridTemplateRows = `repeat(${L.rows},1fr)`;
  el.innerHTML = LF.players.map((p, i) => { const [c, r, w, h, rot] = L.s[i], dead = lfDead(p), cm = Object.values(p.cmd).reduce((m, v) => Math.max(m, v[0] || 0, v[1] || 0), 0);
    return `<div class="p ${dead ? "dead" : ""} ${LF.turn.on === i ? "turn" : ""}" data-p="${i}" data-rot="${rot}" style="grid-column:${c + 1}/span ${w};grid-row:${r + 1}/span ${h};--pc:${p.color}">
      <div class="pi"><div class="bg" style="background-image:${p.art ? `url('${esc(p.art)}')` : "none"}${p.partner && p.art2 ? `,url('${esc(p.art2)}')` : ""};${p.partner && p.art2 ? "background-size:50% 100%,50% 100%;background-position:left,right;background-repeat:no-repeat" : ""}"></div>
        <button class="half minus" data-l="${i}" data-d="-1"><span>−</span></button><button class="half plus" data-l="${i}" data-d="1"><span>+</span></button>
        <div class="nm" data-pm="${i}">${LF.monarch === i ? "👑 " : ""}${LF.initiative === i ? "🏰 " : ""}${esc(p.name)}</div>
        <div class="v">${p.life}</div><div class="delta" id="ld${i}"></div>
        <div class="ex" data-pm="${i}">${cm ? `<span><i class="ms ms-commander"></i> ${cm}</span>` : ""}${LF_KEYS.filter(([k]) => p[k]).map(([k, , ic]) => `<span><i class="${ic}"></i> ${p[k]}</span>`).join("")}<span class="more">${icon("add", "s")}</span></div>
        ${dead ? `<div class="skull" data-pm="${i}">☠<small>Defeated</small></div>` : ""}</div></div>`; }).join("")
    + `<div class="mid"><button data-m="menu" class="hub">${icon("menu")}</button><div class="clock" id="lclock"></div></div>`;
  requestAnimationFrame(() => el.querySelectorAll(".p").forEach(pe => { const r = pe.getBoundingClientRect(), rot = +pe.dataset.rot, pi = pe.querySelector(".pi");
    const side = Math.abs(rot) === 90; pi.style.width = (side ? r.height : r.width) + "px"; pi.style.height = (side ? r.width : r.height) + "px"; pi.style.transform = `translate(-50%,-50%) rotate(${rot}deg)`; }));
  let hold = null, rep = null;
  const stop = () => { clearTimeout(hold); clearInterval(rep); hold = rep = null; };
  el.onpointerdown = e => { const b = e.target.closest("[data-l]"); if (!b) return; const i = +b.dataset.l, d = +b.dataset.d; b.classList.add("hit");
    hold = setTimeout(() => { hold = "long"; lfBump(i, d * 10); rep = setInterval(() => lfBump(i, d * 10), 700); }, 450); };
  el.onpointerup = el.onpointercancel = e => { const b = e.target.closest("[data-l]"); el.querySelectorAll(".hit").forEach(x => x.classList.remove("hit")); const was = hold; stop(); if (b && was !== "long" && e.type === "pointerup") lfBump(+b.dataset.l, +b.dataset.d); };
  el.onclick = e => { const pm = e.target.closest("[data-pm]"); if (pm) return lfPlayer(+pm.dataset.pm); const m = e.target.closest("[data-m]"); if (m) lfHub(); };
  clearInterval(lifeDraw.tick); lifeDraw.tick = setInterval(() => { const c = $("#lclock"); if (!c) return clearInterval(lifeDraw.tick); c.innerHTML = `T${LF.turn.num} · ${fmtClock(Date.now() - LF.turn.turnStart)}<br><small>${fmtClock(Date.now() - LF.turn.gameStart)}</small>`; }, 1000);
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
/** One player's counters and commander damage taken (from each opponent, both partners). */
function lfPlayer(i) {
  const p = LF.players[i];
  const body = () => `<div class="shead" style="margin:-14px -18px 12px;border-color:${p.color}">${esc(p.name)} <span class="muted" style="font-weight:400">· ${p.life} life</span></div>
    <div class="hd" style="margin-top:0">Commander damage taken</div>
    ${LF.players.map((q, j) => j === i ? "" : `<div class="row" style="padding:6px 0;gap:10px"><span style="width:12px;height:36px;border-radius:4px;background:${q.color};flex:none"></span><div class="grow">${esc(q.name)}</div>
      ${[0, ...(q.partner ? [1] : [])].map(k => `<div class="row" style="gap:2px">${q.partner ? `<span class="muted small">${k ? "2nd" : "1st"}</span>` : ""}<button class="ib" data-cd="${j},${k}" data-d="-1">${icon("remove")}</button><b style="min-width:30px;text-align:center;font-size:20px" class="${((p.cmd[j] || [])[k] || 0) >= 21 ? "bad" : ""}">${(p.cmd[j] || [])[k] || 0}</b><button class="ib" data-cd="${j},${k}" data-d="1">${icon("add")}</button></div>`).join("")}</div>`).join("") || `<p class="muted">Solo game: no opponents.</p>`}
    <p class="muted small" style="margin:2px 0 8px">Commander damage also takes the same life. 21 from one commander is lethal.</p>
    <div class="hd">Counters</div>${LF_KEYS.map(([k, l, ic]) => `<div class="row" style="padding:4px 0"><i class="${ic}" style="font-size:22px;width:30px;text-align:center"></i><div class="grow">${l}</div><button class="ib" data-k="${k}" data-d="-1">${icon("remove")}</button><b style="min-width:34px;text-align:center;font-size:20px" class="${k === "poison" && p.poison >= 10 ? "bad" : ""}">${p[k]}${k === "tax" ? "" : ""}</b><button class="ib" data-k="${k}" data-d="${k === "tax" ? 2 : 1}">${icon("add")}</button></div>`).join("")}
    <div class="chips" style="margin-top:12px"><button class="chip ${LF.monarch === i ? "on" : ""}" data-g="monarch">👑 Monarch</button><button class="chip ${LF.initiative === i ? "on" : ""}" data-g="initiative">🏰 Initiative</button>
      <button class="chip" data-a="name">${icon("edit", "s")} Name</button><button class="chip" data-a="art">${icon("star", "s")} Art</button>${p.partner ? `<button class="chip" data-a="art2">Partner art</button>` : ""}<button class="chip" data-a="color">Color</button></div>
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn primary" data-x="1">Done</button></div>`;
  const d = sheet(body(), async e => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.x) { closeSheet(); return lifeDraw(); }
    if (t.dataset.cd) { const [j, k] = t.dataset.cd.split(",").map(Number), dd = +t.dataset.d, v = p.cmd[j] || (p.cmd[j] = [0, 0]); if ((v[k] || 0) + dd < 0) return; v[k] = (v[k] || 0) + dd; p.life -= dd; lfLog(i, "cmd", -dd, j); }
    else if (t.dataset.k) { const k = t.dataset.k, dd = +t.dataset.d; p[k] = Math.max(0, p[k] + dd); lfLog(i, k, dd); }
    else if (t.dataset.g) { LF[t.dataset.g] = LF[t.dataset.g] === i ? null : i; }
    else if (t.dataset.a === "name") { const v = await ask("Name", p.name); if (v) { p.name = v; saveProfile(p); } return lfPlayer(i); }
    else if (t.dataset.a === "art" || t.dataset.a === "art2") { closeSheet(); return lfArt(i, t.dataset.a === "art2"); }
    else if (t.dataset.a === "color") { closeSheet(); const v = await pick("Color", LF_COLORS.map(c => [c, `<span style="display:inline-block;width:120px;height:22px;border-radius:6px;background:${c}"></span>`]), p.color); if (v) { p.color = v; saveProfile(p); } lifeSave(); return lifeDraw(); }
    lifeSave(); d.querySelector(".box").innerHTML = body();
  });
}
/** The center button: next turn, dice, day/night, history, reset, players. */
async function lfHub() {
  const k = await menu(`Turn ${LF.turn.num} · ${esc(LF.players[LF.turn.on]?.name || "")}`, [["next", "chev", "Next turn"], ["dice", "dice", "Dice, coin, random player"],
    ["day", "flash", `Day / night: ${LF.day || "not started"}`], ["win", "star", "Game over: record the winner"], ["hist", "history", "History"], ["reset", "sync", "Restart (same players)"], ["setup", "settings", "Players and settings"], ["close", "close", "Leave the table"]]);
  if (k === "next") { LF.turn.on = (LF.turn.on + 1) % LF.players.length; let guard = 0; while (lfDead(LF.players[LF.turn.on]) && guard++ < 6) LF.turn.on = (LF.turn.on + 1) % LF.players.length; if (LF.turn.on === 0 || LF.random) LF.turn.num++; LF.turn.turnStart = Date.now(); lifeSave(); lifeDraw(); }
  else if (k === "dice") lifeDice();
  else if (k === "day") { LF.day = LF.day === "day" ? "night" : "day"; lifeSave(); toast(LF.day === "day" ? "☀ It's day" : "☾ It's night"); }
  else if (k === "hist") lfHistory();
  else if (k === "win") lfWinner();
  else if (k === "reset") { if (await confirmBox("Restart the game?", "Same players and art, life back to " + LF.start + ".", "Restart")) { lifeReset(); lifeDraw(); } }
  else if (k === "setup") { $(".life")?.remove(); LF.open = false; lifeSave(); go("life"); }
  else if (k === "close") { $(".life")?.remove(); LF.open = false; lifeSave(); go("home"); }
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

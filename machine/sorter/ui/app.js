/* Card Sorter touchscreen app. One page, a few views; it polls /api/state and redraws.
   On the machine's own screen it runs as http://localhost:8080/?kiosk=1 (on-screen keyboard, screen sleep). */
"use strict";
const KIOSK = new URLSearchParams(location.search).has("kiosk");
if (!KIOSK) document.body.classList.add("web");
// inside the Windows app (Card sorter page): that page has its own way back, so no Home here
const WIN = new URLSearchParams(location.search).has("win");
if (WIN) document.body.classList.add("win");
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = v => v == null ? "—" : "$" + Number(v).toFixed(2);
const api = async (path, body) => {
  const r = await fetch("/api/" + path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try { return await r.json(); } catch { return { ok: false, error: "Bad answer from the machine" }; }
};
const toast = (t, ms = 2600) => { const el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, ms); };
const RUNNING = ["starting", "running", "stopping"];

let S = null;            // last /api/state
let FORMATS = [];        // export formats (the same six as the Windows app)
fetch("/api/export-formats").then(r => r.json()).then(r => { FORMATS = r.formats || []; }).catch(() => {});
let view = "home";       // home | start | run | sessions | session | review | camera | tools | settings
let viewArg = null;
let lastDraw = "";

// --------------------------------------------------------------------------------------------- polling
async function poll() {
  try {
    const s = await (await fetch("/api/state")).json();
    S = s;
    if (typeof handleNotices === "function") handleNotices(s);
    applyTheme(s.settings.theme);
    if ((RUNNING.includes(s.state) || ["error", "estop"].includes(s.state)) && !["run", "review", "camera"].includes(view)) go("run");
    if (s.state === "stopped" && view === "home" && s.session) go("run");
    chrome();
    if (["home", "run", "settings"].includes(view)) render();
  } catch { $("#chips").innerHTML = `<span class="chip bad">Machine not answering</span>`; }
  setTimeout(poll, RUNNING.includes(S?.state) ? 700 : 1500);
}

// Look: dark / light / system, the same choice as the Windows app (Settings → Look)
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
function applyTheme(t) {
  const light = t === "light" || (t === "system" && !darkQuery.matches);
  document.documentElement.classList.toggle("light", light);
}
darkQuery.addEventListener?.("change", () => S && applyTheme(S.settings.theme));

function chrome() {
  const s = S;
  const hwc = s.hw.motors === "ready" ? "ok" : "warn";
  $("#chips").innerHTML = [
    `<span class="chip ${s.pc.online ? "ok" : "warn"}" title="${s.pc.online ? "The Windows app is connected" : "The Windows app isn't connected."}">${s.pc.online ? "● PC: " + esc(s.pc.name) : "○ No PC"}</span>`,
    `<span class="chip ${hwc}" title="The motor board: ready means the belts can move">Motors: ${esc(s.hw.motors)}</span>`,
    `<span class="chip" title="Which computer names the cards (change it in Settings)">Identify: ${esc(s.identifier)}</span>`,
    ({ raw: `<span class="chip">Tower: raw</span>`, single: `<span class="chip">Tower: 1 sleeve</span>`, double: `<span class="chip">Tower: 2 sleeves</span>` })[s.hw.tower]
      || (s.hw.tower === null ? `<span class="chip warn">No tower</span>` : ""),
    s.sim ? `<span class="chip warn">SIMULATION</span>` : "",
  ].join("");
  $("#clock").textContent = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  // alert banner
  const a = s.alert, el = $("#alert");
  document.body.classList.toggle("flash-red", !!a && ["jam", "estop"].includes(a.kind));
  if (!a) { el.hidden = true; } else {
    const red = ["jam", "estop"].includes(a.kind), blue = ["paused"].includes(a.kind);
    el.className = red ? "red" : blue ? "blue" : "orange";
    let btns = "";
    if (a.kind === "jam") btns = `<button data-act="continue">Cleared: carry on</button><button data-act="end">End session</button>`;
    if (a.kind === "estop") btns = `<button data-act="reset">Reset motor board</button>`;
    if (a.kind === "paused") btns = `<button data-act="resume">Resume</button>`;
    const icon = red ? "⛔" : a.kind === "full" ? "📦" : a.kind === "empty" ? "🃏" : a.kind === "nopc" ? "🖥" : "⏸";
    const html = `<span>${icon}</span><span class="grow">${esc(a.text)}</span>${btns}`;
    if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
    el.hidden = false;
    if (red || a.kind === "full") wake();
  }
  // update banner
  const u = s.update, ub = $("#update");
  if (u.available && !RUNNING.includes(s.state)) {
    const h = `<span class="grow">⬆ New version available: ${esc(u.latest)}<span class="muted small"> · ${esc(u.changes.slice(0, 2).join(" · "))}</span></span>
      <button data-act="update" ${u.updating ? "disabled" : ""}>${u.updating ? "Updating…" : "Update now"}</button>`;
    if (ub.dataset.h !== h) { ub.innerHTML = h; ub.dataset.h = h; }
    ub.hidden = false;
  } else ub.hidden = true;
  drawNav();
  // e-stop: whenever anything can move
  $("#estop").hidden = !(RUNNING.includes(s.state) || view === "tools" || s.state === "error");
}

// --------------------------------------------------------------------------------------------- navigation
// Every page but Home gets the same top bar: ‹ Back (one level up), ⌂ Home on pages deeper than one level,
// and the page name. No other Back / Done / Cancel buttons on the pages themselves.
let reviewFrom = "session";
function navFor() {
  const busy = S && (RUNNING.includes(S.state) || ["error", "estop"].includes(S.state));
  switch (view) {
    case "home": return null;
    case "run":
      if (busy || !S?.session) return { title: S?.session ? "Sorting" : "Nothing running", back: busy ? null : "home" };
      return { title: "Session stopped", back: "home", backLabel: "‹ Finish later" };
    case "start": return { title: "Start sorting", back: "home" };
    case "sessions": return { title: "Sessions", back: "home" };
    case "session": return { title: "Session", back: "sessions", home: true };
    case "review": return { title: "Review cards", back: reviewFrom, backArg: viewArg, home: true };
    case "camera": return { title: "Camera", back: "home" };
    case "photos": return { title: "Identify photos", back: viewArg ? "session" : "home", backArg: viewArg, home: !!viewArg };
    case "tools": return { title: "Tools", back: "home" };
    case "collection": return { title: "Collection", back: "home" };
    case "checks": return { title: "Systems check", back: "home" };
    case "settings": return { title: "Settings", back: "home" };
    case "packs": return { title: "Packs & lots", back: "home" };
    case "plan": return { title: "Full A–Z sort", back: "session", backArg: viewArg, home: true };
    case "labels": return { title: "Box labels", back: "session", backArg: viewArg, home: true };
    case "tokens": return { title: "Pair tokens", back: "session", backArg: viewArg, home: true };
  }
  return { title: "", back: "home" };
}
function drawNav() {
  const n = navFor();
  if (n && WIN) { n.home = false; if (n.back === "home") n.back = null; }
  document.body.classList.toggle("sub", !!n);
  if (!n) return;
  const back = n.back === "home" ? `<button class="btn" data-act="nav-home">${n.backLabel || "‹ Back"}</button>`
    : n.back ? `<button class="btn" data-go="${n.back}" ${n.backArg ? `data-arg="${esc(n.backArg)}"` : ""}>‹ Back</button>` : "";
  const html = back + (n.home ? `<button class="btn" data-act="nav-home">⌂ Home</button>` : "") + `<span class="ptitle">${esc(n.title)}</span>`;
  if ($("#nav").dataset.h !== html) { $("#nav").innerHTML = html; $("#nav").dataset.h = html; }
}
function go(v, arg = null) {
  if (v === "review" && view !== "review") reviewFrom = view === "run" ? "run" : "session";
  view = v; viewArg = arg; lastDraw = ""; closeModal(); hideKbd(); render(true); drawNav(); if (S) chrome();
}
function render(force) {
  const html = VIEWS[view]?.();
  if (html === undefined) return;
  if (!force && html === lastDraw) return;
  lastDraw = html;
  const keep = document.activeElement?.id;
  $("#view").innerHTML = html;
  if (keep && $("#" + keep)) { const k = $("#" + keep); k.focus(); if (k.setSelectionRange && k.value) try { k.setSelectionRange(k.value.length, k.value.length); } catch { /* not a text box */ } }
  AFTER[view]?.();
}
const AFTER = {};

// --------------------------------------------------------------------------------------------- views
const VIEWS = {
  home() {
    if (!S) return "";
    const s = S;
    const last = s.session ? "" : "";
    return `<div class="home">
      <button class="tile gohome" data-go="start" style="grid-row:span ${KIOSK ? 3 : 4}"><span class="ico">▶</span><span><div class="t">Start sorting</div>
        <div class="s">${esc(s.settings.lastMode)} · ${s.binsInUse} bins · identifying on ${esc(s.identifier)}</div></span></button>
      <button class="tile" data-go="sessions"><span class="ico">🗂</span><span><div class="t">Sessions</div><div class="s">History, review cards, run again, download CSVs</div></span></button>
      <button class="tile" data-go="collection"><span class="ico">📚</span><span><div class="t">Collection</div><div class="s">Everything you've added: search, filter, edit, export</div></span></button>
      <button class="tile" data-go="packs"><span class="ico">🎁</span><span><div class="t">Packs & lots</div><div class="s">Build random packs or bulk lots from your collection</div></span></button>
      ${KIOSK ? "" : `<button class="tile" data-go="photos"><span class="ico">🖼</span><span><div class="t">Identify photos</div><div class="s">Card photos from this phone or PC, no machine needed</div></span></button>`}
      <button class="tile" data-go="camera"><span class="ico">📷</span><span><div class="t">Camera</div><div class="s">Live view for focusing</div></span></button>
      <button class="tile" data-go="tools"><span class="ico">🛠</span><span><div class="t">Tools</div><div class="s">Home belt, test doors, bin levels</div></span></button>
      <button class="tile" data-go="checks"><span class="ico">🩺</span><span><div class="t">Systems check</div><div class="s">Motors, servos, sensors, camera, storage</div></span></button>
      <button class="tile" data-go="settings"><span class="ico">⚙</span><span><div class="t">Settings</div><div class="s">Alerts, exports, prices, look, screen, updates · ${esc(s.version)}</div></span></button>
    </div>${last}`;
  },

  run() {
    if (!S) return "";
    const s = S, ss = s.session;
    if (!ss) { return `<div class="panel muted">No session is open.</div>`; }
    const lc = s.lastCard;
    const showLast = s.settings.priceShow !== "top", showTop = s.settings.priceShow !== "last";
    const stopped = s.state === "stopped";
    const levels = s.levels || [];
    const counts = ss.binCounts || {};
    const now = ss.binNow || {}, lots = ss.lots || {};
    const bins = ss.binLabels.map((label, i) => {
      const b = i + 1, lv = levels[i];
      const full = s.alert?.kind === "full" && (s.alert.bins || []).includes(b);
      const lotFull = lots[b] && (now[b] || 0) >= lots[b];
      return `<div class="bin ${b === ss.binsInUse ? "end" : ""} ${full || lotFull ? "full" : ""} ${lc && lc.bin === b ? "hit" : ""}">
        <div class="n">BIN ${b}${b === ss.binsInUse ? " · END" : ""}</div><div class="c">${counts[b] || 0}</div>
        <div class="l">${esc(label)}</div>${lots[b] ? `<div class="lot small">${now[b] || 0} / ${lots[b]} in the bin${lotFull ? " · FULL" : ""}</div>` : ""}
        ${true ? `<button class="emptyb" data-act="emptybin" data-arg="${b}" title="I emptied this bin">Emptied</button>` : ""}
        ${lv != null ? `<div class="lvl" style="width:${lv}%;background:${lv > 85 ? "var(--warn)" : "var(--accent)"}"></div>` : ""}</div>`;
    }).join("");
    const elapsed = ss.started ? Math.max(0, Math.round((Date.now() - new Date(ss.started)) / 60000)) : 0;
    const stats = [
      [ss.cards, "cards"], [s.rate.toFixed(1), "per min"],
      showLast ? [money(lc?.price), "last price"] : [ss.flagged, "flagged"],
      showTop ? [money(ss.top?.price), "highest" + (ss.top ? " · " + esc(ss.top.name) : "")] : [money(ss.total), "total value"],
    ].map(([v, k]) => `<div class="stat"><div class="v">${v}</div><div class="k">${k}</div></div>`).join("");
    const lastHtml = lc ? `
      <div class="photo" style="background-image:url('/api/sessions/${ss.id}/photo/${lc.n}?t=${lc.n}')"></div>
      <div class="name">${esc(lc.name)}</div>
      <div class="muted">${esc(lc.set)} ${lc.setCode ? "· " + esc(lc.setCode) + " #" + esc(lc.number) : ""} ${lc.finish && lc.finish !== "nonfoil" ? "· " + esc(lc.finish) : ""}</div>
      <div class="row"><span class="binbadge ${lc.flagged ? "flag" : ""}">→ Bin ${lc.bin} · ${esc(lc.flagged ? "Flagged: " + (lc.flagReason || "") : lc.binLabel)}</span>
        ${showLast ? `<span class="binbadge">${money(lc.price)}</span>` : ""}</div>`
      : `<div class="photo"></div><div class="name muted">${s.phase === "homing" ? "Homing the belt…" : "Waiting for the first card…"}</div>`;
    const controls = stopped && ss.mode === "Tokens" ? tokenRunControls(ss) : stopped ? `
        <button class="btn big primary" data-go="review" data-arg="${ss.id}" ${ss.toReview ? "" : "disabled"}>⚑ Review flagged (${ss.toReview})</button>
        <button class="btn big" data-act="finish">✓ Finish${ss.mode === "Catalog" ? " & save CSVs" : ""}</button>
        ${ss.guest ? friendSendBtn(ss) : ss.mode === "Catalog" ? `<button class="btn big" data-act="tocollection" data-arg="${ss.id}">＋ Collection</button>` : ""}`
      : s.state === "stopping" ? `<button class="btn big" disabled>Clearing the track…</button>`
      : `<button class="btn big ${s.paused ? "primary" : "warnb"}" data-act="${s.paused ? "resume" : "pause"}">${s.paused ? "▶ Resume" : "⏸ Pause"}</button>
         <button class="btn big danger" data-act="stop">■ Stop session</button>`;
    return `<div class="run">
      <div class="last panel">${lastHtml}</div>
      <div style="display:flex;flex-direction:column;gap:14px;min-height:0">
        <div class="row"><div class="grow"><h1 style="margin:0">${esc(ss.name)}</h1>
          <div class="muted small">${esc(ss.mode)} · ${stopped ? "stopped" : s.paused ? "paused" : s.state} · ${elapsed} min · identifying on ${esc(s.identifier)}${ss.noCard ? ` · ${ss.noCard} empty photos` : ""}${ss.scanOnly ? " · scan only" : ""}</div></div></div>
        <div class="stats">${stats}</div>
        <div class="bins">${bins}</div>
        <div class="controls">${controls}</div>
      </div></div>`;
  },

  start() { return startView(); },
  photos() { return photosView(); },
  sessions() { return sessionsView(); },
  session() { return sessionView(); },
  review() { return reviewView(); },
  camera() {
    return `<div style="display:flex;flex-direction:column;height:100%;gap:12px;overflow:hidden">
      <div class="row"><span class="seg"><button class="${camExp === "auto" ? "on" : ""}" data-act="camexp" data-arg="auto">Auto brightness</button><button class="${camExp === "fixed" ? "on" : ""}" data-act="camexp" data-arg="fixed">As when sorting</button></span>
        <span class="muted small grow">Lens tip to card: 115 mm (4½″), adjustable 100–135 mm on the lid. Turn the focus ring until the card text is sharp. "As when sorting" is dark without the hood lights.</span></div>
      <img id="camimg" class="cam" alt="camera"></div>`;
  },
  tools() {
    const t = [["home", "⌂ Home the belt", "A fin stops on the scan station"], ["index", "→ Move one station", "Track moves 122 mm"],
      ["feed", "⤓ Feed 50 mm", "Turns the feed roller"], ["doors", "🚪 Test doors", "Each door opens and shuts twice"],
      ["levels", "📏 Bin levels", "Distance to each stack"], ["tower", "🗼 Which tower?", "Reads the tower-ID magnets"],
      ["calib-shot", "▦ Lens photo", "Checkerboard under the camera, then tap (8+ times, move it each time)"],
      ["calib-done", "✓ Finish lens calibration", "Works out the lens correction from the photos"],
      ["motors-off", "🔌 Motors off", "Belts turn by hand"]]
      .concat(S && S.sim ? [["sim-pc-off", "🖥 Pretend PC off", "Simulator: the PC goes away"], ["sim-pc-hang", "🖥 Pretend PC hangs", "Simulator: the PC stops answering mid-card"],
        ["sim-pc-on", "🖥 Pretend PC on", "Simulator: the PC is back"]] : []);
    return `<p class="muted" style="margin-top:0">Setup and tests. The red STOP button cuts the motors at once.</p>
      <div class="bins">${t.map(([k, n, d]) => `<button class="tile" style="min-height:130px" data-tool="${k}"><span class="t" style="font-size:22px">${n}</span><span class="s">${d}</span></button>`).join("")}
      <button class="tile" style="min-height:130px" data-act="lights"><span class="t" style="font-size:22px">💡 Lights</span><span class="s">On / off</span></button></div>
      <div id="toolout" class="panel" style="margin-top:14px">Pick a tool.</div>`;
  },
  settings() {
    if (!S) return "";
    const st = S.settings;
    const seg = (key, opts) => `<span class="seg">${opts.map(([v, l]) => `<button class="${String(st[key]) === String(v) ? "on" : ""}" data-set="${key}" data-val="${v}">${l}</button>`).join("")}</span>`;
    const u = S.update;
    return `<div class="list">
      <div class="panel"><h3>Identify cards on</h3>${seg("identifyOn", [["auto", "PC, else this machine"], ["pc", "PC only"], ["machine", "This machine only"]])}
        <p class="muted small">${{
          auto: "The MTG Scanner app on your PC identifies cards while it's connected (Settings → Phone link on): it's faster. When the PC isn't there, or drops out partway through a card, this machine identifies the card itself with the same recognition engine (same catalog, same AI model, same rules), so sorting carries on.",
          pc: "Only the PC identifies. With no PC, each card's photo is kept and the card goes to the Flagged bin, to identify later.",
          machine: "This machine identifies every card itself and never asks the PC. Slower than the PC (time per card below).",
        }[st.identifyOn] || ""}</p>
        <div class="muted small">On this machine: ${esc(machineIdText(S.machineId))}</div>
        <p class="muted small" style="margin-bottom:0">The machine downloads the card catalog once (about 220 MB, needs the internet) and keeps it up to date. Its close-up checks between look-alike printings use card pictures from Scryfall: without internet it still identifies, it just flags a few more cards for you to check.</p></div>
      <div class="panel"><h3>Recognition</h3><div class="checks"><label><input type="checkbox" data-check="assumeNonFoil" ${st.assumeNonFoil ? "checked" : ""}>
        <span>Assume non-foil when the photo can't tell<div class="muted small">Off: those cards are flagged "foil or not?" in a Catalog session. Turn on once the camera can see foil sheen.</div></span></label></div></div>
      <div class="panel"><h3>Export formats</h3><p class="muted small" style="margin-top:0">Finish writes these for Catalog sessions (Sessions → a session → Export writes any of them again).</p>
        <div class="checks">${FORMATS.map(f => `<label><input type="checkbox" data-fmt="${f.key}" ${st.exportFormats.includes(f.key) ? "checked" : ""}><span>${esc(f.title)}<div class="muted small">${esc(f.about)}</div></span></label>`).join("")}</div></div>
      <div class="panel"><h3>Card price source</h3>${seg("priceSource", [["tcgplayer", "TCGplayer"], ["cardkingdom", "Card Kingdom"], ["cardmarket", "Cardmarket"], ["manapool", "Mana Pool"], ["average", "Market average"]])}
        <p class="muted small">Every scan keeps all four sellers' prices and the average, and is marked with the one chosen here (the marked price also sorts cards into price bins). TCGplayer is its market price, so TCGplayer Direct prices don't count.</p>
        <div class="checks">${[["tcgplayer", "TCGplayer"], ["cardkingdom", "Card Kingdom"], ["cardmarket", "Cardmarket"], ["manapool", "Mana Pool"]].map(([k, l]) => `<label><input type="checkbox" data-avg="${k}" ${(st.priceAverage || []).includes(k) ? "checked" : ""}><span>Include ${l} in the market average</span></label>`).join("")}</div>
        <div class="row" style="margin-top:8px"><div class="grow muted small">Card Kingdom, Mana Pool and the euro rate need a download (internet). Cardmarket is looked up per scan.</div><button class="btn" data-act="prices">Update prices</button></div></div>
      <div class="panel"><h3>Price shown while sorting</h3>${seg("priceShow", [["last", "Last card"], ["top", "Highest so far"], ["both", "Both"]])}</div>
      <div class="panel"><h3>Look</h3>${seg("theme", [["dark", "Dark"], ["light", "Light"], ["system", "System"]])}
        <p class="muted small" style="margin-bottom:0">System follows this device's light / dark setting.</p></div>
      <div class="panel"><h3>Screen sleep</h3>${seg("sleepMinutes", [[0, "Never"], [5, "5 min"], [10, "10 min"], [30, "30 min"]])}
        <p class="muted small">Never sleeps while sorting. Tap to wake.</p>
        <h3 style="margin-top:12px">Brightness</h3>${seg("brightness", [[30, "Low"], [60, "Medium"], [100, "High"]])}</div>
      <div class="panel"><h3>Software</h3><div class="row"><div class="grow">Version ${esc(S.version)}<div class="muted small">${u.available ? "Update available: " + esc(u.latest) : u.error ? esc(u.error) : "Up to date (checks every 30 min)."}</div></div>
        <button class="btn" data-act="checkupdate">${u.checking ? "Checking…" : "Check now"}</button>
        ${u.available ? `<button class="btn primary" data-act="update">Update now</button>` : ""}</div></div>
      <div class="panel row"><div class="grow">Shut down the Pi before unplugging the machine.</div><button class="btn danger" data-act="shutdown">Shut down</button></div></div>`;
  },
};

function machineIdText(m) {
  if (!m) return "";
  const t = m.avgMs ? ` · about ${(m.avgMs / 1000).toFixed(1)} s per card` + (m.lastMs ? ` (last ${(m.lastMs / 1000).toFixed(1)} s)` : "") : "";
  return (m.detail || m.state) + t;
}

// --------------------------------------------------------------------------------------------- start screen
/** A mode's own set lock, as the set picker writes it ("LTR, LTC"). */
const lockText = mode => (ST.locks[mode] || []).join(", ").toUpperCase();
let ST = null;   // {opts, name, mode, setup, labels, src}
async function openStart() {
  const [o, fx] = await Promise.all([api("setup-options"), api("collection/facets").catch(() => null)]);
  ST = { opts: o, fx, name: o.defaultName, mode: o.lastMode || "Catalog", setup: o.last, src: "last",
         locks: o.setLocks || {} };
  ST.sets = lockText(ST.mode);
  if (window.PLAN_SETUP) { ST.setup = PLAN_SETUP.setup; ST.name = PLAN_SETUP.name; ST.mode = "Sort"; ST.src = "plan"; window.PLAN_SETUP = null; }
  await relabel();
  render(true);
}
async function relabel() { const r = await api("labels", { setup: ST.setup }); ST.setup = r.setup; ST.labels = r.labels; }
function startView() {
  if (!ST) { openStart(); return `<div class="panel">Loading…</div>`; }
  const o = ST.opts;
  const srcs = [["last", "Last used"]].concat(o.pc ? [["pc", "My PC setup"]] : [])
    .concat(o.saved.map((x, i) => ["saved:" + i, "★ " + x.name]))
    .concat((o.pcSaved || []).map((x, i) => ["pcsaved:" + i, "★ " + x.name + " (PC)"]))
    .concat([["Price", "By price"], ["Color", "By color"], ["Type", "By card type"], ["Alphabet", "Alphabetical"], ["Rarity", "By rarity"], ["Set", "By set"],
      ["Mana value", "By mana value"], ["Finish", "By finish"], ["Sift", "Sift, then sort"]]);
  const bins = ST.labels.map((l, i) => {
    const b = i + 1, end = b === ST.setup.binsInUse;
    const to = (ST.setup.binTargets || {})[b];
    const r = (ST.setup.rules || [])[i], star = !end && r && r.trump ? ` · ★ ${prioRank(b)}` : "";
    return `<div class="bin ${end ? "end" : ""}" ${end ? "" : `data-editbin="${b}"`}><div class="n">BIN ${b}${end ? " · END" : star + " · tap to edit"}</div><div class="l">${esc(l)}</div>${to ? `<div class="l" style="color:var(--teal)">→ ${esc(to.name)}</div>` : ""}</div>`;
  }).join("");
  return `<div class="start">
    <div class="panel">
      <div class="field"><h3>Session name</h3><input id="sname" class="input" value="${esc(ST.name)}" data-kbd></div>
      <div class="field"><h3>Mode</h3><span class="seg full"><button class="${ST.mode === "Catalog" ? "on" : ""}" data-mode="Catalog">📋 Catalog</button><button class="${ST.mode === "Sort" ? "on" : ""}" data-mode="Sort">🗂 Sort only</button><button class="${ST.mode === "Tokens" ? "on" : ""}" data-mode="Tokens">🪙 Tokens</button></span>
        <div class="muted small">${ST.mode === "Catalog" ? "Identify, sort, and save " + ((S?.settings.exportFormats || ["ManaBox", "Moxfield"]).join(" + ")) + " (Settings → Export formats)." : ST.mode === "Tokens" ? "Every token goes to the same bin, in order. Run the stack, flip it over, run pass 2: the two sides are paired by scan order. Nothing is flagged or sent to an unknown bin." : "Sort into bins; no CSVs."}</div></div>
      <div class="field"><h3>Only these sets (optional): set lock</h3>${setPicker("ssets", ST.sets)}
        <div class="muted small">Opening boosters? Lock to their sets: only those printings are considered, so it can't drift to a reprint. A card from any other set is flagged. Add any bonus sheet the boosters include (e.g. SPG).</div></div>
      <div class="field"><h3>Identifying on</h3><div>${esc(S?.identifier || "")}</div></div>
      ${friendHtml()}
      <div class="row" style="margin-top:20px"><button class="btn big primary grow" data-act="go">▶ Start${ST.guest ? " for " + esc(ST.guest.email) : ""}</button></div>
      ${(o.unfinished || []).filter(u => u.source !== "photos").length ? `<h3 style="margin-top:22px">Or continue a session</h3><div class="list">${o.unfinished.filter(u => u.source !== "photos").map(u =>
        `<button class="item" data-act="keepgoing" data-arg="${u.id}"><div class="grow" style="text-align:left"><div style="font-weight:700">⏯ ${esc(u.name)}</div>
          <div class="muted small">${esc(u.mode)} · ${u.cards} cards so far · its own bins</div></div></button>`).join("")}</div>` : ""}
    </div>
    <div class="panel">
      <h3>Bins (${ST.setup.binsInUse} on this machine)</h3>
      <div class="srcs" style="margin-bottom:12px">${srcs.map(([k, l]) => `<button class="${ST.src === k ? "on" : ""}" data-src="${k}">${esc(l)}</button>`).join("")}</div>
      <div class="binedit">${bins}</div>
      ${binTargetsHtml()}
      <div class="row" style="margin-top:12px"><button class="btn small" data-act="savesetup">★ Save these bins as…</button>
        ${ST.src.startsWith("saved:") ? `<button class="btn small danger" data-act="delsetup">Delete this saved setup</button>` : ""}
        <span class="muted small grow">Bins are tried from bin 1 (★ priority bins first, in bin order: ★1, ★2…). Drag a bin onto another to swap them; the END bin takes flagged cards and anything no bin takes. Want a Flagged-only END bin? Give another bin "Everything" (it can span several bins).</span></div>
      ${runOptionsHtml()}
    </div></div>`;
}

async function pickSource(k) {
  const o = ST.opts;
  readRunOptions();
  ST.name = $("#sname")?.value ?? ST.name; ST.sets = $("#ssets")?.value ?? ST.sets;
  ST.src = k;
  if (k === "last") ST.setup = o.last;
  else if (k === "pc") ST.setup = o.pc;
  else if (k.startsWith("saved:")) ST.setup = o.saved[+k.slice(6)].setup;
  else if (k.startsWith("pcsaved:")) ST.setup = o.pcSaved[+k.slice(8)].setup;
  else ST.setup = (await api("preset", { setup: ST.setup, by: k })).setup;
  await relabel(); render(true);
}

// --------------------------------------------------------------------------------------------- sessions
let SL = null, SD = null, SLF = { q: "", mode: "", state: "", from: "", to: "", set: "" };
function sessionsView() {
  if (!SL) { api("sessions?" + new URLSearchParams(Object.fromEntries(Object.entries(SLF).filter(([, v]) => v))).toString()).then(r => { SL = r.sessions; render(true); }); return `<div class="panel">Loading…</div>`; }
  const items = SL.map(s => {
    const tag = s.state === "finished" ? `<span class="tag ok">finished</span>` : s.state === "running" ? `<span class="tag">running</span>` : `<span class="tag warn">not finished</span>`;
    return `<div class="item" data-go="session" data-arg="${s.id}"><div class="grow"><div style="font-weight:700">${s.source === "photos" ? "🖼 " : ""}${esc(s.name)}</div>
      <div class="muted small">${s.guest ? `👤 For ${esc(s.guest.email)} · ` : ""}${new Date(s.started).toLocaleString()} · ${esc(s.mode)} · ${s.cards} cards · ${money(s.total)}</div></div>
      ${s.toReview ? `<span class="tag warn">⚑ ${s.toReview} to review</span>` : ""}${tag}</div>`;
  }).join("") || `<div class="panel muted">No sessions match.</div>`;
  const f = SLF;
  return `<div class="panel" style="margin-bottom:12px"><div class="row" style="flex-wrap:wrap">
      <input id="sf_q" class="input grow" style="min-width:180px" placeholder="🔍 Session name" value="${esc(f.q)}" data-kbd>
      <select id="sf_mode" class="input" style="width:auto"><option value="">Any mode</option><option ${f.mode === "Catalog" ? "selected" : ""}>Catalog</option><option ${f.mode === "Sort" ? "selected" : ""}>Sort</option><option ${f.mode === "Tokens" ? "selected" : ""}>Tokens</option></select>
      <select id="sf_state" class="input" style="width:auto"><option value="">Any state</option><option value="finished" ${f.state === "finished" ? "selected" : ""}>Finished</option><option value="stopped" ${f.state === "stopped" ? "selected" : ""}>Not finished</option></select>
      <label class="muted small">From <input id="sf_from" type="date" class="input" style="width:auto" value="${esc(f.from)}"></label>
      <label class="muted small">To <input id="sf_to" type="date" class="input" style="width:auto" value="${esc(f.to)}"></label>
      <div style="min-width:220px">${setPicker("sf_set", f.set || "")}</div>
      <button class="btn" data-act="sess-filter">Filter</button><button class="btn" data-act="sess-clear">Clear</button></div>
      <div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap"><span class="muted small">Quick dates:</span>${[["Today", 0], ["Last 7 days", 6], ["Last 30 days", 29], ["This year", "y"]].map(([l, d]) => `<button class="btn small" data-act="sess-range" data-arg="${d}">${l}</button>`).join("")}</div></div>
    <div class="row" style="margin-bottom:10px"><p class="muted small grow" style="margin:0">Open a session to run it again with the same settings. Download on any phone or PC on your Wi-Fi at <b>http://sorter.local:8080</b>. Your PC app also backs up every finished session automatically.</p>
      ${KIOSK ? "" : `<button class="btn primary" data-go="photos">🖼 Identify photos</button>`}</div>
    <div class="list">${items}</div>`;
}
function sessionView() {
  if (!SD || SD.id !== viewArg) { api("sessions/" + viewArg).then(r => { SD = r.session; render(true); }); return `<div class="panel">Loading…</div>`; }
  const s = SD;
  const bins = s.source === "photos" ? "" : `<div class="bins" style="margin-bottom:14px">${s.binLabels.map((l, i) => `<div class="bin ${i + 1 === s.binsInUse ? "end" : ""}"><div class="n">BIN ${i + 1}</div><div class="c">${s.binCounts[i + 1] || 0}</div><div class="l">${esc(l)}</div></div>`).join("")}</div>`;
  const files = (s.exports || []).map(f => `<a class="btn primary" href="/api/sessions/${s.id}/file/${encodeURIComponent(f)}" download>⬇ ${esc(f.split(" - ").pop())}</a>`).join("");
  const isOpen = S?.session?.id === s.id && RUNNING.includes(S.state);
  const open = s.state !== "finished" && !isOpen;
  const lock = (s.setLock || []).length ? ` · locked to ${esc(s.setLock.join(", ").toUpperCase())}` : "";
  return `<div class="row" style="margin-bottom:12px"><div class="grow"><h1 style="margin:0">${s.source === "photos" ? "🖼 " : ""}${esc(s.name)}</h1>
      <div class="muted small">${new Date(s.started).toLocaleString()} · ${esc(s.mode)} · ${s.cards} cards · ${s.flagged} flagged · total ${money(s.total)}${s.top ? " · highest " + esc(s.top.name) + " " + money(s.top.price) : ""}${lock}</div></div>
      </div>
    ${bins}
    <div class="row" style="flex-wrap:wrap">
      <button class="btn big ${s.toReview ? "primary" : ""}" data-go="review" data-arg="${s.id}">⚑ Review cards (${s.toReview} to check)</button>
      ${s.mode === "Tokens" ? tokenSessionButtons(s) : ""}
      ${open && s.source !== "photos" ? `<button class="btn big" data-act="keepgoing" data-arg="${s.id}">⏯ Keep scanning into it</button>` : ""}
      ${open && !KIOSK ? `<button class="btn big" data-go="photos" data-arg="${s.id}">＋ Add photos</button>` : ""}
      ${open ? `<button class="btn big" data-act="finishsess" data-arg="${s.id}">✓ Finish${s.mode === "Catalog" ? " & save CSVs" : ""}</button>` : ""}
      ${s.guest ? friendSendBtn(s) : s.mode === "Catalog" ? `<button class="btn big" data-act="tocollection" data-arg="${s.id}">＋ Add to collection</button>` : ""}
      ${s.cards > 0 ? `<button class="btn big" data-go="labels" data-arg="${s.id}">🏷 Box labels</button>` : ""}
      ${s.cards > 0 ? `<button class="btn big" data-go="plan" data-arg="${s.id}">🔤 Plan a full A–Z sort</button>` : ""}
      ${s.source !== "photos" ? `<button class="btn big" data-act="rerun" data-arg="${s.id}">↻ Run again with these settings</button>` : ""}
    </div>
    <div class="row" style="margin-top:12px;flex-wrap:wrap">${files}<a class="btn" href="/api/sessions/${s.id}/bundle.zip" download>⬇ Everything (.zip)</a>
      ${s.mode === "Catalog" ? `<button class="btn" data-act="exportsess" data-arg="${s.id}">⇩ Export…</button>` : ""}</div>
    <div class="row" style="margin-top:14px"><button class="btn small" data-act="rename" data-arg="${s.id}">Rename</button>
      ${isOpen ? "" : `<button class="btn small danger" data-act="delsess" data-arg="${s.id}">Delete session</button>`}</div>`;
}

// --------------------------------------------------------------------------------------------- identify photos
// The Windows app's "Identify card photos": pick or drop photos (one card each) from a phone or PC. They're
// identified (on the PC while it's connected, else this machine) into a photo session, then reviewed like any other.
let PH = null;   // {sid, name, queue, done, results}
function photosView() {
  if (!PH || PH.sid !== viewArg) PH = { sid: viewArg || null, queue: 0, done: 0, results: [], sets: (S?.settings.setLocks?.Catalog || []).join(", ").toUpperCase() };
  const head = PH.sid ? "" : `<div class="row" style="margin-bottom:12px"><div class="field grow"><h3>Session name</h3><input id="phname" class="input" placeholder="Photos ${new Date().toLocaleDateString()}"></div>
      <div class="field grow"><h3>Only these sets (optional)</h3>${setPicker("phsets", PH.sets)}</div></div>`;
  const res = PH.results.map(r => `<div class="rvrow" data-go="review" data-arg="${PH.sid}"><div class="th" style="background-image:url('/api/sessions/${PH.sid}/photo/${r.n}')"></div>
      <div class="grow"><div style="font-weight:700">${esc(r.name)}</div><div class="muted small">${esc(r.setCode)} #${esc(r.number)} ${r.flagged ? `· <span class="warn">⚑ ${esc(r.flagReason || "flagged")}</span>` : "· ✓ sure"}</div></div>
      <div class="muted">${money(r.price)}</div></div>`).join("");
  return `${head}
    <label class="drop" id="phdrop"><div style="font-size:40px">🖼</div><div style="font-weight:700">Tap to pick card photos, or drop them here</div>
      <div class="muted small">One card per photo, on a plain background that contrasts with the card's border. Identified on ${esc(S?.identifier || "")}.</div>
      <input id="phfiles" type="file" accept="image/*" multiple hidden></label>
    <div class="row" style="margin:12px 0"><div class="grow muted">${PH.queue ? `Identifying ${PH.done + 1} of ${PH.done + PH.queue}…` : PH.results.length ? `${PH.results.length} identified.` : ""}</div>
      ${PH.sid && PH.results.length ? `<button class="btn primary" data-go="review" data-arg="${PH.sid}">⚑ Review cards</button><button class="btn" data-go="session" data-arg="${PH.sid}">Session ›</button>` : ""}</div>
    <div class="rvlist">${res}</div>`;
}
AFTER.photos = () => {
  const inp = $("#phfiles"), drop = $("#phdrop");
  inp.onchange = () => uploadPhotos([...inp.files]);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); uploadPhotos([...e.dataTransfer.files].filter(f => f.type.startsWith("image/"))); };
};
async function uploadPhotos(files) {
  if (!files.length) return;
  if (!PH.sid) {
    const r = await api("photos/session", { name: $("#phname")?.value || "", sets: $("#phsets")?.value || "" });
    if (!r.ok) return toast("⚠ " + (r.error || "Couldn't start a photo session"));
    PH.sid = r.session.id; viewArg = PH.sid;
  }
  PH.queue += files.length; render(true);
  for (const f of files) {
    try {
      const r = await (await fetch(`/api/sessions/${PH.sid}/photo`, { method: "POST", headers: { "Content-Type": f.type || "image/jpeg" }, body: f })).json();
      if (r.ok) PH.results.unshift(r.card); else toast("⚠ " + f.name + ": " + (r.error || "failed"));
    } catch { toast("⚠ " + f.name + ": the machine didn't answer"); }
    PH.queue--; PH.done++;
    if (view === "photos") render(true);
  }
  SD = null; SL = null;
}

// --------------------------------------------------------------------------------------------- review
// The same review as the Windows app: tabs (to check / pinned / reviewed), search, the card's photo beside its
// best matches, ✓ the right printing, ≈ right card but its printing isn't listed, ✗ wrong card, finish, condition,
// altered / misprint, a note, identify again or turned around, and a big side-by-side compare.
let RV = null;  // {sid, show, cards, i, finish, condition, altered, misprint, signed, signedBy, extra (search results), q, counts}
const TABS = [["review", "⚑ To check"], ["pinned", "📌 Pinned"], ["reviewed", "✓ Reviewed"]];
async function loadReview(show) {
  RV.show = show; RV.cards = null; RV.i = 0; clearCard();
  const [r, ss] = await Promise.all([api(`sessions/${RV.sid}/cards?show=${show}`), api(`sessions/${RV.sid}`)]);
  RV.cards = r.cards || []; RV.counts = ss.session; render(true);
}
function clearCard() { if (!RV) return; RV.extra = null; RV.finish = null; RV.condition = null; RV.altered = null; RV.misprint = null; RV.proxy = null; RV.signed = null; RV.signedBy = null; }
function shownCards() {
  const q = (RV.q || "").trim().toLowerCase();
  if (!q) return RV.cards;
  const bare = s => (s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, ""), b = bare(q);      // "gaeas" finds Gaea's, "eowyn" Éowyn
  return RV.cards.filter(c => String(c.n) === q || (b.length > 2 && bare((c.card || {}).name).includes(b)) || [(c.card || {}).name, (c.card || {}).setCode, (c.card || {}).setName]
    .some(x => (x || "").toLowerCase().includes(q)));
}
function reviewView() {
  if (!RV || RV.sid !== viewArg) {
    RV = { sid: viewArg, show: "review", cards: null, i: 0, q: "" };
    loadReview("review");
    return `<div class="panel">Loading…</div>`;
  }
  if (!RV.cards) return `<div class="panel">Loading…</div>`;
  const cnt = RV.counts || {}, num = { review: cnt.toReview, pinned: cnt.pinned, reviewed: cnt.reviewed };
  const tabs = `<div class="row" style="margin-bottom:12px;flex-wrap:wrap"><div class="tabs">${TABS.map(([k, l]) =>
      `<button class="${RV.show === k ? "on" : ""}" data-act="rv-tab" data-arg="${k}">${l}${num[k] != null ? ` (${num[k]})` : ""}</button>`).join("")}</div>
    <input id="rvq" class="input grow" style="min-width:200px" placeholder="🔍 Search this tab: card name, set, or scan number" value="${esc(RV.q)}" data-kbd>
    ${RV.show === "pinned" && RV.cards.length ? `<button class="btn" data-act="rv-allok">✓ Mark all pinned correct</button><button class="btn" data-act="rv-allok-under">✓ …only up to $…</button>` : ""}</div>`;
  const list = shownCards();
  if (RV.i >= list.length) RV.i = Math.max(0, list.length - 1);
  const c = list[RV.i];
  if (!c) {
    const done = RV.show === "review" && !RV.q;
    return tabs + `<div class="panel">${done ? `<h1>All flagged cards reviewed ✓</h1><p class="muted">Finish the session to save the CSVs.</p>
      <div class="row"><button class="btn big primary" data-act="${reviewFrom === "run" ? "finish" : "finishsess"}" data-arg="${RV.sid}">✓ Finish & save CSVs</button></div>`
      : `<p class="muted">Nothing here.</p>`}</div>`;
  }
  const cands = (RV.extra || c.candidates || []);
  const finishes = (c.finishes && c.finishes.length ? c.finishes : [{ key: "nonfoil", label: "Non-foil" }, { key: "foil", label: "Foil" }]);
  RV.finish = RV.finish || c.finish; RV.condition = RV.condition || c.condition || "Near Mint";
  if (RV.altered == null) RV.altered = !!c.altered;
  if (RV.misprint == null) RV.misprint = !!c.misprint;
  if (RV.proxy == null) RV.proxy = !!c.proxy;
  if (RV.signed == null) RV.signed = !!c.signed;
  if (RV.signedBy == null) RV.signedBy = c.signedBy || "";
  const img = x => x.id ? `/api/card-image/${encodeURIComponent(x.id)}` : "";
  const chosen = c.verdict && c.card ? c.card.id : null;
  const status = c.verdict ? `<span class="tag ok">✓ ${esc({ ok: "correct", picked: "other printing picked", notlisted: "printing not listed", wrong: "wrong card" }[c.verdict] || c.verdict)}</span>`
    : (c.flagged ? `<span class="tag warn">⚑ ${esc(c.flagReason || "flagged")}</span>` : `<span class="tag ok">📌 ${esc((c.ident || {}).pinReason || "pinned")}</span>`)
      + (c.looksSigned && !RV.signed ? `<span class="tag warn" title="The photo shows marks the clean print doesn't have. A hint: only you can say.">✍ Looks signed?</span><button class="btn small" data-act="rv-tag" data-arg="signed">Yes, signed</button>` : "");
  return tabs + `<div class="review">
    <div class="panel" style="display:flex;flex-direction:column;gap:10px">
      <div class="photo" style="background-image:url('/api/sessions/${RV.sid}/photo/${c.n}');cursor:zoom-in" data-act="rv-compare" title="Compare side by side"></div>
      <div class="row">${status}<span class="muted small">scan ${c.n} · ${RV.i + 1} of ${list.length}</span></div>
      <div class="row" style="flex-wrap:wrap"><button class="btn small" data-act="rv-prev" ${RV.i ? "" : "disabled"}>◀ Last card</button><button class="btn small" data-act="rv-skip">Skip card ⏭</button>${RV.undo ? `<button class="btn small" data-act="rv-undo">↶ Undo (${esc(RV.undo.name)})</button>` : ""}<button class="btn small" data-act="rv-help" title="Keyboard shortcuts">?</button>
        <button class="btn small" data-act="rv-reid" title="Try to name this photo again">↻ Identify again</button><button class="btn small" data-act="rv-turn">⟲ Turned around</button><button class="btn small" data-act="rv-wear" title="Looks for worn edges. A hint, not a grade">🔍 Condition hint</button></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:12px;min-height:0">
      <h1 style="margin:0">Which printing is it?</h1>
      <div class="row"><input id="rvsearch" class="input grow" placeholder="Not listed? Start typing a card name…" data-kbd value="${esc(RV.sq || "")}" autocomplete="off"><button class="btn" data-act="rv-search">Search</button>
        ${c.card ? `<button class="btn" data-act="rv-every">🔎 Every printing</button>` : ""}</div>
      <div class="cands">${cands.map((x, i) => `<button class="cand ${(chosen ? x.id === chosen : i === 0 && !RV.extra) ? "top" : ""}" data-pick="${i}">
        <div class="img" style="background-image:url('${img(x)}')"></div><div class="nm">${esc(x.name)}</div>
        <div class="st">${esc((x.setCode || "").toUpperCase())} #${esc(x.number)} · ${esc(x.setName || "")}</div></button>`).join("") || `<div class="muted">No suggestions. Search a card name above.</div>`}</div>
      <div class="row" style="flex-wrap:wrap"><h3 style="margin:0">Finish</h3><span class="seg">${finishes.map(f => `<button class="${RV.finish === f.key ? "on" : ""}" data-fin="${f.key}">${esc(f.label)}</button>`).join("")}</span>
        <h3 style="margin:0">Condition</h3><span class="seg">${["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"].map(x => `<button class="${RV.condition === x ? "on" : ""}" data-cond="${x}" title="${x}">${x.split(" ").map(w => w[0]).join("")}</button>`).join("")}</span>
        <span class="tags row"><button class="${RV.altered ? "on" : ""}" data-act="rv-tag" data-arg="altered">Altered</button><button class="${RV.misprint ? "on" : ""}" data-act="rv-tag" data-arg="misprint">Misprint</button><button class="${RV.signed ? "on" : ""}" data-act="rv-tag" data-arg="signed">✍ Signed</button><button class="${RV.proxy ? "on" : ""}" data-act="rv-tag" data-arg="proxy" title="Not the real card: it goes to My proxies instead of the collection">Proxy</button></span>
        ${RV.signed ? `<input id="rvsignedby" class="input" style="min-width:220px" placeholder="Signed by: the artist, an actor…" data-kbd value="${esc(RV.signedBy)}" autocomplete="off">` : ""}</div>
      ${(() => { const x = c.card || cands[0]; return x ? `<details class="adv" id="rvtext" data-cid="${esc(x.id)}" ${RV.showText ? "open" : ""}><summary>📖 Rules text and rulings: ${esc(x.name)}</summary><div class="rvtextbody muted">Loading…</div></details>` : ""; })()}
      <div class="row"><input id="rvnote" class="input grow" placeholder="Note: how to tell these apart (optional)" data-kbd value="${esc(c.note || "")}"></div>
      <div class="row" style="flex-wrap:wrap">${c.card ? `<button class="btn primary" data-pick="top">✓ Correct printing</button>` : ""}
        ${c.card ? `<button class="btn" data-act="rv-notlisted">≈ Right card, printing not listed</button>` : ""}
        <button class="btn danger" data-act="rv-wrong">✗ Wrong card / not a card</button></div>
    </div></div>`;
}
function rvCard() { return shownCards()[RV.i]; }
async function reviewAnswer(body) {
  const c = rvCard();
  const r = await api(`sessions/${RV.sid}/review`, Object.assign({ n: c.n, finish: RV.finish, condition: RV.condition,
    altered: RV.altered, misprint: RV.misprint, proxy: RV.proxy, signed: RV.signed, signedBy: RV.signed ? $("#rvsignedby")?.value ?? RV.signedBy : "", note: $("#rvnote")?.value || "" }, body));
  if (!r.ok) return r;
  RV.undo = { n: c.n, before: JSON.parse(JSON.stringify(c)), pos: RV.cards.indexOf(c), name: (body.card || c.card || {}).name || "card" };
  RV.counts = r.session; SD = null;
  if (RV.show === "reviewed") { RV.cards[RV.cards.indexOf(c)] = r.card; RV.i++; clearCard(); render(true); }
  else nextReview(c);
  return r;
}
async function reviewPick(i) {
  const c = rvCard();
  const list = RV.extra || c.candidates || [];
  const card = i === "top" ? (c.card || list[0]) : list[+i];
  if (!card) return;
  const top = (c.candidates || [])[0];
  return reviewAnswer({ verdict: !RV.extra && top && card.id === top.id ? "ok" : "picked", card });
}
async function reidentify(turn) {
  const c = rvCard();
  const r = await api(`sessions/${RV.sid}/reidentify`, { n: c.n, turn });
  if (!r.ok) return r;
  RV.counts = r.session; clearCard();
  if (RV.show === "review" && !r.card.flagged) { toast("Identified: " + (r.card.card?.name || "")); nextReview(c); }
  else { RV.cards[RV.cards.indexOf(c)] = r.card; render(true); }
  return r;
}
function nextReview(c) { RV.cards.splice(RV.cards.indexOf(c), 1); clearCard(); render(true); }

// a picture that flips over (3D) to its back face: front url, back url (null = no flip button), note when the back has no picture
function bigFlip(front, back, note) {
  const face = (u, cls, txt) => `<div class="face ${cls}" ${u ? `style="background-image:url('${u}')"` : ""}>${u ? "" : esc(txt || "")}</div>`;
  return `<div class="bigflip pic">${back != null ? `<button class="flipbtn" data-flip="1" title="Flip the card over">⟳</button>` : ""}
    <div class="in">${face(front, "")}${face(back || "", "b", note || "no picture of the back")}</div></div>`;
}
// big side-by-side: your photo and a candidate's picture (◀ ▶ through the candidates, bottoms only = Z)
let CMP = null;
function openCompare() {
  const c = rvCard(); if (!c) return;
  const list = RV.extra || c.candidates || [];
  CMP = CMP && CMP.n === c.n ? CMP : { n: c.n, i: 0, bottoms: false };
  const x = list[CMP.i] || {};
  let el = $("#compare");
  if (!el) { el = document.createElement("div"); el.id = "compare"; document.body.appendChild(el); }
  el.className = CMP.bottoms ? "bottoms" : "";
  const dfc = ["transform", "modal_dfc", "reversible_card", "double_faced_token"].includes(x.card?.layout || x.layout);
  const own = `/api/sessions/${RV.sid}/photo/${c.n}`;
  const cat = x.id ? `/api/card-image/${encodeURIComponent(x.id)}` : "";
  el.innerHTML = `<div class="side"><div class="cap">YOUR PHOTO · scan ${c.n}</div>${bigFlip(own, dfc ? "" : null, dfc ? "Back side not scanned" : "")}</div>
    <div class="side"><div class="cap">${esc(x.name || "")} · ${esc((x.setCode || "").toUpperCase())} #${esc(x.number || "")} (${CMP.i + 1} of ${list.length})</div>
      ${bigFlip(cat, dfc && cat ? cat + "?back=1" : null, "")}</div>
    <div class="row" style="grid-column:1/3;justify-content:center;flex-wrap:wrap">
      <button class="btn" data-c="prev">◀ Previous option</button><button class="btn" data-c="bottoms">${CMP.bottoms ? "Whole cards" : "Bottoms only"}</button>
      <button class="btn primary" data-c="pick">✓ This printing</button><button class="btn" data-c="next">Next option ▶</button><button class="btn" data-c="close">✕ Close</button></div>`;
  el.onclick = async e => {
    const fl = e.target.closest("[data-flip]"); if (fl) { const on = !fl.closest(".bigflip").classList.contains("on"); el.querySelectorAll(".bigflip").forEach(f => f.classList.toggle("on", on)); return; }
    const b = e.target.closest("[data-c]"); if (!b) return;
    const k = b.dataset.c;
    if (k === "close") { el.remove(); return; }
    if (k === "prev") CMP.i = (CMP.i - 1 + list.length) % Math.max(1, list.length);
    if (k === "next") CMP.i = (CMP.i + 1) % Math.max(1, list.length);
    if (k === "bottoms") CMP.bottoms = !CMP.bottoms;
    if (k === "pick") { el.remove(); return reviewPick(CMP.i); }
    openCompare();
  };
}
document.addEventListener("keydown", e => {
  if (view !== "review" || e.target.matches("input")) return;
  const cmp = $("#compare");
  if (cmp && e.key === "Escape") return cmp.remove();
  if (cmp && (e.key === "z" || e.key === "Z")) { CMP.bottoms = !CMP.bottoms; return openCompare(); }
  if (e.key === "Enter") { e.preventDefault(); return reviewPick("top"); }
  if (e.key === "Backspace") { e.preventDefault(); return ACT["rv-prev"](); }
  if (e.key === "s" || e.key === "S") return ACT["rv-skip"]();
  if (e.key === "u" || e.key === "U") return ACT["rv-undo"]();
  if (e.key === "?") return ACT["rv-help"]();
  if (/^[1-9]$/.test(e.key)) return reviewPick(+e.key - 1);
  if (e.key === "f" || e.key === "F") return ACT["rv-turn"]();
});
AFTER.review = () => {
  const q = $("#rvq");
  if (q) q.oninput = () => { RV.q = q.value; RV.i = 0; clearCard(); const pos = q.selectionStart; render(true); const n = $("#rvq"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
};

// --------------------------------------------------------------------------------------------- camera
let camTimer = null, camExp = "auto";
AFTER.camera = () => {
  api("lights", { on: true });
  const img = $("#camimg");
  const tick = () => {
    if (view !== "camera") { api("lights", { on: false }); return; }
    const n = new Image();
    n.onload = () => { img.src = n.src; camTimer = setTimeout(tick, 150); };
    n.onerror = () => { camTimer = setTimeout(tick, 1500); };
    n.src = "/api/preview.jpg?exp=" + camExp + "&t=" + Date.now();
  };
  clearTimeout(camTimer); tick();
};

// --------------------------------------------------------------------------------------------- actions
document.addEventListener("click", async e => {
  wake();
  const t = e.target.closest("[data-go],[data-act],[data-src],[data-mode],[data-editbin],[data-set],[data-tool],[data-pick],[data-fin],[data-cond]");
  if (!t) return;
  if (t.closest("#sheet") && !t.dataset.go) return;
  const d = t.dataset;
  if (d.go) { if (d.go === "start") ST = null; if (d.go === "sessions") SL = null; if (d.go === "review") RV = null; if (d.go === "collection") COL = null; if (d.go === "checks") CK = null; go(d.go, d.arg); return; }
  if (d.src) return pickSource(d.src);
  if (d.mode) {   // each mode keeps its own set lock (saved on the machine at Start) and bins
    ST.name = $("#sname").value; ST.sets = $("#ssets").value;
    let pm = {}; try { pm = JSON.parse(localStorage.getItem("modeSetup") || "{}"); } catch { /* no storage */ }
    pm[ST.mode] = { setup: ST.setup, src: ST.src };
    ST.locks[ST.mode] = ST.sets.split(/[ ,;/]+/).filter(Boolean);
    ST.mode = d.mode; ST.sets = lockText(ST.mode);
    if (pm[d.mode]?.setup) { ST.setup = pm[d.mode].setup; ST.src = pm[d.mode].src || "last"; await relabel(); }
    try { localStorage.setItem("modeSetup", JSON.stringify(pm)); } catch { /* no storage */ }
    return render(true);
  }
  if (d.editbin) { ST.name = $("#sname").value; ST.sets = $("#ssets").value; return editBin(+d.editbin); }
  if (d.set) { const v = isNaN(+d.val) ? d.val : +d.val; await api("settings", { [d.set]: v }); S.settings[d.set] = v; return render(true); }
  if (d.tool) {
    $("#toolout").textContent = "Working…";
    const r = await api("tools/" + d.tool, {});
    $("#toolout").textContent = r.ok ? (r.text || "Done.") : "⚠ " + r.error;
    return;
  }
  if (d.pick) return reviewPick(d.pick);
  if (d.fin) { RV.finish = d.fin; return render(true); }
  if (d.cond) { RV.condition = d.cond; return render(true); }
  const act = d.act;
  const r = await ACT[act]?.(d.arg, t);
  if (r && r.ok === false && r.error) toast("⚠ " + r.error);
});
let lightsOn = false;
const ACT = {
  go: async () => {
    readRunOptions();
    ST.name = $("#sname").value; ST.sets = $("#ssets").value;
    const r = await api("session/start", { name: ST.name, mode: ST.mode, setup: ST.setup, sets: ST.sets, guest: ST.guest?.id });
    if (r.ok) { ST.guest = null; go("run"); } return r;
  },
  keepgoing: async sid => {   // Windows: Continue session. Carries on scanning into an unfinished session.
    const r = await api("session/start", { keepGoing: sid });
    if (r.ok) go("run"); return r;
  },
  pause: () => api("session/pause", {}), resume: () => api("session/resume", {}),
  stop: async () => { if (await confirmBox("Stop the session?", "No more cards are fed. Cards already on the track still go to their bins.", "■ Stop")) return api("session/stop", {}); },
  end: async () => { if (await confirmBox("End the session here?", "Take any cards off the track first. You can still review and finish it.", "End session")) return api("session/stop", {}); },
  continue: () => api("session/continue", {}),
  reset: () => api("reset", {}),
  finish: async () => { const r = await api("session/finish", {}); if (r.ok) { toast(r.exports?.length ? "Saved: " + r.exports.join(", ") : "Session saved."); go("home"); } return r; },
  close: async () => { await api("session/close", {}); go("home"); },
  "nav-home": async () => {   // Home from anywhere; a stopped, unfinished session is left to finish later
    if (S && RUNNING.includes(S.state)) return go("run");
    if (S?.state === "stopped" && S.session) await api("session/close", {});
    go("home");
  },
  camexp: v => { camExp = v; render(true); },
  finishsess: async sid => { const r = await api(`sessions/${sid}/finish`, {}); if (r.ok) { toast("Saved."); SD = null; go("session", sid); } return r; },
  exportsess: async sid => {
    const picked = await pickFormats();
    if (!picked) return;
    const r = await api(`sessions/${sid}/export`, { formats: picked });
    if (r.ok) { SD = r.session; render(true); toast(r.files.length ? "Saved: " + r.files.map(f => f.split(" - ").pop()).join(", ") : "No cards to export yet."); }
    return r;
  },
  delsess: async sid => { if (await confirmBox("Delete this session?", "Its photos and CSVs are deleted from the machine (your PC backup stays).", "Delete")) { const r = await api(`sessions/${sid}/delete`, {}); SL = null; go("sessions"); return r; } },
  rename: async sid => { const n = await promptBox("Rename session", SD?.name || ""); if (n) { await api(`sessions/${sid}/rename`, { name: n }); SD = null; render(true); } },
  savesetup: async () => { const n = await promptBox("Save these bins as", ""); if (n) { const r = await api("setups/save", { name: n, setup: ST.setup }); ST.opts.saved = r.saved; ST.src = "saved:0"; render(true); toast("Saved."); } },
  delsetup: async () => { const i = +ST.src.slice(6); const r = await api("setups/delete", { name: ST.opts.saved[i].name }); ST.opts.saved = r.saved; ST.src = "custom"; render(true); },
  update: async () => { if (await confirmBox("Update now?", "The machine restarts its software (about 30 seconds).", "Update")) { toast("Updating… the screen comes back by itself.", 8000); return api("update/install", {}); } },
  checkupdate: async () => { await api("update/check", {}); },
  prices: async () => { toast("Downloading prices…", 6000); const r = await api("prices/refresh", {}); toast(r.ok ? `Card Kingdom ${r.cardkingdom} · Mana Pool ${r.manapool} · euro rate ${r.usdPerEur || "not available"}` : "Couldn't update prices.", 6000); return r; },
  shutdown: async () => { if (await confirmBox("Shut down the Pi?", "Wait 20 seconds after the screen goes dark before unplugging.", "Shut down")) return api("shutdown", {}); },
  lights: async () => { lightsOn = !lightsOn; await api("lights", { on: lightsOn }); $("#toolout").textContent = "Lights " + (lightsOn ? "on" : "off"); },
  "rv-undo": async () => {
    const u = RV.undo; if (!u) return;
    const b = u.before;
    const r = await api(`sessions/${RV.sid}/review`, { n: u.n, verdict: b.verdict || "", card: b.card, finish: b.finish, note: b.note || "", condition: b.condition,
      altered: !!b.altered, misprint: !!b.misprint, proxy: !!b.proxy, signed: !!b.signed, signedBy: b.signedBy || "" });
    if (!r.ok) return r;
    RV.undo = null; RV.counts = r.session;
    const at = RV.cards.findIndex(x => x.n === u.n);
    if (at >= 0) RV.cards[at] = r.card; else RV.cards.splice(Math.max(0, u.pos), 0, r.card);
    RV.i = Math.max(0, at >= 0 ? at : u.pos); clearCard(); render(true); toast("Undone: back to scan " + u.n);
  },
  "rv-help": () => {
    openModal();
    $("#sheet").innerHTML = `<div class="shead"><h1>Review shortcuts</h1><button class="btn" data-b="x" onclick="closeModal()">✕ Close</button></div>
      <table style="width:100%;font-size:18px;line-height:2">${[["Enter", "✓ Correct printing (the top match)"], ["1 – 9", "Pick that suggestion"], ["Backspace", "◀ Last card"], ["S", "Skip card"], ["F", "Card was upside down: identify again turned"], ["U", "Undo the last answer"], ["Z", "In the big compare view: bottoms only"], ["Esc", "Close the compare view"], ["?", "This list"]].map(([k, t]) => `<tr><td><kbd style="padding:2px 10px;border:1px solid #555;border-radius:6px">${k}</kbd></td><td>${t}</td></tr>`).join("")}</table>`;
  },
  "rv-wear": async () => {
    const c = rvCard(); const r = await api(`sessions/${RV.sid}/condition/${c.n}`);
    if (!r.ok) return r;
    toast((r.judged ? `Edge-wear hint: ${r.text}` : r.text) + (r.suggest && r.suggest !== RV.condition ? ` (suggests ${r.suggest}: tap the condition to use it)` : ""), 7000);
  },
  "rv-prev": () => { RV.i = Math.max(0, RV.i - 1); clearCard(); render(true); },
  "rv-skip": () => { RV.i = Math.min(shownCards().length - 1, RV.i + 1); clearCard(); render(true); },
  "rv-tab": k => loadReview(k),
  "rv-tag": k => { RV.signedBy = $("#rvsignedby")?.value ?? RV.signedBy; RV[k] = !RV[k]; render(true); },
  "rv-compare": () => openCompare(),
  "rv-wrong": () => reviewAnswer({ verdict: "wrong" }),
  "rv-notlisted": () => reviewAnswer({ verdict: "notlisted" }),
  "rv-allok": async () => {
    if (!await confirmBox("Mark all pinned correct?", "Every card in the Pinned tab is logged as the right printing.", "✓ Mark all")) return;
    const r = await api(`sessions/${RV.sid}/confirm-pinned`, {});
    if (r.ok) { toast(`${r.marked} marked correct.`); loadReview("pinned"); SD = null; }
    return r;
  },
  "rv-search": async () => { const t = $("#rvsearch").value.trim(); RV.sq = $("#rvsearch").value; if (!t) return; const r = await api("search", { text: t }); let list = r.cards || []; if (list.length === 1 || (list[0] && list[0].name.toLowerCase() === t.toLowerCase())) list = (await api("printings", { name: list[0].name })).printings; RV.extra = list; render(true); if (!list.length) toast("Nothing found (is the PC on?)"); },
  "rv-every": async () => { const c = rvCard(); const r = await api("printings", { name: c.card.name }); RV.extra = r.printings || []; render(true); if (!RV.extra.length) toast("Nothing found (is the PC on?)"); },
  "rv-reid": () => reidentify(false),
  "rv-turn": () => reidentify(true),
};

// settings check boxes
document.addEventListener("change", async e => {
  const t = e.target;
  if (t.dataset.check) { const v = t.checked; await api("settings", { [t.dataset.check]: v }); S.settings[t.dataset.check] = v; }
  if (t.dataset.avg) {
    const v = [...document.querySelectorAll("[data-avg]")].filter(x => x.checked).map(x => x.dataset.avg);
    const r = await api("settings", { priceAverage: v }); if (r.ok) S.settings.priceAverage = r.settings.priceAverage;
    render(true);
  }
  if (t.dataset.fmt) {
    const fm = [...document.querySelectorAll("[data-fmt]")].filter(x => x.checked).map(x => x.dataset.fmt);
    const r = await api("settings", { exportFormats: fm }); if (r.ok) S.settings.exportFormats = r.settings.exportFormats;
    render(true);
  }
});

// estop
$("#estop").addEventListener("click", e => { e.stopPropagation(); api("estop", {}); toast("EMERGENCY STOP", 4000); });

// --------------------------------------------------------------------------------------------- modal, confirm, prompt
function openModal() { $("#modal").hidden = false; }
function closeModal() { $("#modal").hidden = true; $("#sheet").onclick = null; hideKbd(); }
function confirmBox(title, text, ok) {
  return new Promise(res => {
    openModal();
    $("#sheet").innerHTML = `<div class="shead"><h1>${esc(title)}</h1><button class="btn" data-b="0">✕ Cancel</button></div><p class="muted">${esc(text)}</p><div class="row"><button class="btn big danger grow" data-b="1">${esc(ok)}</button></div>`;
    $("#sheet").onclick = e => { const b = e.target.closest("[data-b]"); if (b) { closeModal(); res(b.dataset.b === "1"); } };
  });
}
function pickFormats() {
  return new Promise(res => {
    openModal();
    const on = S?.settings.exportFormats || ["ManaBox", "Moxfield"];
    $("#sheet").innerHTML = `<div class="shead"><h1>Export</h1><button class="btn" data-b="0">✕ Cancel</button></div>
      <div class="checks">${FORMATS.map(f => `<label><input type="checkbox" value="${f.key}" ${on.includes(f.key) ? "checked" : ""}><span>${esc(f.title)}<div class="muted small">${esc(f.about)}</div></span></label>`).join("")}</div>
      <div class="row" style="margin-top:14px"><button class="btn big primary grow" data-b="1">⇩ Export</button></div>`;
    $("#sheet").onclick = e => {
      const b = e.target.closest("[data-b]"); if (!b) return;
      const picked = [...$("#sheet").querySelectorAll("input:checked")].map(x => x.value);
      closeModal(); res(b.dataset.b === "1" && picked.length ? picked : null);
    };
  });
}
function promptBox(title, value) {
  return new Promise(res => {
    openModal();
    $("#sheet").innerHTML = `<div class="shead"><h1>${esc(title)}</h1><button class="btn" data-b="0">✕ Cancel</button></div><input id="pbox" class="input" value="${esc(value)}" data-kbd><div class="row" style="margin-top:14px"><button class="btn big primary grow" data-b="1">OK</button></div>`;
    $("#sheet").onclick = e => { const b = e.target.closest("[data-b]"); if (b) { const v = $("#pbox").value.trim(); closeModal(); res(b.dataset.b === "1" ? v : null); } };
    if (KIOSK) showKbd($("#pbox"));
  });
}

// --------------------------------------------------------------------------------------------- on-screen keyboard (kiosk)
let kbdTarget = null, kbdShift = false, kbdNum = false;
document.addEventListener("focusin", e => { if (KIOSK && e.target.matches("[data-kbd]")) showKbd(e.target); });
function showKbd(el) {
  kbdTarget = el; kbdNum = el.dataset.kbd === "num";
  drawKbd(); $("#kbd").hidden = false;
  requestAnimationFrame(() => liftFor(el));
}
function hideKbd() { $("#kbd").hidden = true; kbdTarget = null; unlift(); }
// If the box being typed in is hidden behind the keyboard, slide things up just enough to show it: a dialog moves up
// (but never past the top of the screen, then scrolls inside); a page scrolls. Otherwise nothing moves.
function unlift() { $("#sheet").style.transform = ""; $("#view").style.paddingBottom = ""; }
function liftFor(el) {
  const kbdTop = innerHeight - $("#kbd").offsetHeight, margin = 12;
  const sheet = el.closest("#sheet");
  if (sheet) {
    sheet.style.transform = "";
    const r = el.getBoundingClientRect(), need = r.bottom + margin - kbdTop;
    if (need <= 0) return;
    const room = Math.max(0, sheet.getBoundingClientRect().top - 8);
    const shift = Math.min(need, room);
    sheet.style.transform = `translateY(${-shift}px)`;
    if (need > shift) sheet.scrollTop += need - shift;
    return;
  }
  const v = $("#view");
  v.style.paddingBottom = $("#kbd").offsetHeight + 16 + "px";
  const r = el.getBoundingClientRect(), need = r.bottom + margin - kbdTop;
  if (need > 0) v.scrollTop += need;
}
// the keyboard shows the field's name and what's being typed in a bar on top, so nothing has to move out of the way
function kbdLabel(el) {
  const h = el.closest(".field")?.querySelector("h3")?.textContent || el.closest(".sheet")?.querySelector("h1")?.textContent;
  return h || el.placeholder || "Typing";
}
function drawPreview() {
  const el = kbdTarget; if (!el || !$("#kprev")) return;
  $("#kprev").innerHTML = `<span class="lab">${esc(kbdLabel(el))}</span><span class="val">${el.value ? esc(el.value) : `<span class="ph">${esc(el.placeholder || "")}</span>`}<i class="caret"></i></span>`;
}
function drawKbd() {
  const rows = kbdNum ? [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], [".", "0", "⌫"]]
    : [["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-"], ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p", "⌫"],
       ["a", "s", "d", "f", "g", "h", "j", "k", "l", "'", ","], ["⇧", "z", "x", "c", "v", "b", "n", "m", ".", "#", "&"]];
  const k = x => kbdShift && x.length === 1 ? x.toUpperCase() : x;
  $("#kbd").innerHTML = `<div id="kprev"></div>` + rows.map(r => `<div class="r">${r.map(x => `<button class="${x === "⇧" || x === "⌫" ? "w" : ""}" data-key="${esc(x)}">${esc(k(x))}</button>`).join("")}</div>`).join("")
    + `<div class="r">${kbdNum ? "" : `<button class="sp" data-key=" ">space</button>`}<button class="w" data-key="clear">Clear</button><button class="w ok" data-key="done">Done</button></div>`;
  drawPreview();
}
const keyUp = b => setTimeout(() => b.classList.remove("down"), 120);
["pointerup", "pointercancel", "pointerleave"].forEach(ev => $("#kbd").addEventListener(ev, e => { const b = e.target.closest?.("[data-key]"); if (b) keyUp(b); }));
$("#kbd").addEventListener("pointerdown", e => {
  const b = e.target.closest("[data-key]"); if (!b || !kbdTarget) return;
  e.preventDefault();
  b.classList.add("down"); keyUp(b);
  const key = b.dataset.key, el = kbdTarget;
  if (key === "done") return hideKbd();
  if (key === "⇧") { kbdShift = !kbdShift; return drawKbd(); }
  if (key === "clear") el.value = "";
  else if (key === "⌫") el.value = el.value.slice(0, -1);
  else { el.value += kbdShift ? key.toUpperCase() : key; if (kbdShift) { kbdShift = false; drawKbd(); } }
  el.dispatchEvent(new Event("input"));
  drawPreview();
});

// --------------------------------------------------------------------------------------------- screen sleep (kiosk)
let lastTouch = Date.now(), asleep = false;
function wake() { lastTouch = Date.now(); if (asleep) { asleep = false; $("#sleep").hidden = true; api("screen", { on: true }); } }
["pointerdown", "keydown"].forEach(ev => document.addEventListener(ev, () => wake(), true));
$("#sleep").addEventListener("pointerdown", e => { e.stopPropagation(); e.preventDefault(); wake(); });
setInterval(() => {
  if (!KIOSK || !S) return;
  const mins = +S.settings.sleepMinutes;
  if (!mins || RUNNING.includes(S.state) || S.alert) return;
  if (!asleep && Date.now() - lastTouch > mins * 60000) { asleep = true; $("#sleep").hidden = false; api("screen", { on: false }); }
}, 5000);

// a link straight to a page: #review/<session>, #tokens/<session>, #session/<session>, #start
addEventListener("DOMContentLoaded", () => {
  const [v, arg] = location.hash.slice(1).split("/");
  if (["review", "tokens", "session", "start", "sessions", "photos"].includes(v)) go(v, arg ? decodeURIComponent(arg) : null);
});
poll();
render(true);

// --------------------------------------------------------------------------------------------- hide the pointer (kiosk)
// Touch only: no arrow on screen. A plugged-in mouse shows it until 5 s without moving.
if (KIOSK) {
  document.documentElement.classList.add("nocursor");
  let hideTimer = 0;
  addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse") return;
    document.documentElement.classList.remove("nocursor");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => document.documentElement.classList.add("nocursor"), 5000);
  }, { passive: true });
}

// A2: results while typing in the review search (after a short pause, 3+ letters)
let rvTimer = null;
document.addEventListener("input", e => {
  if (e.target.id !== "rvsearch") return;
  RV.sq = e.target.value;
  clearTimeout(rvTimer);
  if (e.target.value.trim().length >= 3) rvTimer = setTimeout(() => ACT["rv-search"](), 450);
});


// --------------------------------------------------------------------------------------------- where each bin's cards go
// Each bin can be tagged with a binder / box / location from the collection (the phone app's binders sync here):
// its cards are added there, and the CSVs' Binder Name / Binder Type columns carry it into the app or ManaBox.
const BIN_KIND = { binder: "binder", box: "box", trade: "trade binder", list: "list", deckbox: "deck box" };
function binTargetsHtml() {
  const fx = ST.guest ? { binders: ST.guest.folders, locations: [] } : ST.fx || { binders: [], locations: [] }, tg = ST.setup.binTargets || {};
  const opts = [...(fx.binders || []).map(b => [b.name, b.kind]), ...(fx.locations || []).filter(l => !(fx.binders || []).some(b => b.name === l)).map(l => [l, "box"])];
  const rows = ST.labels.map((l, i) => { const b = i + 1, cur = tg[b]?.name || "";
    return `<div class="row" style="align-items:center;gap:10px;margin:6px 0"><div style="min-width:150px"><b>Bin ${b}</b> <span class="muted small">${esc(l)}</span></div>
      <select class="input grow" data-bintarget="${b}"><option value="">${ST.guest ? "No binder (just his collection)" : "Same as the session (pick when adding)"}</option>${opts.map(([n, k]) => `<option value="${esc(n)}" data-kind="${esc(k)}" ${n === cur ? "selected" : ""}>${esc(n)} · ${esc(BIN_KIND[k] || k)}</option>`).join("")}</select></div>`; }).join("");
  return `<h3 style="margin-top:18px">Where each bin's cards go${ST.guest ? ` (${esc(ST.guest.email)}'s binders)` : ""}</h3>
    <div class="muted small">Tag a bin with one of your binders or boxes: its cards are added there in the collection (and the app after sync), and the CSV's Binder column says so. ${opts.length ? "" : "No binders yet: make them in the phone app (they sync here) or add a location on the Collection page."}</div>${rows}`;
}
document.addEventListener("change", e => {
  const el = e.target.closest("[data-bintarget]"); if (!el || !ST) return;
  const b = el.dataset.bintarget, opt = el.selectedOptions[0];
  ST.setup.binTargets = { ...(ST.setup.binTargets || {}) };
  if (el.value) ST.setup.binTargets[b] = { name: el.value, kind: opt?.dataset.kind || "box" }; else delete ST.setup.binTargets[b];
  ST.name = $("#sname")?.value ?? ST.name; ST.sets = $("#ssets")?.value ?? ST.sets; if (typeof readRunOptions === "function") readRunOptions();
  render(true);
});


// --------------------------------------------------------------------------------------------- scanning for a friend
// He signs in here just for this session (the password goes to the account server and isn't kept). At the end,
// "Send to his account" uploads only this session's cards to his library and signs him out of the machine.
function friendHtml() {
  if (ST.guest) return `<div class="field"><h3>Scanning for a friend</h3><div class="row" style="align-items:center;gap:10px"><div class="grow">👤 <b>${esc(ST.guest.email)}</b>
      <div class="muted small">His cards go to his account when you send them at the end, not into this machine's collection. The bins can go to his binders (below).</div></div>
      <button class="btn small" data-act="friendcancel">✕ Not for him</button></div></div>`;
  if (!ST.gform) return `<div class="field"><button class="btn" data-act="friendform">👤 Scanning for a friend?</button></div>`;
  return `<div class="field"><h3>His Schmidt TCG account</h3>
    <input id="g_email" class="input" placeholder="his email" autocomplete="off" data-kbd style="margin-bottom:8px">
    <input id="g_pass" class="input" type="password" placeholder="his password" autocomplete="off" data-kbd>
    <div class="row" style="margin-top:8px"><button class="btn primary" data-act="friendsignin">Sign him in</button><button class="btn" data-act="friendform">Cancel</button></div>
    <div class="muted small">Only for this session: the password isn't saved, and he's signed out again after his cards are sent. No account? He makes one in the app (Sign in → Create account).</div></div>`;
}
function friendSendBtn(s) {
  const g = s.guest;
  if (g.sentAt) return `<span class="binbadge">✓ Sent ${g.sent} cards to ${esc(g.email)}</span>`;
  if (g.forgotten) return `<span class="binbadge">${esc(g.email)} signed out: not sent (the CSVs still have his cards)</span>`;
  return `<button class="btn big primary" data-act="sendfriend" data-arg="${s.id}">📤 Send to ${esc(g.email)}</button><button class="btn" data-act="forgetfriend" data-arg="${s.id}">Sign him out without sending</button>`;
}
Object.assign(ACT, {
  friendform: () => { readRunOptions(); ST.name = $("#sname")?.value ?? ST.name; ST.sets = $("#ssets")?.value ?? ST.sets; ST.gform = !ST.gform; render(true); },
  friendsignin: async () => {
    readRunOptions(); ST.name = $("#sname")?.value ?? ST.name; ST.sets = $("#ssets")?.value ?? ST.sets;
    const r = await api("guest/signin", { email: $("#g_email").value, password: $("#g_pass").value });
    if (!r.ok) return toast("⚠ " + r.error);
    ST.guest = r; ST.gform = false; ST.setup.binTargets = {};            // his binders, not yours
    toast(`Signed in as ${r.email} for this session`); render(true);
  },
  friendcancel: async () => { if (ST.guest) await api("guest/cancel", { id: ST.guest.id }); ST.guest = null; ST.setup.binTargets = {}; render(true); },
  sendfriend: async sid => {
    if (!await confirmBox("Send these cards to his account?", "Only this session's cards are added to his collection (flagged cards nobody checked are left out). He's then signed out of this machine.", "📤 Send")) return;
    const r = await api(`sessions/${sid}/send-friend`, {});
    if (!r.ok) return toast("⚠ " + r.error);
    toast(`Sent ${r.sent} cards to ${r.email}${r.skipped ? ` · ${r.skipped} unchecked flagged cards left out` : ""}${r.newBoxes?.length ? ` · made ${r.newBoxes.join(", ")} for him` : ""}`);
    render(true); return r;
  },
  forgetfriend: async sid => { if (!await confirmBox("Sign him out without sending?", "His cards won't be added anywhere. The session and its CSVs stay, so he can import the ManaBox CSV in his app.", "Sign out")) return; await api(`sessions/${sid}/forget-friend`, {}); render(true); },
});

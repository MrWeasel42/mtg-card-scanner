/* Card Sorter: the bin-rule editor (AND / OR / NOT, priority, lot size, new rule kinds), the run options on the start
   screen, the Collection page, the Systems check page, alerts (beeps), and the notification settings.
   Loaded after app.js and shares its globals ($, esc, api, S, ST, ACT, VIEWS, AFTER, go, render, toast ...). */
"use strict";

// --------------------------------------------------------------------------------------------- small helpers
const KIND_LABEL = { Anything: "Everything", Letters: "Alphabetical", Deck: "Deck list", ManaValue: "Mana value", Foil: "Finish",
  Released: "Release year", SetType: "Set type", Legal: "Format", Reserved: "Reserved List", Language: "Language", GameChanger: "Game Changers", Banned: "Banned", Treatment: "Treatment / frame", Rotation: "Rotating soon", Copies: "Duplicates", List: "Card list",
  Overflow: "Overflow" };
const kindLabel = k => KIND_LABEL[k] || k;
const FINISH_LABEL = { nonfoil: "Non-foil", foil: "Foil", etched: "Etched foil" };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const num = v => { const n = parseFloat(v); return isNaN(n) ? null : n; };
const blankRule = (kind = "Price") => ({ kind, name: "", min: null, max: null, colors: [], letters: "", rarities: [], sets: [], types: [],
  finishes: [], languages: [], treatments: [], setTypes: [], formats: [], dupeBy: "exact", deckList: "", exactPrinting: false, not: false, trump: false, limit: null, also: [], orGroups: [] });
const blankCond = (kind = "Rarity") => { const c = blankRule(kind); delete c.name; delete c.exactPrinting; delete c.trump; delete c.limit; delete c.also; delete c.orGroups; return c; };

// --------------------------------------------------------------------------------------------- beeps and notices
let audioCtx = null, lastNotice = null;
function beep(kind) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const tones = { stop: [[880, .18], [660, .18], [880, .18], [660, .18]], valuable: [[660, .12], [880, .12], [1320, .25]],
      watch: [[990, .15], [990, .15], [1320, .3]], lot: [[523, .15], [659, .15], [784, .3]], done: [[784, .15], [988, .3]] }[kind] || [[700, .2]];
    let t = audioCtx.currentTime;
    for (const [f, d] of tones) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "sine"; o.frequency.value = f; g.gain.value = .25; o.connect(g); g.connect(audioCtx.destination);
      o.start(t); o.stop(t + d); t += d + .04;
    }
  } catch { /* no sound on this device */ }
}
function handleNotices(s) {
  const list = s.notices || [];
  const top = list.length ? list[list.length - 1].id : 0;
  if (lastNotice === null) { lastNotice = top; return; }          // what happened before this page opened stays quiet
  for (const n of list.filter(n => n.id > lastNotice)) {
    toast((n.kind === "stop" ? "⛔ " : n.kind === "valuable" ? "💎 " : n.kind === "watch" ? "🔎 " : n.kind === "lot" ? "📦 " : "✓ ") + n.text, 6000);
    if (s.settings.alertSound !== false) beep(n.kind);
  }
  lastNotice = top;
}

// "A-C, Q, #" <-> ["A","B","C","Q","#"]; the text keeps ranges short ("A-F" not "A, B, C, D, E, F")
function letterSet(txt) {
  const out = [];
  for (const part of (txt || "").toUpperCase().split(/[ ,;]+/).filter(Boolean)) {
    const m = part.match(/^([A-Z])-([A-Z])$/);
    if (m) for (let c = m[1].charCodeAt(0); c <= m[2].charCodeAt(0); c++) out.push(String.fromCharCode(c));
    else if (/^[A-Z#]$/.test(part)) out.push(part);
  }
  return out;
}
function lettersText(list) {
  const al = "ABCDEFGHIJKLMNOPQRSTUVWXYZ", s = new Set(list), runs = [];
  for (let i = 0; i < 26; i++) {
    if (!s.has(al[i])) continue;
    let j = i; while (j + 1 < 26 && s.has(al[j + 1])) j++;
    runs.push(i === j ? al[i] : j === i + 1 ? al[i] + ", " + al[j] : al[i] + "-" + al[j]); i = j;
  }
  if (s.has("#")) runs.push("#");
  return runs.join(", ");
}

// --------------------------------------------------------------------------------------------- the bin rule editor
// One rule = its own condition + any number of "and also" conditions + any number of "or" groups of conditions.
// Paths: "m" = the rule itself, "a:2" = third AND condition, "o:1:0" = first condition of the second OR group.
function editBin(b) {
  const o = ST.opts;
  const r = Object.assign(blankRule(), JSON.parse(JSON.stringify(ST.setup.rules[b - 1] || {})));
  r.also = r.also || []; r.orGroups = r.orGroups || [];
  const last = ST.setup.binsInUse - 1;   // the END bin's rule is fixed: Flagged (+ anything no bin takes)
  let thru = b;                          // "use this rule in bins b to thru"
  const get = p => { const x = p.split(":"); return x[0] === "m" ? r : x[0] === "a" ? r.also[+x[1]] : r.orGroups[+x[1]][+x[2]]; };
  const allPaths = () => ["m", ...r.also.map((_, i) => "a:" + i), ...r.orGroups.flatMap((g, gi) => g.map((_, ci) => `o:${gi}:${ci}`))];
  const id = (p, f) => `c_${p.replace(/:/g, "_")}_${f}`;
  const tog = (p, field, list, label) => `<div class="toggles">${list.map(([v, n]) => `<button class="${(get(p)[field] || []).includes(v) ? "on" : ""}" data-t="${field}" data-v="${esc(v)}" data-path="${p}">${esc(n ?? label?.(v) ?? v)}</button>`).join("")}</div>`;
  const range = (p, lo, hi, unit, step = "") => `<div class="row"><div class="field grow"><h3>${lo}</h3><input id="${id(p, "min")}" class="input" inputmode="decimal" value="${get(p).min ?? ""}" data-kbd="num" placeholder="no minimum"></div>
      <div class="field grow"><h3>${hi}</h3><input id="${id(p, "max")}" class="input" inputmode="decimal" value="${get(p).max ?? ""}" data-kbd="num" placeholder="no maximum"></div></div>`;
  const pre = (p, list) => `<div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">${list.map(([l, v]) => `<button class="btn small" data-pre='${esc(JSON.stringify(v))}' data-path="${p}">${esc(l)}</button>`).join("")}</div>`;
  const yr = new Date().getFullYear();
  const listPick = p => Object.keys(o.lists || {}).length ? `<div class="row" style="margin-bottom:8px"><span class="muted small">Fill from a saved list:</span>${Object.keys(o.lists).map(n => `<button class="btn small" data-fill="${esc(n)}" data-path="${p}">${esc(n)}</button>`).join("")}</div>` : "";

  const body = p => {
    const c = get(p), k = c.kind;
    if (k === "Price") return pre(p, [["Bulk: under $0.25", { min: null, max: 0.25 }], ["$0.25 – $1", { min: 0.25, max: 1 }], ["$1 – $5", { min: 1, max: 5 }], ["$5 – $20", { min: 5, max: 20 }], ["$5 and up", { min: 5, max: null }], ["$20 and up", { min: 20, max: null }]]) + range(p, "From $", "To $");
    if (k === "ManaValue") return range(p, "Mana value from", "Mana value to");
    if (k === "Released") return pre(p, [["Before 2003 (old frame)", { min: null, max: 2002 }], ["2003 – 2014", { min: 2003, max: 2014 }], ["2015 – " + (yr - 3), { min: 2015, max: yr - 3 }], ["Last 3 years", { min: yr - 2, max: null }], ["This year", { min: yr, max: null }]]) + range(p, "Released from (year)", "Released to (year)");
    if (k === "Copies") return `<div class="toggles" style="margin-bottom:10px"><button class="${c.dupeBy !== "name" ? "on" : ""}" data-dupe="exact" data-path="${p}">Same printing</button><button class="${c.dupeBy === "name" ? "on" : ""}" data-dupe="name" data-path="${p}">Same card name (any printing)</button></div>
      ${pre(p, [["First copy only", { min: null, max: 0 }], ["2nd copy and later", { min: 1, max: null }], ["5th copy and later (keep playsets)", { min: 4, max: null }], ["Only the 2nd–4th copies", { min: 1, max: 3 }]])}
      <div class="row"><div class="field grow"><h3>This is copy number, from</h3><input id="${id(p, "min")}" class="input" inputmode="numeric" value="${c.min == null ? "" : c.min + 1}" data-kbd="num" placeholder="1"></div>
      <div class="field grow"><h3>to</h3><input id="${id(p, "max")}" class="input" inputmode="numeric" value="${c.max == null ? "" : c.max + 1}" data-kbd="num" placeholder="no limit"></div></div>
      <p class="muted small">Copy 1 is the first one this session sorts. "From 2" catches the second copy onward (a Duplicates bin); "to 1" is only first copies.</p>`;
    if (k === "Color") return tog(p, "colors", o.colors.map(([v, n]) => [v, n]));
    if (k === "Rarity") return tog(p, "rarities", o.rarities.map(v => [v, v === "special" ? "Special / bonus" : cap(v)]));
    if (k === "Type") {
      const extra = (c.types || []).filter(t => !o.types.includes(t));
      return tog(p, "types", o.types.map(v => [v, v])) + `<div class="field" style="margin-top:8px"><h3>Or a subtype / supertype (Dwarf, Equipment, Legendary, Treasure…)</h3>${suggest(id(p, "subtypes"), extra.join(", "), "types", "chips", "type to pick…")}</div>`;
    }
    if (k === "Foil") return tog(p, "finishes", (o.finishes || []).map(v => [v, FINISH_LABEL[v] || v]));
    if (k === "SetType") return tog(p, "setTypes", (o.setTypes || []).map(v => [v, cap(v.replace(/_/g, " "))])) + `<p class="muted small">Needs the newer card catalog (Settings → software update).</p>`;
    if (k === "Legal") return tog(p, "formats", (o.formats || []).map(v => [v, cap(v)])) + `<p class="muted small">Legal in any of the formats picked. Needs the newer card catalog.</p>`;
    if (k === "Language") return `<div class="row" style="margin-bottom:8px"><button class="btn small" data-langs="nonen" data-path="${p}">All non-English</button><button class="btn small" data-langs="en" data-path="${p}">English only</button></div>`
      + tog(p, "languages", (o.languages || []).map(([v, n]) => [v, n])) + `<p class="muted small">The language of the printing the machine identified (it reads the language marker on the collector line). A Japanese showcase card printed in English packs is an English printing, so it counts as English.</p>`;
    if (k === "GameChanger") return `<p class="muted">Cards on the Commander Game Changers list (the bracket 3 limit). The list comes with the card catalog, so it stays current when the catalog updates.</p>`;
    if (k === "Banned") return tog(p, "formats", (o.formats || []).map(v => [v, cap(v)])) + `<p class="muted small">Banned in any of the formats picked (from the card catalog, updated with each ban announcement).</p>`;
    if (k === "Treatment") return tog(p, "treatments", (o.treatments || []).map(([v, n]) => [v, n])) + `<p class="muted small">Any of the treatments picked. Great for pulling collector-booster cards out of a box.</p>`;
    if (k === "Rotation") return `<p class="muted">Standard-legal cards from the oldest Standard sets: the ones that rotate out next. A best guess from the catalog; Wizards announces the actual date.</p>`;
    if (k === "Reserved") return `<p class="muted">Cards on the Reserved List. Needs the newer card catalog.</p>`;
    if (k === "Letters") {
      const on = new Set(letterSet(c.letters));
      const grid = "ABCDEFGHIJKLMNOPQRSTUVWXYZ#".split("").map(L => `<button class="${on.has(L) ? "on" : ""}" data-letter="${L}" data-path="${p}" style="min-width:44px">${L}</button>`).join("");
      return pre(p, [["A – F", { letters: "A-F" }], ["G – M", { letters: "G-M" }], ["N – S", { letters: "N-S" }], ["T – Z", { letters: "T-Z" }], ["A – M", { letters: "A-M" }], ["N – Z", { letters: "N-Z" }], ["Numbers #", { letters: "#" }]])
        + `<div class="toggles" style="margin-bottom:10px">${grid}</div><div class="field"><h3>First letters</h3><input id="${id(p, "letters")}" class="input" value="${esc(c.letters)}" data-kbd placeholder="tap letters above, or type e.g. A-F, Q   (# = numbers)"></div>`;
    }
    if (k === "Set") return `<div class="field"><h3>Sets</h3>${setPicker(id(p, "sets"), (c.sets || []).join(", "))}</div>`;
    if (k === "List") return `${listPick(p)}<div class="field"><h3>Card list (one name per line; quantities are ignored)</h3>${addCardLine(id(p, "deck"))}<textarea id="${id(p, "deck")}" class="input" rows="6" data-kbd placeholder="Lightning Bolt&#10;Sol Ring">${esc(c.deckList || "")}</textarea></div>
      <div class="row"><button class="btn small" data-savelist="${p}">★ Save this list…</button></div><p class="muted small">Takes any card whose name is on the list, as many copies as come.</p>`;
    if (k === "Deck") return `${listPick(p)}<div class="field"><h3>Deck list (paste from Moxfield, Arena, ManaBox…)</h3>${addCardLine(id(p, "deck"), "1")}<textarea id="${id(p, "deck")}" class="input" rows="8" data-kbd placeholder="4 Lightning Bolt&#10;1 Sol Ring (CMM) 400">${esc(c.deckList || "")}</textarea></div>
      <div class="toggles" style="margin-bottom:14px"><button class="${!r.exactPrinting ? "on" : ""}" data-p="any">Any printing</button><button class="${r.exactPrinting ? "on" : ""}" data-p="exact">Only the printing in the list</button></div>
      <p class="muted">Takes the cards the deck still needs, ahead of every other bin, until it has the copies the list asks for.</p>`;
    if (k === "Overflow") return `<p class="muted">Takes cards whose own bin is full (see "Lot size" below). It never takes cards any other way.</p>`;
    return `<p class="muted">Takes every card that reaches it.</p>`;
  };
  const subKinds = o.kinds.filter(k => k !== "Deck" && k !== "Overflow");
  const subCard = (p, label) => {
    const c = get(p);
    return `<div class="cond"><div class="row"><span class="muted small">${label}</span>
      <select class="input" style="width:auto;min-height:48px" data-ksel="${p}">${subKinds.map(k => `<option value="${k}" ${c.kind === k ? "selected" : ""}>${esc(kindLabel(k))}</option>`).join("")}</select>
      <span class="toggles"><button class="${c.not ? "on" : ""}" data-flag="not" data-path="${p}" style="min-height:44px">NOT</button></span>
      <span class="grow"></span><button class="btn small danger" data-rm="${p}">Remove</button></div>${body(p)}</div>`;
  };
  const draw = () => {
    const kinds = o.kinds.map(k => `<button class="${r.kind === k ? "on" : ""}" data-k="${k}">${esc(kindLabel(k))}</button>`).join("");
    const adv = `<details class="adv" ${(r.not || r.trump || r.limit || r.also.length || r.orGroups.length) ? "open" : ""}><summary>More: AND / OR, NOT, priority, lot size</summary>
      <div class="toggles" style="margin:10px 0"><button class="${r.not ? "on" : ""}" data-flag="not" data-path="m">NOT: take cards that do NOT match the above</button>
        <button class="${r.trump ? "on" : ""}" data-flag="trump" data-path="m">★ Priority: try this bin first</button></div>
      ${r.also.map((_, i) => subCard("a:" + i, "AND also")).join("")}
      <div class="row" style="margin-bottom:10px"><button class="btn small" data-add="and">＋ AND another condition</button></div>
      ${r.orGroups.map((g, gi) => `<div class="orgroup"><div class="row"><b>OR this group (all of these):</b><span class="grow"></span><button class="btn small danger" data-rmgroup="${gi}">Remove group</button></div>
        ${g.map((_, ci) => subCard(`o:${gi}:${ci}`, "AND")).join("")}<button class="btn small" data-add="or" data-g="${gi}">＋ condition in this group</button></div>`).join("")}
      <div class="row" style="margin:10px 0"><button class="btn small" data-add="orgroup">＋ OR a whole other group</button></div>
      <div class="field"><h3>Lot size (optional): the bin takes this many cards, then it is full</h3><input id="r_limit" class="input" inputmode="numeric" value="${r.limit ?? ""}" data-kbd="num" placeholder="no limit">
        <div class="muted small">A full bin passes the card to the next bin that fits, then to an "Overflow" bin, then to the end bin. Use "Empty bin" on the sorting screen when you take the cards out.</div></div></details>`;
    $("#sheet").innerHTML = `<div class="shead"><h1>Bin ${b}</h1><button class="btn" data-b="cancel">✕ Cancel</button></div>
      <div class="field"><h3>Bin name (shown on the sorting screen and in the CSVs)</h3><input id="rname" class="input" value="${esc(r.name)}" data-kbd placeholder="e.g. Trade binder, Bulk, Eluge deck (blank = described from the rule)"></div>
      <div class="toggles" style="margin-bottom:14px">${kinds}</div>${body("m")}${adv}
      ${last > b ? `<div class="field"><h3>Use this rule in more bins (they fill in order: the first until its sensor says full, then the next)</h3>
        <select id="r_thru" class="input" style="width:auto;min-height:48px">${Array.from({ length: last - b + 1 }, (_, i) => b + i).map(t => `<option value="${t}" ${t === thru ? "selected" : ""}>${t === b ? `Just bin ${b}` : `Bins ${b} to ${t}`}</option>`).join("")}</select>
        <div class="muted small">E.g. "Everything" in bins 4 to 8: every card no other bin takes fills bin 4, then 5 when 4 is full, and so on to 8, and the END bin only gets Flagged cards.</div></div>` : ""}
      <div class="row"><button class="btn primary big grow" data-b="save">Save bin ${b}${thru > b ? "–" + thru : ""}</button><button class="btn big" data-b="clear">Clear this bin</button></div>`;
  };
  const read = () => {
    const v = f => $("#" + f)?.value;
    for (const p of allPaths()) {
      const c = get(p), k = c.kind;
      if (k === "Price" || k === "ManaValue" || k === "Released") { c.min = num(v(id(p, "min"))); c.max = num(v(id(p, "max"))); }
      if (k === "Copies") { const lo = num(v(id(p, "min"))), hi = num(v(id(p, "max"))); c.min = lo == null ? null : Math.max(0, lo - 1); c.max = hi == null ? null : Math.max(0, hi - 1); }
      if (k === "Letters") c.letters = v(id(p, "letters")) || "";
      if (k === "Type" && $("#" + id(p, "subtypes"))) c.types = [...c.types.filter(t => o.types.includes(t)), ...v(id(p, "subtypes")).split(",").map(x => x.trim()).filter(Boolean)];
      if (k === "Set") c.sets = (v(id(p, "sets")) || "").split(/[ ,;/]+/).filter(Boolean).map(x => x.toUpperCase());
      if (k === "Deck" || k === "List") c.deckList = v(id(p, "deck")) ?? c.deckList;
    }
    r.name = v("rname") ?? r.name;
    if ($("#r_thru")) thru = +v("r_thru") || b;
    const lim = parseInt(v("r_limit")); if ($("#r_limit")) r.limit = isNaN(lim) || lim < 1 ? null : lim;
  };
  openModal(); draw();
  $("#sheet").onclick = async e => {
    const t = e.target.closest("button"); if (!t) return;
    const d = t.dataset;
    if (d.k) { read(); r.kind = d.k; draw(); }
    else if (d.p) { read(); r.exactPrinting = d.p === "exact"; draw(); }
    else if (d.langs) { read(); get(d.path).languages = d.langs === "en" ? ["en"] : (o.languages || []).map(x => x[0]).filter(x => x !== "en"); draw(); }
    else if (d.pre) { read(); Object.assign(get(d.path), JSON.parse(d.pre)); draw(); }
    else if (d.letter) { read(); const c = get(d.path), s = new Set(letterSet(c.letters)); s.has(d.letter) ? s.delete(d.letter) : s.add(d.letter); c.letters = lettersText([...s]); draw(); }
    else if (d.dupe) { read(); get(d.path).dupeBy = d.dupe; draw(); }
    else if (d.t) { read(); const a = get(d.path)[d.t], i = a.indexOf(d.v); i >= 0 ? a.splice(i, 1) : a.push(d.v); draw(); }
    else if (d.flag) { read(); const c = get(d.path); c[d.flag] = !c[d.flag]; draw(); }
    else if (d.fill) { read(); get(d.path).deckList = o.lists[d.fill] || ""; draw(); }
    else if (d.savelist) { read(); const n = await promptBox("Save this list as", ""); if (n) { const x = await api("lists/save", { name: n, text: get(d.savelist).deckList }); o.lists = x.lists; toast("List saved."); } draw(); }
    else if (d.add) {
      read();
      if (d.add === "and") r.also.push(blankCond());
      if (d.add === "orgroup") r.orGroups.push([blankCond()]);
      if (d.add === "or") r.orGroups[+d.g].push(blankCond());
      draw();
    }
    else if (d.rm) { read(); const x = d.rm.split(":"); if (x[0] === "a") r.also.splice(+x[1], 1); else { r.orGroups[+x[1]].splice(+x[2], 1); r.orGroups = r.orGroups.filter(g => g.length); } draw(); }
    else if (d.rmgroup) { read(); r.orGroups.splice(+d.rmgroup, 1); draw(); }
    else if (d.b === "save" || d.b === "clear") {
      read();
      const rl = ST.setup.rules.slice(); while (rl.length < 8) rl.push(null);
      rl[b - 1] = d.b === "clear" ? null : r;
      if (d.b === "save") for (let t = b + 1; t <= thru; t++) rl[t - 1] = JSON.parse(JSON.stringify(r));
      ST.setup = Object.assign({}, ST.setup, { rules: rl }); ST.src = "custom";
      closeModal(); await relabel(); render(true);
    } else if (d.b === "cancel") closeModal();
  };
  $("#sheet").onchange = e => {
    if (e.target.id === "r_thru") { read(); draw(); return; }
    const sel = e.target.closest("[data-ksel]"); if (!sel) return;
    read(); const c = get(sel.dataset.ksel), nn = blankCond(sel.value); nn.not = c.not;
    Object.keys(c).forEach(k => delete c[k]); Object.assign(c, nn); draw();
  };
}

// --------------------------------------------------------------------------------------------- run options (start screen)
function readRunOptions() {
  if (!ST || !$("#ro_missing") && !$("#ro_alert") && !$("#ro_watch")) return;
  const st = ST.setup;
  if ($("#ro_missing")) st.missingPrice = num($("#ro_missing").value);
  if ($("#ro_alert")) st.alertAbove = num($("#ro_alert").value);
  if ($("#ro_watch")) st.watch = $("#ro_watch").value;
  if ($("#ro_sift")) st.siftMin = num($("#ro_sift").value) ?? 10;
  document.querySelectorAll("[data-mult]").forEach(i => { const n = num(i.value); if (n) (st.conditionMultipliers = st.conditionMultipliers || {})[i.dataset.mult] = n; });
}
function runOptionsHtml() {
  const st = ST.setup, o = ST.opts;
  const sw = (key, label, help) => `<label class="sw"><input type="checkbox" data-ro="${key}" ${st[key] ? "checked" : ""}><span>${label}<div class="muted small">${help}</div></span></label>`;
  const lists = Object.keys(o.lists || {});
  const conds = o.conditions || ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"];
  return `<div class="panel" style="margin-top:14px"><h3>Run options</h3>
    ${sw("scanOnly", "Scan only (don't sort)", "Every card is identified and recorded but goes to the end bin: for cataloging without bins.")}
    ${st.by === "Sift" || ST.src === "Sift" ? `<div class="row" style="margin:8px 0"><div class="field grow"><h3>Sift: pull out cards worth at least $</h3><input id="ro_sift" class="input" inputmode="decimal" data-kbd="num" value="${st.siftMin ?? 10}"></div>
      <div class="field grow"><h3>then sort the rest by</h3><span class="seg">${["Color", "Rarity", "Type", "Set", "Alphabet", "Mana value", "Finish"].map(x => `<button class="${st.thenBy === x ? "on" : ""}" data-then="${x}">${x}</button>`).join("")}</span></div></div>
      <div class="muted small" style="margin-bottom:8px">Pick "Sift then sort" again after changing these.</div>` : ""}
    <div class="row" style="margin:8px 0"><div class="field grow"><h3>Price when a card has none: $</h3><input id="ro_missing" class="input" inputmode="decimal" data-kbd="num" value="${st.missingPrice ?? ""}" placeholder="blank = flag it"></div>
      <div class="field grow"><h3>Beep for cards worth at least $</h3><input id="ro_alert" class="input" inputmode="decimal" data-kbd="num" value="${st.alertAbove ?? ""}" placeholder="off"></div></div>
    <div class="field"><h3>Default condition for scanned cards</h3><span class="seg">${conds.map(x => `<button class="${st.defaultCondition === x ? "on" : ""}" data-defcond="${x}" title="${x}">${x.split(" ").map(w => w[0]).join("")}</button>`).join("")}</span></div>
    ${sw("conditionPricing", "Price by condition", "A worn card is worth less than Near Mint: its price (and its price bin) is multiplied by the factor for its condition.")}
    ${st.conditionPricing ? `<div class="row" style="margin:6px 0 10px">${conds.map(x => `<div class="field" style="width:150px;margin:0"><h3>${esc(x.split(" ").map(w => w[0]).join(""))} ×</h3><input class="input" data-mult="${esc(x)}" inputmode="decimal" data-kbd="num" value="${st.conditionMultipliers?.[x] ?? 1}"></div>`).join("")}</div>` : ""}
    <div class="field"><h3>Watch list: beep when one of these cards is scanned</h3>
      ${lists.length ? `<div class="row" style="margin-bottom:6px"><span class="muted small">Fill from:</span>${lists.map(n => `<button class="btn small" data-watchfill="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : ""}
      ${addCardLine("ro_watch")}<textarea id="ro_watch" class="input" rows="3" data-kbd placeholder="Black Lotus&#10;Mana Crypt">${esc(st.watch || "")}</textarea></div></div>`;
}
document.addEventListener("click", async e => {
  const t = e.target.closest("[data-then],[data-defcond],[data-watchfill]");
  if (!t || !ST) return;
  readRunOptions();
  if (t.dataset.then) ST.setup.thenBy = t.dataset.then;
  if (t.dataset.defcond) ST.setup.defaultCondition = t.dataset.defcond;
  if (t.dataset.watchfill) ST.setup.watch = ST.opts.lists[t.dataset.watchfill] || "";
  await relabel(); render(true);
}, true);
document.addEventListener("change", async e => {
  const t = e.target;
  if (!t.dataset?.ro || !ST) return;
  readRunOptions(); ST.setup[t.dataset.ro] = t.checked; await relabel(); render(true);
});

// --------------------------------------------------------------------------------------------- collection page
let COL = null;
const COLQ = f => Object.entries(f).filter(([, v]) => v !== "" && v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
async function loadCollection(more) {
  COL.loading = true;
  const f = Object.assign({}, COL.f, { limit: 100, offset: more ? COL.items.length : 0 });
  const [r, fx] = await Promise.all([api("collection?" + COLQ(f)), COL.facets ? null : api("collection/facets")]);
  if (fx) COL.facets = fx;
  COL.items = more ? COL.items.concat(r.items) : r.items;
  COL.lines = r.lines; COL.cards = r.cards; COL.value = r.value; COL.total = r.total; COL.loading = false;
  if (view === "collection") render(true);
}
function collectionView() {
  if (!SETS) loadSets().then(() => view === "collection" && render(true));
  if (!COL) { COL = { f: { sort: "name", dir: "asc" }, items: null, sel: new Set(), showFilters: false }; loadCollection(false); }
  if (!COL.items) return `<div class="panel">Loading…</div>`;
  const f = COL.f, fx = COL.facets || {};
  const sel = (key, label, list) => list?.length ? `<div class="field" style="margin:0"><h3>${label}</h3><select class="input" data-cf="${key}"><option value="">Any</option>${list.map(x => `<option ${f[key] === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></div>` : "";
  const hasFilter = Object.keys(f).some(k => !["sort", "dir"].includes(k) && f[k]);
  const rows = COL.items.map(i => `<div class="crow ${COL.sel.has(i.id) ? "sel" : ""}" data-csel="${i.id}">
      <div class="q">${i.qty}×</div><div class="grow"><div style="font-weight:700">${esc(i.name)} ${i.finish !== "nonfoil" ? `<span class="tag warn">${esc(FINISH_LABEL[i.finish] || i.finish)}</span>` : ""}${i.altered ? `<span class="tag">altered</span>` : ""}${i.misprint ? `<span class="tag">misprint</span>` : ""}</div>
      <div class="muted small">${esc((i.set_code || "").toUpperCase())} #${esc(i.number)} · ${esc(i.condition)} · ${esc(i.store || "no store")} / ${esc(i.location || "no location")}${i.tags.length ? " · " + i.tags.map(esc).join(", ") : ""}</div></div>
      <div style="text-align:right"><div style="font-weight:700">${money(i.price)}</div><div class="muted small">${i.qty > 1 ? money((i.price || 0) * i.qty) + " total" : ""}</div></div></div>`).join("");
  const nsel = COL.sel.size;
  const scope = nsel ? `ids=${[...COL.sel].join(",")}` : COLQ(Object.fromEntries(Object.entries(f).filter(([k]) => !["sort", "dir"].includes(k))));
  const fmts = [["ManaBox", "ManaBox"], ["Moxfield", "Moxfield"], ["Deckbox", "Deckbox"], ["TCGplayer", "TCGplayer list"],
    ["TCGplayerSeller", "Sell: TCGplayer"], ["CardKingdomSell", "Sell: Card Kingdom"], ["SaleList", "Sell: sale list"]];
  return `<div class="row" style="margin-bottom:10px">
      <input id="cq" class="input grow" style="min-width:200px" placeholder="🔍 Name, set, tag or note" value="${esc(f.q || "")}" data-kbd>
      <select class="input" style="width:auto" data-cf="sort">${[["name", "Name"], ["price", "Price"], ["value", "Total value"], ["added", "Date added"], ["set", "Set"], ["qty", "Quantity"], ["rarity", "Rarity"]].map(([k, n]) => `<option value="${k}" ${f.sort === k ? "selected" : ""}>Sort: ${n}</option>`).join("")}</select>
      <button class="btn" data-act="col-dir">${f.dir === "desc" ? "↓ High to low" : "↑ Low to high"}</button>
      <button class="btn ${COL.showFilters || hasFilter ? "primary" : ""}" data-act="col-filters">⚙ Filters${hasFilter ? " •" : ""}</button></div>
    ${COL.showFilters ? `<div class="panel" style="margin-bottom:10px"><div class="filters">${sel("store", "Store", fx.stores)}${sel("location", "Location", fx.locations)}${sel("finish", "Finish", fx.finishes)}${sel("condition", "Condition", fx.conditions)}${sel("tag", "Tag", fx.tags)}${(fx.langs || []).length > 1 ? sel("lang", "Language", fx.langs) : ""}${fx.sets?.length ? `<div class="field" style="margin:0"><h3>Set</h3><select class="input" data-cf="set"><option value="">Any</option>${fx.sets.map(x => `<option value="${esc(x)}" ${f.set === x ? "selected" : ""}>${esc(x.toUpperCase())}${setName(x.toUpperCase()) ? " · " + esc(setName(x.toUpperCase())) : ""}</option>`).join("")}</select></div>` : ""}
        ${["rarity:Rarity:common,uncommon,rare,mythic", "color:Color:W,U,B,R,G,C,L"].map(s => { const [k, l, v] = s.split(":"); return sel(k, l, v.split(",")); }).join("")}
        <div class="field" style="margin:0"><h3>Type contains</h3>${suggest("cf_type", f.type || "", "types", "one", "e.g. Creature, Dwarf", "", 'data-cf="type"')}</div>
        <div class="field" style="margin:0"><h3>Price from $</h3><input class="input" data-cf="minPrice" inputmode="decimal" value="${esc(f.minPrice || "")}" data-kbd="num"></div>
        <div class="field" style="margin:0"><h3>Price up to $</h3><input class="input" data-cf="maxPrice" inputmode="decimal" value="${esc(f.maxPrice || "")}" data-kbd="num"></div></div>
        <div class="row" style="margin-top:10px"><button class="btn small" data-act="col-clear">Clear filters</button></div></div>` : ""}
    <div class="row" style="margin-bottom:10px;flex-wrap:wrap"><div class="grow"><b>${COL.lines}</b> lines · <b>${COL.cards}</b> cards · <b>${money(COL.value)}</b> ${hasFilter || f.q ? `<span class="muted small">(matching) · whole collection ${COL.total.cards} cards, ${money(COL.total.value)}</span>` : ""}</div>
      <button class="btn small" data-act="col-all">${nsel ? "Select none" : "Select all shown"}</button>
      <button class="btn small" data-act="col-edit" ${nsel || hasFilter ? "" : "disabled"}>✎ Edit ${nsel ? nsel + " selected" : hasFilter ? "all matching" : "(pick cards)"}</button>
      ${fmts.map(([k, n]) => `<a class="btn small" href="/api/collection/export/${k}?${scope}" download>⇩ ${n}</a>`).join("")}</div>
    <div class="rvlist">${rows || `<div class="panel muted">Nothing here yet. Scan cards in a Catalog session, review them, then open the session and choose "Add to collection".</div>`}</div>
    ${COL.items.length < COL.lines ? `<div class="row" style="margin-top:12px;justify-content:center"><button class="btn" data-act="col-more">Show more (${COL.items.length} of ${COL.lines})</button></div>` : ""}`;
}
VIEWS.collection = collectionView;
AFTER.collection = () => {
  const q = $("#cq"); if (!q) return;
  let timer; q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { COL.f.q = q.value; COL.sel.clear(); loadCollection(false); }, 350); };
};
document.addEventListener("change", e => {
  const t = e.target; if (!t.dataset?.cf || !COL) return;
  COL.f[t.dataset.cf] = t.value; COL.sel.clear(); loadCollection(false);
});
document.addEventListener("click", e => {
  const row = e.target.closest("[data-csel]"); if (!row || !COL) return;
  const id = +row.dataset.csel; COL.sel.has(id) ? COL.sel.delete(id) : COL.sel.add(id); render(true);
}, true);
function bulkEditSheet(filter, label) {
  return new Promise(res => {
    const fx = COL.facets || {}, dl = (id, l) => `<datalist id="${id}">${(l || []).map(x => `<option value="${esc(x)}">`).join("")}</datalist>`;
    const opt = (id, h, list) => `<div class="field"><h3>${h}</h3><select id="${id}" class="input"><option value="">Leave as is</option>${list.map(x => `<option>${esc(x)}</option>`).join("")}</select></div>`;
    openModal();
    $("#sheet").innerHTML = `<div class="shead"><h1>Edit ${esc(label)}</h1><button class="btn" data-b="0">✕ Cancel</button></div>
      <div class="row">${opt("be_cond", "Condition", ST?.opts?.conditions || ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"]).replace("<div", "<div style='flex:1'")}${opt("be_fin", "Finish", ["nonfoil", "foil", "etched"]).replace("<div", "<div style='flex:1'")}</div>
      <div class="row"><div class="field grow"><h3>Store (blank = leave)</h3>${suggest("be_store", "", "stores", "one", "leave")}</div>
        <div class="field grow"><h3>Location (blank = leave)</h3>${suggest("be_loc", "", "locations", "one", "leave")}</div></div>
      <div class="row"><div class="field grow"><h3>Set quantity to</h3><input id="be_qty" class="input" inputmode="numeric" data-kbd="num" placeholder="leave"></div>
        <div class="field grow"><h3>Set price to $</h3><input id="be_price" class="input" inputmode="decimal" data-kbd="num" placeholder="leave"></div>
        <div class="field grow"><h3>…or multiply prices by</h3><input id="be_factor" class="input" inputmode="decimal" data-kbd="num" placeholder="e.g. 0.9"></div></div>
      <div class="row"><div class="field grow"><h3>Add tags</h3>${suggest("be_add", "", "tags", "chips", "pick or type a tag")}</div><div class="field grow"><h3>Remove tags</h3>${suggest("be_rem", "", "tags", "chips", "pick a tag")}</div></div>
      <div class="row"><button class="btn big primary grow" data-b="1">Apply</button><button class="btn big danger" data-b="del">Delete these cards</button></div>`;
    $("#sheet").onclick = e => {
      const b = e.target.closest("[data-b]"); if (!b) return;
      const v = id => $("#" + id).value.trim();
      if (b.dataset.b === "0") { closeModal(); return res(null); }
      if (b.dataset.b === "del") { closeModal(); return res({ delete: true }); }
      const ch = {};
      if (v("be_cond")) ch.condition = v("be_cond"); if (v("be_fin")) ch.finish = v("be_fin");
      if (v("be_store")) ch.store = v("be_store"); if (v("be_loc")) ch.location = v("be_loc");
      if (v("be_qty")) ch.qty = v("be_qty"); if (v("be_price")) ch.priceSet = v("be_price"); if (v("be_factor")) ch.priceFactor = v("be_factor");
      if (v("be_add")) ch.addTags = v("be_add"); if (v("be_rem")) ch.removeTags = v("be_rem");
      closeModal(); res(Object.keys(ch).length ? ch : null);
    };
  });
}
Object.assign(ACT, {
  "col-dir": () => { COL.f.dir = COL.f.dir === "desc" ? "asc" : "desc"; loadCollection(false); },
  "col-filters": () => { COL.showFilters = !COL.showFilters; render(true); },
  "col-clear": () => { COL.f = { sort: COL.f.sort, dir: COL.f.dir }; COL.sel.clear(); loadCollection(false); },
  "col-more": () => loadCollection(true),
  "col-all": () => { COL.sel.size ? COL.sel.clear() : COL.items.forEach(i => COL.sel.add(i.id)); render(true); },
  "col-edit": async () => {
    const ids = [...COL.sel];
    const filter = ids.length ? { ids } : Object.fromEntries(Object.entries(COL.f).filter(([k, v]) => v && !["sort", "dir"].includes(k)));
    const label = ids.length ? `${ids.length} selected lines` : `all ${COL.lines} matching lines`;
    const ch = await bulkEditSheet(filter, label); if (!ch) return;
    if (ch.delete && !await confirmBox("Delete these cards?", `${label} are removed from the collection. This can't be undone.`, "Delete")) return;
    const r = await api("collection/edit", { filter, changes: ch });
    if (r.ok) { toast(`${r.changed} lines ${ch.delete ? "deleted" : "changed"}.`); COL.sel.clear(); COL.facets = null; loadCollection(false); }
    return r;
  },
  tocollection: async sid => {
    const fx = (COL && COL.facets) || (await api("collection/facets"));
    const dl = (id, l) => `<datalist id="${id}">${(l || []).map(x => `<option value="${esc(x)}">`).join("")}</datalist>`;
    const def = S?.settings || {};
    const vals = await new Promise(res => {
      openModal();
      $("#sheet").innerHTML = `<div class="shead"><h1>Add to collection</h1><button class="btn" data-b="0">✕ Cancel</button></div>
        <p class="muted" style="margin-top:0">Adds every card in this session that isn't wrong and isn't still waiting for review. Safe to do twice: a card is only added once.</p>
        <div class="row"><div class="field grow"><h3>Store</h3>${suggest("tc_store", def.defaultStore || "", "stores", "one", "store")}</div>
          </div>
        <div class="field"><h3>Binder or box</h3><p class="muted small" style="margin:0 0 6px">They're added to your whole collection too. In the phone and web app they show up in this binder.</p>
          <div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">${(fx.binders || []).map(b => `<button class="btn small" data-loc="${esc(b.name)}">${b.kind === "box" ? "📦" : "📒"} ${esc(b.name)}</button>`).join("") || `<span class="muted small">No binders yet: type a name to make one.</span>`}</div>
          ${suggest("tc_loc", def.defaultLocation || "", "locations", "one", "pick above or type a new binder name")}
          <div class="row" style="margin-top:6px;align-items:center"><span class="muted small">A new name becomes a</span><select class="input" id="tc_kind" style="width:auto"><option value="box" ${(def.newLocationKind || "box") === "box" ? "selected" : ""}>Box</option><option value="binder" ${def.newLocationKind === "binder" ? "selected" : ""}>Binder</option></select></div></div>
        <div class="field"><h3>Tags</h3>${suggest("tc_tags", "", "tags", "chips", "type a tag: pick one you've used, or make a new one")}</div>
        <div class="row"><button class="btn big primary grow" data-b="1">＋ Add to collection</button></div>`;
      $("#sheet").onclick = e => { const l = e.target.closest("[data-loc]"); if (l) { $("#tc_loc").value = l.dataset.loc; return; }
        const b = e.target.closest("[data-b]"); if (!b) return; const v = id => $("#" + id).value.trim(); closeModal(); res(b.dataset.b === "1" ? { store: v("tc_store"), location: v("tc_loc"), tags: v("tc_tags"), newKind: $("#tc_kind").value } : null); };
    });
    if (!vals) return;
    const r = await api(`sessions/${sid}/commit`, vals);
    if (r.ok) { toast(`Added ${r.added} cards to the collection` + (r.needsReview ? ` (${r.needsReview} still need review)` : "") + ".", 4500); COL = null; SD = null; }
    return r;
  },
  rerun: async sid => { const r = await api(`sessions/${sid}/rerun`, {}); if (r.ok) { ST = null; go("start"); } return r; },
  emptybin: async b => { if (await confirmBox(`Bin ${b} emptied?`, "Its count (and its lot) start again from 0. Do this after you take the cards out.", "Yes, emptied")) { const r = await api("bins/empty", { bin: +b }); if (r.ok) toast(`Bin ${b} counts from 0.`); return r; } },
  "rv-allok-under": async () => {
    const v = await promptBox("Mark pinned cards correct if worth up to $", "5"); if (v == null || isNaN(+v)) return;
    const r = await api(`sessions/${RV.sid}/confirm-pinned`, { maxPrice: +v });
    if (r.ok) { toast(`${r.marked} cards marked correct; the pricier ones are left to check.`); loadReview("pinned"); SD = null; }
    return r;
  },
  "sess-filter": () => { SLF.q = $("#sf_q").value; SLF.mode = $("#sf_mode").value; SLF.state = $("#sf_state").value; SLF.from = $("#sf_from").value; SLF.to = $("#sf_to").value; SLF.set = $("#sf_set")?.value || ""; SL = null; render(true); },
  "sess-range": d => {
    const day = x => x.toISOString().slice(0, 10), now = new Date();
    SLF.to = day(now); SLF.from = d === "y" ? now.getFullYear() + "-01-01" : day(new Date(now - d * 864e5));
    SLF.q = $("#sf_q").value; SL = null; render(true);
  },
  "sess-clear": () => { SLF = { q: "", mode: "", state: "", from: "", to: "", set: "" }; SL = null; render(true); },
  recheck: () => { CK = null; render(true); },
  "smtp-preset": v => {
    const [host, port] = v.split(":");
    for (const [k, val] of [["smtpHost", host], ["smtpPort", port]]) { const el = document.querySelector(`[data-ns="${k}"]`); if (el) { el.value = val; saveNs(el); } }
    toast(host + " filled in. Now your email, user name and app password.");
  },
  "notify-test": async ch => { toast("Sending a test message…", 8000); const r = await api("notify/test", ch ? { channel: ch } : {}); toast(r.ok ? "Test message sent." : "⚠ " + (r.error || "Failed"), 7000); return r; },
  "list-new": async () => {
    const n = $("#nl_name").value.trim(); if (!n) return toast("Give the list a name.");
    const r = await api("lists/save", { name: n, text: $("#nl_text").value }); if (r.ok) { S.settings.cardLists = r.lists; render(true); toast("List saved."); }
  },
  "list-del": async n => { const r = await api("lists/delete", { name: n }); if (r.ok) { S.settings.cardLists = r.lists; render(true); } },
});

// --------------------------------------------------------------------------------------------- systems check
let CK = null;
VIEWS.checks = () => {
  if (!CK) { CK = { loading: true }; api("systems-check").then(r => { CK = r; if (view === "checks") render(true); }); }
  if (CK.loading) return `<div class="panel">Checking everything…</div>`;
  const icon = { ok: "✅", warn: "⚠️", fail: "❌", skip: "➖" };
  return `<div class="row" style="margin-bottom:12px"><div class="grow"><h1 style="margin:0">${CK.problems ? `${CK.problems} problem${CK.problems > 1 ? "s" : ""}` : CK.warnings ? "Works, with warnings" : "All good"}</h1>
      <div class="muted small">Hardware is only tested while nothing is sorting.</div></div><button class="btn primary" data-act="recheck">↻ Check again</button></div>
    <div class="list">${(CK.checks || []).map(c => `<div class="item" style="cursor:default"><div style="font-size:26px">${icon[c.status] || "•"}</div><div class="grow"><div style="font-weight:700">${esc(c.name)}</div>
      <div class="muted small">${esc(c.detail)}</div>${c.fix ? `<div class="warn small">→ ${esc(c.fix)}</div>` : ""}</div></div>`).join("")}</div>`;
};

// --------------------------------------------------------------------------------------------- settings: alerts, lists, defaults
const _settingsView = VIEWS.settings;
VIEWS.settings = () => {
  const base = _settingsView(); if (!base || !S) return base;
  const st = S.settings;
  const kinds = [["stop", "A stoppage (jam, emergency stop, error)"], ["valuable", "A valuable card was scanned"], ["watch", "A watch-list card was scanned"], ["lot", "A lot is complete"], ["done", "A session was finished"]];
  const lists = st.cardLists || {};
  return base + `<div class="list" style="margin-top:14px">
    <div class="panel"><h3>Alerts</h3>
      <div class="checks"><label><input type="checkbox" data-check="alertSound" ${st.alertSound !== false ? "checked" : ""}><span>Beep on this screen<div class="muted small">For a valuable card, a watch-list card, a full lot, a stoppage. (Browsers only make sound after you've tapped the page once.)</div></span></label></div>
      <h3 style="margin-top:14px">Also send a message for</h3>
      <div class="checks">${kinds.map(([k, l]) => `<label><input type="checkbox" data-nk="${k}" ${(st.notifyKinds || []).includes(k) ? "checked" : ""}><span>${l}</span></label>`).join("")}</div>
      <h3 style="margin-top:14px">Phone message (ntfy)</h3>
      <input class="input" data-ns="notifyNtfy" value="${esc(st.notifyNtfy || "")}" placeholder="a topic name, e.g. eric-card-sorter">
      <div class="row" style="margin-top:6px"><button class="btn small" data-act="notify-test" data-arg="ntfy">Send a test push</button></div><p class="muted small">Install the free ntfy app, subscribe to the same topic name, and stoppages show up as a push message on your phone. Anyone who knows the name can read them, so pick something hard to guess.</p>
      <h3>Email</h3>
      <div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:8px"><span class="muted small">Your email is:</span><button class="btn small" data-act="smtp-preset" data-arg="smtp.gmail.com:587">Gmail</button><button class="btn small" data-act="smtp-preset" data-arg="smtp-mail.outlook.com:587">Outlook / Hotmail</button><button class="btn small" data-act="smtp-preset" data-arg="smtp.mail.me.com:587">iCloud</button><button class="btn small" data-act="smtp-preset" data-arg="smtp.mail.yahoo.com:587">Yahoo</button></div>
      <div class="row"><input class="input grow" data-ns="notifyEmail" value="${esc(st.notifyEmail || "")}" placeholder="send to (your email)"><input class="input grow" data-ns="smtpHost" value="${esc(st.smtpHost || "")}" placeholder="SMTP server, e.g. smtp.gmail.com"></div>
      <div class="row" style="margin-top:8px"><input class="input" style="width:120px" data-ns="smtpPort" value="${esc(st.smtpPort || 587)}" inputmode="numeric" placeholder="port"><input class="input grow" data-ns="smtpUser" value="${esc(st.smtpUser || "")}" placeholder="SMTP user name"><input class="input grow" type="password" data-ns="smtpPassword" value="" placeholder="${st.smtpPasswordSet ? "password saved (type to change)" : "SMTP password / app password"}"></div>
      <div class="row" style="margin-top:10px"><div class="grow muted small">Gmail needs an "app password", not your normal one.</div><button class="btn" data-act="notify-test" data-arg="email">Send a test email</button></div></div>
    <div class="panel"><h3>Account (phone & web app)</h3><div id="cloudbox" class="muted small">Loading…</div></div>
    <div class="panel"><h3>Selling</h3><div class="row"><label class="grow">Asking price = market ×<input class="input" data-ns="sellFactor" inputmode="decimal" value="${esc(st.sellFactor ?? 1)}" data-kbd="num"></label>
      <label class="grow">but never under $<input class="input" data-ns="sellFloor" inputmode="decimal" value="${esc(st.sellFloor ?? 0.25)}" data-kbd="num"></label></div>
      <p class="muted small" style="margin-bottom:0">Used by the "Sell" exports (TCGplayer seller inventory, Card Kingdom sell list, sale list) on the Collection page and in Export.</p></div>
    <div class="panel"><h3>Collection defaults</h3><div class="row"><div class="grow">${suggest("ns_store", st.defaultStore || "", "stores", "one", "default store name", "", 'data-ns="defaultStore"')}</div><div class="grow">${suggest("ns_loc", st.defaultLocation || "", "locations", "one", "default location (box / shelf)", "", 'data-ns="defaultLocation"')}</div></div>
      <p class="muted small" style="margin-bottom:0">Filled in when you add a session to the collection.</p></div>
    <div class="panel"><h3>Saved card lists</h3><p class="muted small" style="margin-top:0">Use them in a bin (rule "Card list") or as the watch list on the start screen.</p>
      ${Object.keys(lists).map(n => `<div class="row" style="margin-bottom:6px"><div class="grow"><b>${esc(n)}</b> <span class="muted small">${lists[n].split("\n").filter(x => x.trim()).length} lines</span></div><button class="btn small danger" data-act="list-del" data-arg="${esc(n)}">Delete</button></div>`).join("") || `<div class="muted small">None yet.</div>`}
      <div class="field" style="margin-top:10px"><h3>New list</h3><input id="nl_name" class="input" placeholder="name" data-kbd><div style="margin-top:6px">${addCardLine("nl_text")}</div><textarea id="nl_text" class="input" rows="4" style="margin-top:6px" data-kbd placeholder="Black Lotus&#10;Mana Crypt"></textarea></div>
      <button class="btn" data-act="list-new">Save list</button></div></div>`;
};
let nsTimer = null;
function saveNs(t) {
  const v = t.dataset.ns === "smtpPort" ? t.value : t.value;
  if (t.dataset.ns === "smtpPassword" && !v) return;
  api("settings", { [t.dataset.ns]: v }).then(r => { if (r.ok) { S.settings = Object.assign(S.settings, r.settings); if (t.dataset.ns === "smtpPassword") t.value = ""; } });
}
document.addEventListener("change", e => {
  const t = e.target;
  if (t.dataset?.ns) saveNs(t);
  if (t.dataset?.nk) {
    const v = [...document.querySelectorAll("[data-nk]")].filter(x => x.checked).map(x => x.dataset.nk);
    api("settings", { notifyKinds: v }).then(r => { if (r.ok) S.settings.notifyKinds = r.settings.notifyKinds; });
  }
});
document.addEventListener("input", e => {
  const t = e.target; if (!t.dataset?.ns) return;
  clearTimeout(nsTimer); nsTimer = setTimeout(() => saveNs(t), 900);
});


// --------------------------------------------------------------------------------------------- set picker
// Type a set's name or code, pick from the list (newest sets first). Picked sets are chips; the codes live in a hidden
// input (#<id>, comma separated) that the rule editor and the set lock read like before.
let SETS = null;
async function loadSets() { if (!SETS) { const r = await api("sets"); SETS = r.sets || []; } return SETS; }
function setPicker(id, csv) {
  loadSets();
  const codes = (csv || "").split(/[ ,;/]+/).filter(Boolean).map(x => x.toUpperCase());
  return `<div class="setpick" data-for="${id}"><div class="chips" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px">${setChips(codes)}</div>
    <input class="input" data-setsearch placeholder="Type a set name or code (e.g. ravni, hob)…" autocomplete="off" data-kbd>
    <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:6px"><span class="muted small">Add every main set from:</span>${[0, 1, 2, 3, 4].map(i => new Date().getFullYear() - i).map(y => `<button class="btn small" data-setyear="${y}">${y}</button>`).join("")}</div>
    <div class="setdrop" hidden style="max-height:260px;overflow:auto;background:var(--panel,#1c2128);border:1px solid #333;border-radius:10px;margin-top:4px"></div>
    <input type="hidden" id="${id}" value="${esc(codes.join(", "))}"></div>`;
}
const setName = c => (SETS || []).find(s => s.code === c)?.name || "";
const setChips = codes => codes.map(c => `<span class="btn small on" data-setdel="${esc(c)}" style="cursor:pointer" title="${esc(setName(c))}">${esc(c)}${setName(c) ? " · " + esc(setName(c)) : ""} ✕</span>`).join("");
function setCodes(box) { return ($("#" + box.dataset.for).value || "").split(/[ ,;/]+/).filter(Boolean); }
function setSave(box, codes) {
  $("#" + box.dataset.for).value = codes.join(", ");
  box.querySelector(".chips").innerHTML = setChips(codes);
}
document.addEventListener("input", async e => {
  const inp = e.target.closest("[data-setsearch]"); if (!inp) return;
  const box = inp.closest(".setpick"), drop = box.querySelector(".setdrop"), q = inp.value.trim().toLowerCase();
  if (!q) { drop.hidden = true; return; }
  const have = new Set(setCodes(box).map(x => x.toUpperCase()));
  const hits = (await loadSets()).filter(s => !have.has(s.code) && (s.code.toLowerCase().startsWith(q) || s.name.toLowerCase().includes(q)))
    .sort((a, b) => (b.code.toLowerCase() === q) - (a.code.toLowerCase() === q) || (b.code.toLowerCase().startsWith(q) - a.code.toLowerCase().startsWith(q))).slice(0, 8);
  drop.innerHTML = hits.map(s => `<div data-setpick="${esc(s.code)}" style="padding:12px 14px;cursor:pointer;display:flex;gap:10px;align-items:center;border-bottom:1px solid #2a2f36">
      <b class="grow">${esc(s.name)}</b><span class="muted small">${esc(s.code)}${s.released ? " · " + esc(s.released.slice(0, 4)) : ""}</span></div>`).join("") || `<div class="muted" style="padding:12px">No set matches “${esc(inp.value)}”.</div>`;
  drop.hidden = false;
});
document.addEventListener("click", e => {
  const pick = e.target.closest("[data-setpick]"), del = e.target.closest("[data-setdel]");
  if (pick) {
    const box = pick.closest(".setpick"), codes = setCodes(box);
    if (!codes.includes(pick.dataset.setpick)) codes.push(pick.dataset.setpick);
    setSave(box, codes);
    const inp = box.querySelector("[data-setsearch]"); inp.value = ""; box.querySelector(".setdrop").hidden = true; inp.focus();
  } else if (e.target.closest("[data-setyear]")) {
    const b = e.target.closest("[data-setyear]"), box = b.closest(".setpick"), codes = setCodes(box), y = b.dataset.setyear;
    const main = ["core", "expansion", "masters", "draft_innovation", "commander", ""];
    for (const s of SETS || []) if ((s.released || "").startsWith(y) && main.includes(s.type) && !codes.includes(s.code)) codes.push(s.code);
    setSave(box, codes);
  } else if (del) {
    const box = del.closest(".setpick"); setSave(box, setCodes(box).filter(x => x !== del.dataset.setdel));
  } else if (!e.target.closest(".setpick")) document.querySelectorAll(".setdrop").forEach(d => d.hidden = true);
});
document.addEventListener("keydown", e => {
  const inp = e.target.closest?.("[data-setsearch]"); if (!inp || e.key !== "Enter") return;
  e.preventDefault();
  const first = inp.closest(".setpick").querySelector("[data-setpick]"); if (first) first.click();
});


// --------------------------------------------------------------------------------------------- rules text on review (B2)
const TEXTS = {};
const manaTxt = s => esc(s || "").replace(/\{([^}]+)\}/g, (_, x) => `<span class="pip">${x}</span>`);
async function fillCardText() {
  const d = $("#rvtext"); if (!d || !d.open) return;
  const id = d.dataset.cid, body = d.querySelector(".rvtextbody");
  const t = TEXTS[id] || (TEXTS[id] = await api("card-text/" + encodeURIComponent(id)));
  if (!t.ok) { body.textContent = t.error || "No rules text."; return; }
  body.innerHTML = `<div style="color:var(--text,#e8edf2)"><b>${esc(t.name)}</b> ${manaTxt(t.manaCost)}<br><i>${esc(t.typeLine)}</i>
      ${t.gameChanger ? ` <span class="tag warn">Game Changer</span>` : ""}${(t.banned || []).map(f => ` <span class="tag warn">Banned: ${esc(f)}</span>`).join("")}
      <p style="white-space:pre-wrap">${manaTxt(t.oracleText)}</p>${t.power != null ? `<p><b>${esc(t.power)}/${esc(t.toughness)}</b></p>` : t.loyalty ? `<p>Loyalty ${esc(t.loyalty)}</p>` : ""}</div>
    ${t.rulings.length ? `<h3>Rulings</h3>${t.rulings.map(r => `<p class="small"><b>${esc(r.date)}</b> ${manaTxt(r.text)}</p>`).join("")}` : `<p class="small">No rulings.</p>`}`;
}
document.addEventListener("toggle", e => { if (e.target.id === "rvtext") { RV.showText = e.target.open; fillCardText(); } }, true);
const _afterReview = AFTER.review;
AFTER.review = () => { _afterReview?.(); fillCardText(); };


// --------------------------------------------------------------------------------------------- full-sort planner (B5)
let PL = null;
VIEWS.plan = () => {
  if (!PL || PL.sid !== viewArg) { PL = { sid: viewArg, hand: 40, r: null }; api("plan-sort", { sid: viewArg, handMax: 40 }).then(r => { PL.r = r; render(true); }); }
  const r = PL.r; if (!r) return `<div class="panel">Planning…</div>`;
  if (!r.passes.length) return `<div class="panel">These ${r.cards} cards are few enough to hand-sort. No passes needed.</div>`;
  return `<h1 style="margin-top:0">🔤 Full A–Z sort: ${r.cards} cards</h1>
    <div class="row" style="margin-bottom:10px;flex-wrap:wrap"><span class="muted">Stop splitting when a pile has at most</span>
      ${[20, 40, 80, 150].map(n => `<button class="btn small ${PL.hand === n ? "primary" : ""}" data-act="plan-hand" data-arg="${n}">${n} cards</button>`).join("")}
      <span class="muted small grow">${r.passes.length} machine passes, then ${r.handSorts} small piles to finish by hand. ${esc(r.note)}${r.numbers ? ` ${r.numbers} cards whose names start with a number go to the end bin.` : ""}</span></div>
    ${r.passes.map(p => `<div class="panel" style="margin-bottom:10px"><div class="row"><div class="grow"><b>Pass ${p.step}:</b> ${esc(p.stack)} · ${p.cards} cards</div>
        <button class="btn primary" data-act="plan-load" data-arg="${p.step}">▶ Load these bins</button></div>
      <div class="bins" style="margin-top:8px">${p.bins.map(b => `<div class="bin"><div class="n">BIN ${b.bin}</div><div class="c">${b.cards}</div><div class="l">${esc(b.range)}</div><div class="lot small">${esc(b.then)}</div></div>`).join("")}</div></div>`).join("")}
    <p class="muted small">When the passes are done, stack the piles in order: pass 1 bin 1 (its sub-piles in order if it was run again), then bin 2, and so on.</p>`;
};
Object.assign(ACT, {
  "plan-hand": async n => { PL.hand = +n; PL.r = null; render(true); PL.r = await api("plan-sort", { sid: PL.sid, handMax: +n }); render(true); },
  "plan-load": n => { const p = PL.r.passes[+n - 1]; window.PLAN_SETUP = { setup: p.setup, name: `A–Z pass ${p.step}: ${p.stack}` }; ST = null; go("start"); },
});


// --------------------------------------------------------------------------------------------- box labels (B6)
// One label per bin: what's in it (name range, sets, count, value) and a QR code that opens that box in the collection.
let LB = null;
function qrSvg(text) {
  try { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 3, margin: 0, scalable: true }); }
  catch { return ""; }
}
VIEWS.labels = () => {
  if (!LB || LB.sid !== viewArg) {
    LB = { sid: viewArg, bins: null, titles: {} };
    Promise.all([api(`sessions/${viewArg}/cards?show=all`), api("sessions/" + viewArg)]).then(([r, s]) => {
      const by = {};
      for (const c of r.cards || []) { if (!c.card && !c.name) continue; (by[c.bin] = by[c.bin] || []).push(c); }
      LB.session = s.session;
      LB.bins = Object.entries(by).map(([b, cs]) => {
        const names = cs.map(c => (c.card || {}).name || c.name).filter(Boolean).sort((x, y) => x.localeCompare(y));
        const sets = {}; cs.forEach(c => { const k = ((c.card || {}).setCode || c.setCode || "").toUpperCase(); if (k) sets[k] = (sets[k] || 0) + 1; });
        return { bin: +b, n: cs.length, value: cs.reduce((t, c) => t + (c.price || 0), 0), first: names[0], last: names[names.length - 1],
                 sets: Object.entries(sets).sort((x, y) => y[1] - x[1]).map(x => x[0]), label: (s.session.binLabels || [])[b - 1] || "" };
      }).sort((x, y) => x.bin - y.bin);
      render(true);
    });
  }
  if (!LB.bins) return `<div class="panel">Loading…</div>`;
  const origin = location.origin;
  const labels = LB.bins.map(b => {
    const title = LB.titles[b.bin] ?? `${LB.session.name} · bin ${b.bin}`;
    const url = `${origin}/#collection?location=${encodeURIComponent(title)}`;
    return `<div class="boxlabel"><div class="qr">${qrSvg(url)}</div><div class="txt"><div class="t">${esc(title)}</div>
      <div>${esc(b.label)}</div><div>${esc(b.first || "")}${b.last && b.last !== b.first ? " → " + esc(b.last) : ""}</div>
      <div>${b.sets.slice(0, 6).map(esc).join(" · ")}${b.sets.length > 6 ? " +" + (b.sets.length - 6) : ""}</div>
      <div><b>${b.n} cards · ${money(b.value)}</b> · ${new Date().toLocaleDateString()}</div></div></div>`;
  }).join("");
  return `<div class="noprint"><h1 style="margin-top:0">🏷 Box labels: ${esc(LB.session.name)}</h1>
      <p class="muted">One label per bin. Rename a label (the name is also the collection "location" the QR code opens), then Print. Labels are 3.5 × 1.2 in (89 × 30 mm).</p>
      <div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:12px">${LB.bins.map(b => `<label class="small">Bin ${b.bin} <input class="input" style="width:220px" data-lbtitle="${b.bin}" value="${esc(LB.titles[b.bin] ?? `${LB.session.name} · bin ${b.bin}`)}"></label>`).join("")}</div>
      <div class="row"><button class="btn primary big" onclick="window.print()">🖨 Print labels</button></div></div>
    <div class="labelsheet">${labels}</div>`;
};
document.addEventListener("change", e => { const t = e.target.closest?.("[data-lbtitle]"); if (t && LB) { LB.titles[t.dataset.lbtitle] = t.value; render(true); } });
// a box label's QR code opens /#collection?location=<box>: that box in the collection
window.addEventListener("load", () => setTimeout(() => {
  const m = location.hash.match(/^#collection\?location=(.*)$/); if (!m) return;
  COL = { f: { sort: "name", dir: "asc", location: decodeURIComponent(m[1]) }, items: null, sel: new Set(), showFilters: true };
  loadCollection(false); go("collection");
}, 1200));


// --------------------------------------------------------------------------------------------- decks, tokens & trades (B8, B9, B10)
let DK = { tab: "deck", text: "", res: null, keep: 4, min: 1, lists: [], trade: null, toks: null };
VIEWS.decks = () => {
  const tabs = [["deck", "Deck check"], ["tokens", "My tokens"], ["trade", "Trade binder"], ["value", "Value over time"], ["packs", "Packs & lots"]].map(([k, l]) => `<button class="${DK.tab === k ? "on" : ""}" data-act="dk-tab" data-arg="${k}">${l}</button>`).join("");
  const lists = Object.keys(S?.settings?.cardLists || {});
  let body = "";
  if (DK.tab === "deck") {
    const r = DK.res;
    body = `<div class="panel"><div class="field"><h3>Deck list (paste from Moxfield, ManaBox, Arena…, or add cards)</h3>${lists.length ? `<div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:6px"><span class="muted small">Saved lists:</span>${lists.map(n => `<button class="btn small" data-act="dk-load" data-arg="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : ""}
      ${addCardLine("dk_text", "1")}<textarea id="dk_text" class="input" rows="8" data-kbd>${esc(DK.text)}</textarea></div>
      <div class="row"><button class="btn primary big" data-act="dk-check">Check against my collection</button></div></div>
    ${r ? `<div class="panel"><div class="stats"><div class="stat"><div class="v">${r.owned}/${r.cards}</div><div class="k">cards owned</div></div><div class="stat"><div class="v">${r.missing}</div><div class="k">missing</div></div><div class="stat"><div class="v">${money(r.missingValue)}</div><div class="k">to buy the rest</div></div></div>
      <h3>Cards</h3><div class="rvlist">${r.lines.map(l => `<div class="crow"><div class="q">${l.need}×</div><div class="grow"><b>${esc(l.name)}</b><div class="muted small">${l.have ? "✓ have " + l.have + " · " + l.where.map(esc).join(", ") : "✗ not in the collection"}</div></div>
        <div>${l.missing ? `<span class="tag warn">need ${l.missing}</span> ${money(l.price)}` : `<span class="tag ok">✓</span>`}</div></div>`).join("")}</div>
      <h3>Tokens this deck makes</h3>${r.tokens.length ? r.tokens.map(t => `<div class="crow"><div class="grow"><b>${esc(t.name)}</b><div class="muted small">made by ${t.madeBy.map(esc).join(", ")}</div></div><div>${t.have ? `<span class="tag ok">have ${t.have}</span>` : `<span class="tag warn">none</span>`}</div></div>`).join("") : `<p class="muted small">None found (needs the newer card catalog for cards you don't own).</p>`}
      <h3>Put-back list</h3><p class="muted small">Where the deck's cards came from, grouped by box: use it to pull the deck or to put it away.</p>
      ${r.putBack.map(p => `<div class="small">${esc(p.where.join(", "))}: <b>${esc(p.name)}</b></div>`).join("")}</div>` : ""}`;
  } else if (DK.tab === "tokens") {
    if (!DK.toks) api("token-inventory").then(x => { DK.toks = x.tokens || []; render(true); });
    body = `<div class="panel">${!DK.toks ? "Loading…" : DK.toks.length ? `<p class="muted small">Tokens in your collection (scan them in Tokens mode, then "Add to collection"). ${DK.toks.reduce((t, x) => t + x.qty, 0)} tokens.</p>${DK.toks.map(t => `<div class="crow"><div class="q">${t.qty}×</div><div class="grow"><b>${esc(t.name)}</b><div class="muted small">${esc(t.set)} #${esc(t.number)} · ${esc(t.location || "no location")}</div></div></div>`).join("")}` : `<p class="muted">No tokens yet. Run a stack in Tokens mode, pair them, then Add to collection.</p>`}</div>`;
  } else if (DK.tab === "packs") {
    const P = DK.pk || (DK.pk = { packs: 10, common: 10, uncommon: 3, rare: 1, any: 0, tag: "", location: "", res: null });
    const fx = COL?.facets || {};
    const num = (k, l) => `<label class="small">${l}<input class="input" style="width:80px" data-pk="${k}" value="${P[k]}" inputmode="numeric"></label>`;
    body = `<div class="panel"><p class="muted small" style="margin-top:0">Builds random packs or lots from your collection: a pick list with where each card is. Rares are spread so every pack gets a fair share of the value. Nothing is removed from the collection.</p>
      <div class="row" style="flex-wrap:wrap">${num("packs", "Packs")}${num("common", "Commons")}${num("uncommon", "Uncommons")}${num("rare", "Rares / mythics")}${num("any", "Any rarity")}</div>
      <div class="row" style="flex-wrap:wrap;margin-top:8px"><div class="grow">${suggest("pk_tag", P.tag, "tags", "one", "only cards with this tag (optional)")}</div><div class="grow">${suggest("pk_loc", P.location, "locations", "one", "only from this box (optional)")}</div></div>
      <div class="row" style="margin-top:8px"><button class="btn primary big" data-act="pk-go">Build packs</button>${P.res ? `<button class="btn" data-act="pk-csv">⇩ Pick list CSV</button>` : ""}</div></div>
    ${P.res ? `${Object.keys(P.res.short).length ? `<div class="panel warn">Not enough cards for every pack: short ${Object.entries(P.res.short).map(([k, n]) => n + " " + k).join(", ")}.</div>` : ""}
      ${P.res.packs.map(p => `<div class="panel" style="margin-bottom:8px"><b>Pack ${p.pack}</b> · ${p.cards.length} cards · ${money(p.value)}<div class="small" style="columns:2;margin-top:6px">${p.cards.map(c => `<div>${esc(c.name)} <span class="muted">${esc(c.set)} ${c.rarity ? c.rarity[0].toUpperCase() : ""} · ${esc(c.location || "?")}</span></div>`).join("")}</div></div>`).join("")}` : ""}`;
  } else if (DK.tab === "value") {
    if (!DK.val) api("value-history").then(async x => { if (!x.history.length) { await api("value-history/now", {}); x = await api("value-history"); } DK.val = x; render(true); });
    const v = DK.val;
    if (!v) body = `<div class="panel">Loading…</div>`;
    else {
      const h = v.history, W = 700, H = 200;
      const max = Math.max(...h.map(x => x.value), 1), min = Math.min(...h.map(x => x.value), max);
      const pts = h.map((x, i) => `${h.length > 1 ? i / (h.length - 1) * W : W / 2},${H - 10 - (x.value - min) / Math.max(1, max - min) * (H - 30)}`).join(" ");
      const last = h[h.length - 1] || { value: 0, cards: 0 }, first = h[0] || last;
      body = `<div class="panel"><div class="stats"><div class="stat"><div class="v">${money(last.value)}</div><div class="k">collection value</div></div><div class="stat"><div class="v">${last.cards}</div><div class="k">cards</div></div>
          <div class="stat"><div class="v">${last.value >= first.value ? "+" : ""}${money(last.value - first.value)}</div><div class="k">since ${esc(first.day || "")}</div></div></div>
        <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:200px;margin-top:10px"><polyline fill="none" stroke="var(--accent,#2dd4bf)" stroke-width="3" points="${pts}"/></svg>
        <p class="muted small">Re-priced from the card catalog once a day. ${h.length < 2 ? "The line fills in day by day." : ""}</p></div>
        <div class="panel"><h3>Biggest moves this week</h3>${v.moves.length ? v.moves.map(m => `<div class="crow"><div class="grow"><b>${esc(m.name)}</b> <span class="muted small">${m.qty}× · ${money(m.old)} → ${money(m.new)}</span></div><div class="${m.change >= 0 ? "" : "warn"}">${m.change >= 0 ? "▲" : "▼"} ${money(Math.abs(m.change))}</div></div>`).join("") : `<p class="muted small">No big moves yet.</p>`}</div>`;
    }
  } else {
    const t = DK.trade;
    body = `<div class="panel"><div class="row" style="flex-wrap:wrap"><label>Keep <input id="dk_keep" class="input" style="width:70px" value="${DK.keep}" inputmode="numeric"> of each</label><label>worth at least $<input id="dk_min" class="input" style="width:90px" value="${DK.min}" inputmode="decimal"></label>
        <button class="btn primary" data-act="dk-trade">Find spares</button></div>
      ${lists.length ? `<div class="row" style="flex-wrap:wrap;gap:6px;margin-top:8px"><span class="muted small">Don't count cards my decks use:</span>${lists.map(n => `<button class="btn small ${DK.lists.includes(n) ? "on primary" : ""}" data-act="dk-list" data-arg="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : ""}</div>
    ${t ? `<div class="panel"><h3>Spares: ${t.spares.length} cards, ${money(t.spareValue)}</h3>${t.spares.map(x => `<div class="crow"><div class="q">${x.spare}×</div><div class="grow"><b>${esc(x.name)}</b><div class="muted small">have ${x.have}${x.inDecks ? ", decks use " + x.inDecks : ""} · ${x.where.map(esc).join(", ")}</div></div><div>${money(x.value)}</div></div>`).join("") || `<p class="muted">No spares above that price.</p>`}
      ${t.notInDecks.length ? `<h3>Worth ${money(DK.min)}+ and in none of those decks</h3>${t.notInDecks.slice(0, 60).map(x => `<div class="small">${x.qty}× ${esc(x.name)} · ${money(x.price)}</div>`).join("")}` : ""}</div>` : ""}`;
  }
  return `<div class="seg" style="margin-bottom:12px">${tabs}</div>${body}`;
};
Object.assign(ACT, {
  "pk-go": async () => {
    const P = DK.pk; document.querySelectorAll("[data-pk]").forEach(i => P[i.dataset.pk] = Math.max(0, parseInt(i.value) || 0));
    P.tag = $("#pk_tag").value.trim(); P.location = $("#pk_loc").value.trim();
    const filter = {}; if (P.tag) filter.tag = P.tag; if (P.location) filter.location = P.location;
    P.res = await api("packs", { packs: P.packs, recipe: { common: P.common, uncommon: P.uncommon, rare: P.rare, any: P.any }, filter }); render(true);
  },
  "pk-csv": () => {
    const rows = [["Pack", "Card", "Set", "Number", "Rarity", "Price", "Location"]].concat(DK.pk.res.packs.flatMap(p => p.cards.map(c => [p.pack, c.name, c.set, c.number, c.rarity, c.price, c.location])));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(x => `"${String(x ?? "").replace(/"/g, '""')}"`).join(",")).join("\n")], { type: "text/csv" }));
    a.download = "Packs pick list.csv"; a.click();
  },
  "dk-tab": k => { if (DK.tab === "deck") DK.text = $("#dk_text")?.value ?? DK.text; DK.tab = k; render(true); },
  "dk-load": n => { DK.text = S.settings.cardLists[n]; render(true); },
  "dk-check": async () => { DK.text = $("#dk_text").value; DK.res = await api("deck-check", { text: DK.text }); render(true); },
  "dk-list": n => { DK.lists.includes(n) ? DK.lists.splice(DK.lists.indexOf(n), 1) : DK.lists.push(n); render(true); },
  "dk-trade": async () => { DK.keep = +$("#dk_keep").value || 4; DK.min = +$("#dk_min").value || 0; DK.trade = await api("trade-plan", { keep: DK.keep, minPrice: DK.min, lists: DK.lists }); render(true); },
});


// --------------------------------------------------------------------------------------------- account: sync to the Schmidt TCG apps
async function cloudBox() {
  const el = $("#cloudbox"); if (!el) return;
  const s = await api("cloud");
  el.innerHTML = s.linked
    ? `<div>✓ Signed in as <b>${esc(s.email)}</b>. Cards added to the collection here show up in the phone and web apps (each location becomes a Box).</div>
       <div class="muted small">Last sent: ${s.lastPush ? new Date(s.lastPush).toLocaleString() : "not yet"}${s.error ? ` · <span class="warn">${esc(s.error)}</span>` : ""}</div>
       <div class="row" style="margin-top:8px"><button class="btn" data-act="cloud-push">↻ Send now</button><button class="btn danger" data-act="cloud-out">Sign out</button></div>`
    : `<div>Sign in with your Schmidt TCG account (the same one as the phone and web app) to send the collection there.</div>
       <div class="row" style="margin-top:8px"><input id="cl_e" class="input grow" placeholder="email" data-kbd><input id="cl_p" class="input grow" type="password" placeholder="password" data-kbd><button class="btn primary" data-act="cloud-in">Sign in</button></div>`;
}
const _afterSettings = AFTER.settings;
AFTER.settings = () => { _afterSettings?.(); cloudBox(); };
Object.assign(ACT, {
  "cloud-in": async () => { const r = await api("cloud/signin", { email: $("#cl_e").value, password: $("#cl_p").value }); if (r.ok) { toast("Signed in. Sending the collection…"); setTimeout(cloudBox, 3000); } cloudBox(); return r; },
  "cloud-out": async () => { await api("cloud/signout", {}); cloudBox(); },
  "cloud-push": async () => { const r = await api("cloud/push", {}); if (r.ok) toast(`Sent ${r.sent} lines.`); cloudBox(); return r; },
});


// --------------------------------------------------------------------------------------------- move bins (drag to swap)
// On the start screen, press a bin and drag it onto another bin: the two swap rules (and binders). Works with touch
// and mouse. A plain tap still opens the bin editor. The END bin can't move: it's always Flagged.
const prioRank = b => (ST?.setup?.rules || []).slice(0, b).filter((r, i) => r && r.trump && i + 1 < ST.setup.binsInUse).length;
function swapBins(a, b) {
  const end = ST.setup.binsInUse; if (a === b || a < 1 || b < 1 || a >= end || b >= end) return false;
  const rl = (ST.setup.rules || []).slice(); while (rl.length < 8) rl.push(null);
  [rl[a - 1], rl[b - 1]] = [rl[b - 1], rl[a - 1]];
  const tg = Object.assign({}, ST.setup.binTargets || {}), ta = tg[a], tb = tg[b];
  delete tg[a]; delete tg[b]; if (tb) tg[a] = tb; if (ta) tg[b] = ta;
  ST.setup = Object.assign({}, ST.setup, { rules: rl, binTargets: tg }); ST.src = "custom";
  return true;
}
let BINDRAG = null;   // {from, el, x, y, moved, over}
document.addEventListener("pointerdown", e => {
  const el = e.target.closest?.(".binedit [data-editbin]"); if (!el) return;
  BINDRAG = { from: +el.dataset.editbin, el, x: e.clientX, y: e.clientY, moved: false, over: null };
});
document.addEventListener("pointermove", e => {
  if (!BINDRAG) return;
  if (!BINDRAG.moved && Math.hypot(e.clientX - BINDRAG.x, e.clientY - BINDRAG.y) < 12) return;
  if (!BINDRAG.moved) { BINDRAG.moved = true; BINDRAG.el.style.opacity = ".5"; try { BINDRAG.el.setPointerCapture(e.pointerId); } catch { } }
  e.preventDefault();
  const over = document.elementFromPoint(e.clientX, e.clientY)?.closest(".binedit [data-editbin]") || null;
  if (BINDRAG.over && BINDRAG.over !== over) BINDRAG.over.style.borderColor = "";
  if (over && over !== BINDRAG.el) over.style.borderColor = "var(--accent)";
  BINDRAG.over = over;
}, { passive: false });
async function binDragEnd(e) {
  const d = BINDRAG; BINDRAG = null; if (!d || !d.moved) return;
  d.el.style.opacity = ""; if (d.over) d.over.style.borderColor = "";
  // the click that follows a drag must not open the editor
  const eat = x => { x.stopPropagation(); x.preventDefault(); };
  document.addEventListener("click", eat, { capture: true, once: true });
  setTimeout(() => document.removeEventListener("click", eat, { capture: true }), 400);
  setTimeout(() => d.el.releasePointerCapture?.(e.pointerId), 0);
  const to = d.over ? +d.over.dataset.editbin : 0;
  if (e.type === "pointerup" && to && swapBins(d.from, to)) {
    ST.name = $("#sname")?.value ?? ST.name; ST.sets = $("#ssets")?.value ?? ST.sets;
    await relabel(); render(true); toast(`Bins ${d.from} and ${to} swapped.`);
  }
}
document.addEventListener("pointerup", binDragEnd);
document.addEventListener("pointercancel", binDragEnd);

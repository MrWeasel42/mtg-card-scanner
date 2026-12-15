/* Card Sorter: the bin-rule editor (AND / OR / NOT, priority, lot size, new rule kinds), the run options on the start
   screen, the Collection page, the Systems check page, alerts (beeps), and the notification settings.
   Loaded after app.js and shares its globals ($, esc, api, S, ST, ACT, VIEWS, AFTER, go, render, toast ...). */
"use strict";

// --------------------------------------------------------------------------------------------- small helpers
const KIND_LABEL = { Anything: "Everything", Letters: "Alphabetical", Deck: "Deck list", ManaValue: "Mana value", Foil: "Finish",
  Released: "Release year", SetType: "Set type", Legal: "Format", Reserved: "Reserved List", Language: "Language", Copies: "Duplicates", List: "Card list",
  Overflow: "Overflow" };
const kindLabel = k => KIND_LABEL[k] || k;
const FINISH_LABEL = { nonfoil: "Non-foil", foil: "Foil", etched: "Etched foil" };
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const num = v => { const n = parseFloat(v); return isNaN(n) ? null : n; };
const blankRule = (kind = "Price") => ({ kind, name: "", min: null, max: null, colors: [], letters: "", rarities: [], sets: [], types: [],
  finishes: [], languages: [], setTypes: [], formats: [], dupeBy: "exact", deckList: "", exactPrinting: false, not: false, trump: false, limit: null, also: [], orGroups: [] });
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

// --------------------------------------------------------------------------------------------- the bin rule editor
// One rule = its own condition + any number of "and also" conditions + any number of "or" groups of conditions.
// Paths: "m" = the rule itself, "a:2" = third AND condition, "o:1:0" = first condition of the second OR group.
function editBin(b) {
  const o = ST.opts;
  const r = Object.assign(blankRule(), JSON.parse(JSON.stringify(ST.setup.rules[b - 1] || {})));
  r.also = r.also || []; r.orGroups = r.orGroups || [];
  const get = p => { const x = p.split(":"); return x[0] === "m" ? r : x[0] === "a" ? r.also[+x[1]] : r.orGroups[+x[1]][+x[2]]; };
  const allPaths = () => ["m", ...r.also.map((_, i) => "a:" + i), ...r.orGroups.flatMap((g, gi) => g.map((_, ci) => `o:${gi}:${ci}`))];
  const id = (p, f) => `c_${p.replace(/:/g, "_")}_${f}`;
  const tog = (p, field, list, label) => `<div class="toggles">${list.map(([v, n]) => `<button class="${(get(p)[field] || []).includes(v) ? "on" : ""}" data-t="${field}" data-v="${esc(v)}" data-path="${p}">${esc(n ?? label?.(v) ?? v)}</button>`).join("")}</div>`;
  const range = (p, lo, hi, unit, step = "") => `<div class="row"><div class="field grow"><h3>${lo}</h3><input id="${id(p, "min")}" class="input" inputmode="decimal" value="${get(p).min ?? ""}" data-kbd="num" placeholder="no minimum"></div>
      <div class="field grow"><h3>${hi}</h3><input id="${id(p, "max")}" class="input" inputmode="decimal" value="${get(p).max ?? ""}" data-kbd="num" placeholder="no maximum"></div></div>`;
  const listPick = p => Object.keys(o.lists || {}).length ? `<div class="row" style="margin-bottom:8px"><span class="muted small">Fill from a saved list:</span>${Object.keys(o.lists).map(n => `<button class="btn small" data-fill="${esc(n)}" data-path="${p}">${esc(n)}</button>`).join("")}</div>` : "";

  const body = p => {
    const c = get(p), k = c.kind;
    if (k === "Price") return range(p, "From $", "To $");
    if (k === "ManaValue") return range(p, "Mana value from", "Mana value to");
    if (k === "Released") return range(p, "Released from (year)", "Released to (year)");
    if (k === "Copies") return `<div class="toggles" style="margin-bottom:10px"><button class="${c.dupeBy !== "name" ? "on" : ""}" data-dupe="exact" data-path="${p}">Same printing</button><button class="${c.dupeBy === "name" ? "on" : ""}" data-dupe="name" data-path="${p}">Same card name (any printing)</button></div>
      <div class="row"><div class="field grow"><h3>This is copy number, from</h3><input id="${id(p, "min")}" class="input" inputmode="numeric" value="${c.min == null ? "" : c.min + 1}" data-kbd="num" placeholder="1"></div>
      <div class="field grow"><h3>to</h3><input id="${id(p, "max")}" class="input" inputmode="numeric" value="${c.max == null ? "" : c.max + 1}" data-kbd="num" placeholder="no limit"></div></div>
      <p class="muted small">Copy 1 is the first one this session sorts. "From 2" catches the second copy onward (a Duplicates bin); "to 1" is only first copies.</p>`;
    if (k === "Color") return tog(p, "colors", o.colors.map(([v, n]) => [v, n]));
    if (k === "Rarity") return tog(p, "rarities", o.rarities.map(v => [v, v === "special" ? "Special / bonus" : cap(v)]));
    if (k === "Type") return tog(p, "types", o.types.map(v => [v, v]));
    if (k === "Foil") return tog(p, "finishes", (o.finishes || []).map(v => [v, FINISH_LABEL[v] || v]));
    if (k === "SetType") return tog(p, "setTypes", (o.setTypes || []).map(v => [v, cap(v.replace(/_/g, " "))])) + `<p class="muted small">Needs the newer card catalog (Settings → software update).</p>`;
    if (k === "Legal") return tog(p, "formats", (o.formats || []).map(v => [v, cap(v)])) + `<p class="muted small">Legal in any of the formats picked. Needs the newer card catalog.</p>`;
    if (k === "Language") return `<div class="row" style="margin-bottom:8px"><button class="btn small" data-langs="nonen" data-path="${p}">All non-English</button><button class="btn small" data-langs="en" data-path="${p}">English only</button></div>`
      + tog(p, "languages", (o.languages || []).map(([v, n]) => [v, n])) + `<p class="muted small">The language of the printing the machine identified (it reads the language marker on the collector line). A Japanese showcase card printed in English packs is an English printing, so it counts as English.</p>`;
    if (k === "Reserved") return `<p class="muted">Cards on the Reserved List. Needs the newer card catalog.</p>`;
    if (k === "Letters") return `<div class="field"><h3>First letters</h3><input id="${id(p, "letters")}" class="input" value="${esc(c.letters)}" data-kbd placeholder="e.g. A-F, Q   (# = numbers)"></div>`;
    if (k === "Set") return `<div class="field"><h3>Sets</h3>${setPicker(id(p, "sets"), (c.sets || []).join(", "))}</div>`;
    if (k === "List") return `${listPick(p)}<div class="field"><h3>Card list (one name per line; quantities are ignored)</h3><textarea id="${id(p, "deck")}" class="input" rows="6" data-kbd placeholder="Lightning Bolt&#10;Sol Ring">${esc(c.deckList || "")}</textarea></div>
      <div class="row"><button class="btn small" data-savelist="${p}">★ Save this list…</button></div><p class="muted small">Takes any card whose name is on the list, as many copies as come.</p>`;
    if (k === "Deck") return `${listPick(p)}<div class="field"><h3>Deck list (paste from Moxfield, Arena, ManaBox…)</h3><textarea id="${id(p, "deck")}" class="input" rows="8" data-kbd placeholder="4 Lightning Bolt&#10;1 Sol Ring (CMM) 400">${esc(c.deckList || "")}</textarea></div>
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
      <div class="toggles" style="margin-bottom:14px">${kinds}</div>${body("m")}${adv}
      <div class="field" style="margin-top:12px"><h3>Name on the screen (optional)</h3><input id="rname" class="input" value="${esc(r.name)}" data-kbd placeholder="described from the rule"></div>
      <div class="row"><button class="btn primary big grow" data-b="save">Save bin ${b}</button><button class="btn big" data-b="clear">Clear this bin</button></div>`;
  };
  const read = () => {
    const v = f => $("#" + f)?.value;
    for (const p of allPaths()) {
      const c = get(p), k = c.kind;
      if (k === "Price" || k === "ManaValue" || k === "Released") { c.min = num(v(id(p, "min"))); c.max = num(v(id(p, "max"))); }
      if (k === "Copies") { const lo = num(v(id(p, "min"))), hi = num(v(id(p, "max"))); c.min = lo == null ? null : Math.max(0, lo - 1); c.max = hi == null ? null : Math.max(0, hi - 1); }
      if (k === "Letters") c.letters = v(id(p, "letters")) || "";
      if (k === "Set") c.sets = (v(id(p, "sets")) || "").split(/[ ,;/]+/).filter(Boolean).map(x => x.toUpperCase());
      if (k === "Deck" || k === "List") c.deckList = v(id(p, "deck")) ?? c.deckList;
    }
    r.name = v("rname") ?? r.name;
    const lim = parseInt(v("r_limit")); if ($("#r_limit")) r.limit = isNaN(lim) || lim < 1 ? null : lim;
  };
  openModal(); draw();
  $("#sheet").onclick = async e => {
    const t = e.target.closest("button"); if (!t) return;
    const d = t.dataset;
    if (d.k) { read(); r.kind = d.k; draw(); }
    else if (d.p) { read(); r.exactPrinting = d.p === "exact"; draw(); }
    else if (d.langs) { read(); get(d.path).languages = d.langs === "en" ? ["en"] : (o.languages || []).map(x => x[0]).filter(x => x !== "en"); draw(); }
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
      ST.setup = Object.assign({}, ST.setup, { rules: rl }); ST.src = "custom";
      closeModal(); await relabel(); render(true);
    } else if (d.b === "cancel") closeModal();
  };
  $("#sheet").onchange = e => {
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
      <textarea id="ro_watch" class="input" rows="3" data-kbd placeholder="Black Lotus&#10;Mana Crypt">${esc(st.watch || "")}</textarea></div></div>`;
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
  const fmts = [["ManaBox", "ManaBox"], ["Moxfield", "Moxfield"], ["Deckbox", "Deckbox"], ["TCGplayer", "TCGplayer list"]];
  return `<div class="row" style="margin-bottom:10px">
      <input id="cq" class="input grow" style="min-width:200px" placeholder="🔍 Name, set, tag or note" value="${esc(f.q || "")}" data-kbd>
      <select class="input" style="width:auto" data-cf="sort">${[["name", "Name"], ["price", "Price"], ["value", "Total value"], ["added", "Date added"], ["set", "Set"], ["qty", "Quantity"], ["rarity", "Rarity"]].map(([k, n]) => `<option value="${k}" ${f.sort === k ? "selected" : ""}>Sort: ${n}</option>`).join("")}</select>
      <button class="btn" data-act="col-dir">${f.dir === "desc" ? "↓ High to low" : "↑ Low to high"}</button>
      <button class="btn ${COL.showFilters || hasFilter ? "primary" : ""}" data-act="col-filters">⚙ Filters${hasFilter ? " •" : ""}</button></div>
    ${COL.showFilters ? `<div class="panel" style="margin-bottom:10px"><div class="filters">${sel("store", "Store", fx.stores)}${sel("location", "Location", fx.locations)}${sel("finish", "Finish", fx.finishes)}${sel("condition", "Condition", fx.conditions)}${sel("tag", "Tag", fx.tags)}${sel("set", "Set", fx.sets)}
        ${["rarity:Rarity:common,uncommon,rare,mythic", "color:Color:W,U,B,R,G,C,L"].map(s => { const [k, l, v] = s.split(":"); return sel(k, l, v.split(",")); }).join("")}
        <div class="field" style="margin:0"><h3>Type contains</h3><input class="input" data-cf="type" value="${esc(f.type || "")}" data-kbd placeholder="e.g. Creature"></div>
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
      <div class="row"><div class="field grow"><h3>Store (blank = leave)</h3><input id="be_store" class="input" list="dl_store" data-kbd>${dl("dl_store", fx.stores)}</div>
        <div class="field grow"><h3>Location (blank = leave)</h3><input id="be_loc" class="input" list="dl_loc" data-kbd>${dl("dl_loc", fx.locations)}</div></div>
      <div class="row"><div class="field grow"><h3>Set quantity to</h3><input id="be_qty" class="input" inputmode="numeric" data-kbd="num" placeholder="leave"></div>
        <div class="field grow"><h3>Set price to $</h3><input id="be_price" class="input" inputmode="decimal" data-kbd="num" placeholder="leave"></div>
        <div class="field grow"><h3>…or multiply prices by</h3><input id="be_factor" class="input" inputmode="decimal" data-kbd="num" placeholder="e.g. 0.9"></div></div>
      <div class="row"><div class="field grow"><h3>Add tags (comma separated)</h3><input id="be_add" class="input" data-kbd></div><div class="field grow"><h3>Remove tags</h3><input id="be_rem" class="input" data-kbd></div></div>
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
        <div class="row"><div class="field grow"><h3>Store</h3><input id="tc_store" class="input" list="dl_s" data-kbd value="${esc(def.defaultStore || "")}">${dl("dl_s", fx.stores)}</div>
          <div class="field grow"><h3>Location (box, shelf, binder)</h3><input id="tc_loc" class="input" list="dl_l" data-kbd value="${esc(def.defaultLocation || "")}">${dl("dl_l", fx.locations)}</div></div>
        <div class="field"><h3>Tags (comma separated)</h3><input id="tc_tags" class="input" data-kbd placeholder="e.g. bulk, trade-binder"></div>
        <div class="row"><button class="btn big primary grow" data-b="1">＋ Add to collection</button></div>`;
      $("#sheet").onclick = e => { const b = e.target.closest("[data-b]"); if (!b) return; const v = id => $("#" + id).value.trim(); closeModal(); res(b.dataset.b === "1" ? { store: v("tc_store"), location: v("tc_loc"), tags: v("tc_tags") } : null); };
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
  "sess-filter": () => { SLF.q = $("#sf_q").value; SLF.mode = $("#sf_mode").value; SLF.state = $("#sf_state").value; SLF.from = $("#sf_from").value; SLF.to = $("#sf_to").value; SL = null; render(true); },
  "sess-clear": () => { SLF = { q: "", mode: "", state: "", from: "", to: "" }; SL = null; render(true); },
  recheck: () => { CK = null; render(true); },
  "notify-test": async () => { toast("Sending a test message…", 8000); const r = await api("notify/test", {}); toast(r.ok ? "Test message sent." : "⚠ " + (r.error || "Failed"), 7000); return r; },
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
      <p class="muted small">Install the free ntfy app, subscribe to the same topic name, and stoppages show up as a push message on your phone. Anyone who knows the name can read them, so pick something hard to guess.</p>
      <h3>Email</h3>
      <div class="row"><input class="input grow" data-ns="notifyEmail" value="${esc(st.notifyEmail || "")}" placeholder="send to (your email)"><input class="input grow" data-ns="smtpHost" value="${esc(st.smtpHost || "")}" placeholder="SMTP server, e.g. smtp.gmail.com"></div>
      <div class="row" style="margin-top:8px"><input class="input" style="width:120px" data-ns="smtpPort" value="${esc(st.smtpPort || 587)}" inputmode="numeric" placeholder="port"><input class="input grow" data-ns="smtpUser" value="${esc(st.smtpUser || "")}" placeholder="SMTP user name"><input class="input grow" type="password" data-ns="smtpPassword" value="" placeholder="${st.smtpPasswordSet ? "password saved (type to change)" : "SMTP password / app password"}"></div>
      <div class="row" style="margin-top:10px"><div class="grow muted small">Gmail needs an "app password", not your normal one.</div><button class="btn" data-act="notify-test">Send a test message</button></div></div>
    <div class="panel"><h3>Collection defaults</h3><div class="row"><input class="input grow" data-ns="defaultStore" value="${esc(st.defaultStore || "")}" placeholder="default store name"><input class="input grow" data-ns="defaultLocation" value="${esc(st.defaultLocation || "")}" placeholder="default location (box / shelf)"></div>
      <p class="muted small" style="margin-bottom:0">Filled in when you add a session to the collection.</p></div>
    <div class="panel"><h3>Saved card lists</h3><p class="muted small" style="margin-top:0">Use them in a bin (rule "Card list") or as the watch list on the start screen.</p>
      ${Object.keys(lists).map(n => `<div class="row" style="margin-bottom:6px"><div class="grow"><b>${esc(n)}</b> <span class="muted small">${lists[n].split("\n").filter(x => x.trim()).length} lines</span></div><button class="btn small danger" data-act="list-del" data-arg="${esc(n)}">Delete</button></div>`).join("") || `<div class="muted small">None yet.</div>`}
      <div class="field" style="margin-top:10px"><h3>New list</h3><input id="nl_name" class="input" placeholder="name" data-kbd><textarea id="nl_text" class="input" rows="4" style="margin-top:6px" data-kbd placeholder="Black Lotus&#10;Mana Crypt"></textarea></div>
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
  } else if (del) {
    const box = del.closest(".setpick"); setSave(box, setCodes(box).filter(x => x !== del.dataset.setdel));
  } else if (!e.target.closest(".setpick")) document.querySelectorAll(".setdrop").forEach(d => d.hidden = true);
});
document.addEventListener("keydown", e => {
  const inp = e.target.closest?.("[data-setsearch]"); if (!inp || e.key !== "Enter") return;
  e.preventDefault();
  const first = inp.closest(".setpick").querySelector("[data-setpick]"); if (first) first.click();
});

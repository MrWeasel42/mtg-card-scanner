/* Game night (phone app): scanner, life counter, rules (search + on-phone AI answers), trade. */
"use strict";

// ------------------------------------------------------------------------------------------------ scanner
// The camera screen is native (fast OCR on the phone, works offline). It hands back the cards it read; here you check
// them and send them to the collection, a binder, the wishlist or a deck.
let SC = { list: [], dest: "collection", folder: "", box: "", deck: "", finish: "nonfoil", condition: "Near Mint" };
window.onNative = (ev, data) => {
  try { data = typeof data === "string" ? JSON.parse(data) : data; } catch { /* plain */ }
  if (ev === "scan") { scanResults(data); }
  else if (ev === "scanSettings") scanSettingsBack(data);
  else if (ev === "pc") pcAnswer(data);
  else if (ev === "insets") setInsets(data);
  else if (ev === "catalog" || ev === "rules") { if (route.v === "settings" || route.v === "home") redraw(); if (data?.message) toast(data.message, 4000); }
  else if (ev === "update") onUpdateEvent(data);
  else if (ev === "ask") { RU.answer = data; RU.asking = false; redraw(); }
  else if (ev === "back") {
    if ($("#updbox")) updBack();
    else if ($("#sheet")) sheetBack();
    else if ($(".peek")) cardPopClose();
    else if (route.v === "deck" && (DV.q || "").trim()) { DV.q = ""; DV.res = null; DV.board = DV.board === "commander" ? "main" : DV.board; redraw(); window.scrollTo(0, 0); }
    else if (["search", "dsearch"].includes(route.v) && SR.tab !== "sets" && (SR.filt || (SR.showRes && !SR.q.trim()))) searchBack();
    else if ($(".life")) { $(".life").remove(); LF.open = false; lifeSave(); go("life"); }
    else if (route.v === "home" || route.v === "login") NativeBridge.exit();
    else back();
  }
};
SC.opt = (() => { try { return { preferFoil: false, showValue: true, ignoreLow: false, showOwned: true, ...JSON.parse(localStorage.getItem("scanOpt") || "{}") }; } catch { return { preferFoil: false, showValue: true, ignoreLow: false, showOwned: true }; } })();
SC.target = null; SC.lang = "en";
/** Scanned cards that aren't added yet stay on this device, so a reload, or a phone closing the page to free memory, doesn't lose them. */
function scanKeep(whole) {
  if (!SC.back && Sync.user && Store.db) scanBack();
  if (!SC.back || (!whole && SC.list.length)) return;
  const s = SC.list.length ? JSON.stringify(Object.fromEntries(["list", "from", "dest", "folder", "box", "deck", "own"].map(k => [k, SC[k]]))) : "";
  if (s !== (Store.meta.scans || "")) Store.setMeta("scans", s);
}
function scanBack() {
  if (SC.back) return; SC.back = true;
  try { const s = JSON.parse(Store.meta.scans || "null"); if (s?.list?.length) Object.assign(SC, s, { list: [...SC.list, ...s.list.filter(x => x?.c?.id)] }); } catch (e) { console.warn("scans", e); }
}
document.addEventListener("visibilitychange", () => { if (document.hidden) scanKeep(true); });
try { Object.assign(SC, JSON.parse(localStorage.getItem("scanDefs") || "{}")); } catch { /* none */ }
const scanSaveDefs = () => { try { localStorage.setItem("scanDefs", JSON.stringify({ finish: SC.finish, condition: SC.condition, lang: SC.lang })); } catch { /* full */ } };
const scanSaveOpt = () => { try { localStorage.setItem("scanOpt", JSON.stringify(SC.opt)); } catch { /* full */ } };
/** Cards the camera read. They go to the scan list, or straight into one side of a trade when scanning from the trade. */
async function scanResults(cards) {
  const ids = (cards || []).map(c => c.id).filter(Boolean);
  const m = await Cards.getMany(ids);
  const t = SC.target; SC.target = null;
  if (t && t.startsWith("trade:")) {
    const side = +t.slice(6);
    for (const s of cards || []) { const c = m.get(s.id); if (c) tradePush(side, c, s.finish || (s.foil ? "foil" : "nonfoil"), s.sure === false, s.condition && s.condition !== "Near Mint" ? s.condition : undefined); if (c) ScanLog.end(s.log, { card: c, finish: s.finish, sure: s.sure }, "added"); }
    if (route.v !== "trade") go("trade"); else redraw();
    if (cards?.length) toast(`Added ${cards.length} to ${TR.names[side]}`);
    return;
  }
  for (const s of cards || []) { const c = m.get(s.id); if (!c) continue;
    const finish = s.finish || (s.foil ? "foil" : SC.opt.preferFoil && c.finishes?.includes("foil") ? "foil" : SC.finish);
    SC.list.unshift({ c, qty: 1, finish, condition: s.condition || SC.condition, lang: s.lang || SC.lang, sure: s.sure !== false, finSure: s.finSure ?? !!s.foil, ...(s.log ? { log: s.log } : {}) }); }
  if (route.v !== "scan") go("scan"); else redraw();
}
const scanTotal = () => SC.list.reduce((t, x) => { const p = x.proxy ? 0 : copyPrice(x.c, x.finish, x.condition, x.lang) || 0; return t + (SC.opt.ignoreLow && p < 1 ? 0 : p * x.qty); }, 0);
V.scan = arg => {
  if (arg && arg.startsWith("deck:") && !scanDeck()) { SC.dest = "deck"; SC.deck = arg.slice(5); }
  const n = SC.list.reduce((t, x) => t + x.qty, 0), box = SC.dest === "opened" && scanBox();
  return `<div class="camzone">${SC.opt.showValue ? `<div class="val">${money(scanTotal())}</div>` : ""}
      <div class="tools"><button class="ib" onclick="scanCommitSheet()" title="Add them to…">${icon("download")}</button><button class="ib" onclick="scanSettings()" title="Scan settings: finish, condition, language…">${icon("settings")}</button></div>
      ${CANSCAN ? `<button class="go" onclick="${scanTo() === "pc" ? "startPcScan()" : "startScan()"}">${icon("camera")}Scan</button>${scanPcCan() ? `<div class="seg scanto">${[["phone", "On this phone"], ["pc", "On my PC"]].map(([k, l]) => `<button class="${scanTo() === k ? "on" : ""}" onclick="scanToSet('${k}')">${l}</button>`).join("")}</div>` : ""}${scanTo() === "pc" ? `<div class="muted small scantip" id="scpc">${scanPcTip()}</div>` : ""}` : `<div class="muted" style="text-align:center;padding:0 30px">${WINAPP ? "Scan with your phone set to On my PC: the cards come in on this app's Scan page." : "Scanning needs a phone or tablet: open this site on your iPhone or iPad, or use the Schmidt TCG app on Android."}</div>`}
</div>
    <div class="scansheet"><div class="sbar"><div class="grow">${sugBox("scadd", "Search cards", "scanAddName")}</div><button class="ib" onclick="slabAdd()" title="Add a graded card (slab)">${icon("star")}</button><button class="ib" onclick="$('#scadd').focus()" title="Add a card by name">${icon("add")}</button></div>
      ${box ? `<div class="row" style="margin:12px 2px 4px;gap:10px"><button class="btn text grow" style="justify-content:flex-start;text-align:left;padding:0" onclick="go('opened','${box.id}')" title="Open its page">${icon("box", "s")} Scanning into: ${esc(box.data.name)}</button><button class="ib" onclick="SC.box='';SC.dest='collection';redraw()" title="Stop scanning into it">${icon("close")}</button></div>` : ""}
      ${!n ? `<div class="bigc"><img src="img/logo-card.png" alt="" style="height:96px;width:auto;opacity:.9;margin-bottom:8px"><b>0 cards scanned</b></div>`
        : `<div class="row" style="margin:8px 2px"><div class="grow muted">${n} card${n === 1 ? "" : "s"} scanned</div><button class="btn text danger" onclick="scanClear()">Clear</button><button class="btn tonal small" onclick="scanCommitSheet()">${icon("check", "s")} Add all</button></div>
          ${SC.list.map((x, i) => { const p = x.proxy ? null : copyPrice(x.c, x.finish, x.condition, x.lang); return `<div class="dline"><div class="art" style="background-image:url('${esc(artCrop(x.c.image))}')" onclick="scanPop(${i})">${p != null ? `<span class="badge p">${x.finish !== "nonfoil" ? `<span class="fbadge">F</span>` : ""}${moneyK(p)}</span>` : ""}</div>
            <div class="info" onclick="scanPop(${i})"><div class="n">${esc(x.c.name)}</div><div class="muted" style="margin-top:2px">${setIcon(x.c.setCode)} ${esc(x.c.setCode)} #${esc(x.c.number)} · ${COND_SHORT[x.condition] || ""}${x.lang !== "en" ? " · " + esc(x.lang.toUpperCase()) : ""}</div>
              ${x.sure ? "" : `<span class="tag gold" style="margin-top:4px">check printing</span>`}${x.proxy ? `<div style="margin-top:4px">${scanProxChip}</div>` : ""}${SC.opt.showOwned ? `<div style="margin-top:4px">${ownMark(x.c, x.finish)}</div>` : ""}</div>
            <div class="qc"><div class="q"><button class="ib" onclick="scanQty(${i},-1)" title="One less">${icon("remove")}</button><b>${x.qty}</b><button class="ib" onclick="scanQty(${i},1)" title="One more">${icon("add")}</button></div></div></div>`; }).join("")}`}
      <div style="height:30px"></div></div>`;
};
V.scan.after = () => { pcWatch(); if (WEBCAM) { camLeft(); ScanLog.watch(SC.list); } };
function scanQty(i, d) { const x = SC.list[i]; x.qty += d; if (x.qty <= 0) SC.list.splice(i, 1); redraw(); }
async function scanClear() { if (await confirmBox("Clear the scanned cards?", "They haven't been added anywhere yet.", "Clear")) { ScanLog.close(SC.list, "cleared"); SC.list = []; SC.from = ""; redraw(); } }
async function scanDef(k) {
  if (k === "finish") { const v = await pick("Finish for new scans", FINISHES, SC.finish); if (v) SC.finish = v; }
  if (k === "cond") { const v = await pick("Condition for new scans", CONDITIONS.map(c => [c, c]), SC.condition); if (v) SC.condition = v; }
  if (k === "lang") { const v = await pick("Language for new scans", LANGS.filter(l => l[0] !== "any"), SC.lang); if (v) SC.lang = v; }
  scanSaveDefs(); scanSettings();
}
function scanSettings() {
  const row = (k, l, sub = "") => `<div class="togrow" style="font-weight:500"><span>${l}${sub ? `<br><small>${sub}</small>` : ""}</span>${cb(SC.opt[k], `SC.opt.${k}=!SC.opt.${k};scanSaveOpt();this.classList.toggle('on')`)}</div>`;
  const def = (k, l, v) => `<div class="togrow" style="font-weight:500;cursor:pointer" onclick="scanDef('${k}')"><span>${l}</span><span class="muted">${esc(v)} ›</span></div>`;
  sheet(`<div class="shead" style="margin:-14px -18px 10px">Settings</div><div class="hd muted" style="font-size:18px">New scans</div>${def("finish", "Finish", FINISHES.find(f => f[0] === SC.finish)?.[1] || SC.finish)}${def("cond", "Condition", SC.condition)}${def("lang", "Language", (LANGS.find(l => l[0] === SC.lang)?.[1]) || SC.lang.toUpperCase())}
    <div class="hd muted" style="font-size:18px">Filters</div>${row("preferFoil", "Prefer foil if possible")}
    <div class="hd muted" style="font-size:18px">On screen</div>${row("showValue", "Display total value")}${row("ignoreLow", "Ignore low values (< $1)")}${row("showOwned", "Display copies in collection")}
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn primary" onclick="closeSheet();redraw()">Done</button></div>`);
}
async function scanAddName(name, picked) {
  const c0 = picked || await Cards.named(name); if (!c0) return toast("Card not found."); const c = await pickPrint(c0, name);
  addSheet(c, { noDest: true, addLabel: "Add to scans", done: (c2, st) => { SC.list.unshift({ c: c2, qty: st.qty, finish: st.finish, condition: SC.condition, lang: SC.lang, sure: true, finSure: true }); redraw(); } });
}
function startScan(target = null) {
  SC.target = target;
  if (WEBCAM) return camOpen(JSON.parse(scanSettingsOut()), (cards, set) => { scanSettingsBack(set); return scanResults(cards); });
  NativeBridge.scanStart(scanSettingsOut(!target && SC.dest !== "opened" ? scanTo() : ""));
}
/** The settings go along to the camera screen, where they can be changed while scanning, and come back with the cards. */
/** to: read on the "phone" or on the "pc"; "" = only the phone (into a trade or an opened box). */
const scanSettingsOut = (to = "") => JSON.stringify({ to, finish: SC.finish, condition: SC.condition, lang: SC.lang, preferFoil: SC.opt.preferFoil, showValue: SC.opt.showValue, ignoreLow: SC.opt.ignoreLow,
  finishes: FINISHES, conditions: CONDITIONS.map(c => [c, COND_SHORT[c]]), langs: LANGS.filter(l => l[0] !== "any") });
function scanSettingsBack(o) {
  if (!o || typeof o !== "object") return;
  for (const k of ["finish", "condition", "lang"]) if (o[k]) SC[k] = o[k];
  for (const k of ["preferFoil", "showValue", "ignoreLow"]) if (typeof o[k] === "boolean") SC.opt[k] = o[k];
  if (o.to) try { localStorage.setItem("scanTo", o.to); } catch { /* full */ }
  scanSaveDefs(); scanSaveOpt();
}
/* Scan with the phone's camera, review on the PC: the native screen sends each picture to the Windows app over the home network. */
const scanPcCan = () => PHONE && !!NativeBridge.openPcLink;
const scanTo = () => { try { return scanPcCan() && localStorage.getItem("scanTo") === "pc" ? "pc" : "phone"; } catch { return "phone"; } };
/** Is the PC there? Newer phone apps look for it while this page is open; older ones only on the camera screen. */
let PCL = null, pcTimer = 0, pcAsked = 0;
function scanPcTip() {
  if (!NativeBridge.pcCheck) return "Tap Scan to connect. In the PC app, turn on Settings → Phone link. Same Wi-Fi, and any VPN on the phone off.";
  const typed = NativeBridge.pcAddress(), change = `<br><button class="btn text small" onclick="pcType()" title="Only needed when the phone can't find the PC by itself">${typed ? "Change its address" : "Type its address"}</button>`;
  if (!PCL) return "Looking for your PC…";
  if (PCL.found) return `<b style="color:var(--teal3)">✓ Connected to ${esc(PCL.name)}</b><br>Tap Scan. You review the cards there, then put them in a deck or your collection.`;
  return `<b style="color:var(--gold,#fbbf24)">${typed ? `Can't reach the PC at ${esc(typed)}` : "PC not found"}</b><br>${PCL.vpn ? "Your phone's VPN may be blocking it: turn it off." : "In the PC app, turn on Settings → Phone link and sign in to the same account. Same Wi-Fi."}${change}`;
}
/** The Windows app saves its address to the account it's signed in to (table devices): the phone never needs it typed. */
async function pcLookUp() {
  if (!Sync.sb || !Sync.user || !NativeBridge.setPcKnown) return;
  try {
    const ask = Sync.sb.from("devices").select("address").eq("kind", "pc").eq("deleted", false).neq("address", "").order("updated_at", { ascending: false }).limit(3);
    const r = await Promise.race([ask, new Promise(ok => setTimeout(ok, 4000))]);
    if (r?.data) NativeBridge.setPcKnown(r.data.map(d => d.address).join(","));
  } catch { /* no signal: the last known address stays */ }
}
const pcOnPage = () => route.v === "scan" && scanTo() === "pc" && !!NativeBridge.pcCheck;
function pcWatch() {
  if (!pcOnPage() || pcTimer) return;
  if (!document.hidden && Date.now() - pcAsked > 20000) { pcAsked = Date.now(); pcLookUp().finally(() => NativeBridge.pcCheck()); }     // one question at a time
  pcTimer = setTimeout(() => { pcTimer = 0; pcWatch(); }, 4000);
}
function pcAnswer(d) { PCL = d; pcAsked = Date.now() - 17000; const el = $("#scpc"); if (el && pcOnPage()) el.innerHTML = scanPcTip(); }
async function pcType() {
  const v = await ask("PC address (blank: find it by itself)", NativeBridge.pcAddress(), "The PC app shows it in Settings → Phone link"); if (v == null) return;
  NativeBridge.setPcAddress(v); PCL = null; pcAsked = 0; clearTimeout(pcTimer); pcTimer = 0; redraw();
}
function scanToSet(k) { try { localStorage.setItem("scanTo", k); } catch { /* full */ } redraw(); }
function startPcScan() { if (NativeBridge.scanToPc) { SC.target = null; NativeBridge.scanStart(scanSettingsOut("pc")); } else NativeBridge.openPcLink(); }
/** Fix a scan: the count is of the printing and finish on screen, among your scans. */
async function scanFix(i, back = null) {
  const x = SC.list[i], rows = [x, ...SC.list.filter(y => y !== x && y.c.name === x.c.name)];
  addSheet(x.c, { noDest: true, addLabel: "Save", back, rows: rows.map(y => ({ x: y, c: y.c, qty: y.qty, finish: y.finish })), save: es => {
    const after = (y, n) => SC.list.splice(SC.list.indexOf(y) + 1, 0, n);
    for (const e of es.filter(e => !e.row && e.st.qty > 0)) { const to = { c: e.st.c, finish: e.st.finish, sure: true, finSure: true }; let left = e.st.qty, line = null;
      for (const { e: from, n } of e.from) { const y = from.row.x; left -= n; if (y.qty > n) { y.qty -= n; after(y, line = { ...y, ...to, qty: n }); } else { from.row.x = { ...y, qty: 0 }; line = Object.assign(y, to); } }
      if (line) line.qty += left; else after(SC.list.includes(x) ? x : SC.list[0], { ...x, ...to, qty: left }); }
    for (const e of es.filter(e => e.row)) { const y = e.row.x; if (!SC.list.includes(y)) { if (e.st.qty) SC.list.unshift({ ...y, qty: e.st.qty }); continue; }
      if (e.seen) y.sure = y.finSure = true; y.qty = e.st.qty; if (!y.qty) SC.list.splice(SC.list.indexOf(y), 1); }
    redraw(); } });
}
/** The scanner took it for another card: search for the right one, then its printing. One copy changes. */
function scanSwap(x, back = null) {
  cardFind({ title: `Not ${x.c.name}? Find the right card`, onPick: c => {
    const i = SC.list.indexOf(x); if (i < 0) return;
    const k = splitOne(SC.list, i), y = SC.list[k], has = c.finishes || [];
    Object.assign(y, { c, finish: !has.length || has.includes(y.finish) ? y.finish : has[0], sure: false }); redraw(); scanFix(k, back);      // its printing still has to be looked at
  } });
}
/** The pack or box scans go into, while it's still being filled. */
const scanBox = () => { const l = openedLog(SC.box); return l && !l.data.done ? l : null; };
function scanCommitSheet(st = { fresh: new Set(), again: false, more: false, cards: new Map() }) {       // st: the choices for a deck (scan_deck.js)
  if (!SC.list.length) return toast("Nothing scanned yet.");
  const all = SC.list.reduce((t, x) => t + x.qty, 0), px = scanProxN(), out = () => ["collection", "opened"].includes(SC.dest) ? px : 0, less = () => scanBasics().reduce((t, x) => t + x.qty, 0);
  const load = async () => { const dk = SC.dest === "deck" && scanDeck(); if (!dk || st.cards.has(dk.id)) return; st.cards.set(dk.id, null);
    const m = await Cards.getMany(deckCards(dk.id).map(c => c.card_id)).catch(() => new Map()); st.cards.set(dk.id, m); if (d.isConnected) show(); };
  const body = () => `<div class="shead" style="margin:-14px -18px 10px">Add ${all - less()} card${all - less() === 1 ? "" : "s"} to</div>
    <div class="tabbar tight" style="margin:0 -18px 14px">${[["collection", "Collection"], ["wishlist", "Wishlist"], ["deck", "Deck"], ["trade", "Trade"], ["opened", "Opened"]].map(([k, l]) => `<button class="${SC.dest === k ? "on" : ""}" data-d="${k}">${l}</button>`).join("")}</div>
    ${SC.dest === "deck" ? scanDeckHtml(st.cards.get(scanDeck()?.id), st)
      : ["collection", "opened"].includes(SC.dest) ? `${SC.dest === "opened" ? `<label class="f"><span>Came out of</span><select id="scb">${openedGoing().map(l => `<option value="${l.id}" ${SC.box === l.id ? "selected" : ""}>${esc(l.data.name)} · ${money(l.data.price)}</option>`).join("")}<option value="new" ${SC.box === "new" ? "selected" : ""}>＋ A pack or box I just opened…</option></select></label>` : ""}<label class="f"><span>Binder or box${SC.dest === "opened" ? " to keep them in" : ""}</span><select id="scf"><option value="">None (just the collection)</option>${folders().filter(f => !["wishlist", "deckfolder", "list"].includes(f.kind)).map(f => `<option value="${f.id}" ${SC.folder === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>`
      : SC.dest === "trade" ? `<div class="seg">${TR.names.map((nm, k) => `<button class="${TR.active === k ? "on" : ""}" data-side="${k}">${esc(nm)}</button>`).join("")}</div>` : `<p class="muted">They go on your wishlist.</p>`}
    ${px && SC.dest !== "deck" ? `<p class="muted small" id="scprox">${scanProxSay(px, SC.dest)}</p>` : ""}
    ${less() ? `<p class="small" style="margin:12px 0 0"><b>Adding ${all - out() - less()} of ${all} scanned card${all === 1 ? "" : "s"}</b> (minus ${basicsText(less())}). <span class="muted">Full art, foil and $1 or more basics are still added.</span></p>` : ""}
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn text" data-x="1">Cancel</button>${SC.dest === "deck" ? (w => `<button class="btn primary" data-go="1" ${w ? "disabled" : ""}>${w || `${icon("check")} ${scanOwn() ? "Add to collection and deck" : "Add to deck list"}`}</button>`)(scanDeckWait(st.cards.get(scanDeck()?.id))) : `<button class="btn primary" data-go="1">${icon("check")} ${less() ? all - out() > less() ? `Add ${all - out() - less()}` : px ? "Add" : "Done, nothing to add" : "Add"}</button>`}</div>`;
  const d = sheet(body(), e => {
    const t = e.target.closest("[data-d],[data-side],[data-x],[data-go],[data-own],[data-again],[data-all],[data-mine],[data-fresh],[data-fix],[data-swap],[data-ok],[data-okall]"); if (!t || t.disabled) return;
    scanDeckRead(st); SC.folder = $("#scf")?.value ?? SC.folder; SC.box = $("#scb")?.value ?? SC.box;
    if (t.dataset.x) return closeSheet();
    if (t.dataset.d) SC.dest = t.dataset.d; else if (t.dataset.side) TR.active = +t.dataset.side;
    else if (t.dataset.own) SC.own = { ...SC.own, [scanDeck()?.id || "new"]: !scanOwn() };
    else if (t.dataset.again) st.again = !st.again;
    else if (t.dataset.all) scanAllOwn(st.cards.get(scanDeck()?.id), st, t.dataset.all === "new");
    else if (t.dataset.mine) st.fresh.delete(SC.list[+t.dataset.mine]); else if (t.dataset.fresh) st.fresh.add(SC.list[+t.dataset.fresh]);
    else if (t.dataset.fix) return scanFix(+t.dataset.fix, () => scanCommitSheet(st));
    else if (t.dataset.swap) return scanSwap(SC.list[+t.dataset.swap], () => scanCommitSheet(st));
    else if (t.dataset.ok) SC.list[+t.dataset.ok].sure = true; else if (t.dataset.okall) scanUnsure().forEach(x => { x.sure = true; });
    else if (t.dataset.go) { closeSheet(); return SC.dest === "deck" ? scanDeckGo(st.cards.get(scanDeck()?.id), st) : scanCommit(); }
    show(); load();
  });
  const show = () => { const b = d.querySelector(".box"), y = b.scrollTop; st.more = !!$("#scmore")?.open; b.innerHTML = body(); b.scrollTop = y; };
  d.addEventListener("change", e => { const id = e.target.id, v = e.target.value; if (id === "scf") { SC.folder = v; SC.box = $("#scb")?.value ?? SC.box; return show(); } if (!["scd", "scfmt", "sccmd", "sccmd2"].includes(id)) return; scanDeckRead(st);
    if (id === "scd") { SC.deck = v; st.fresh.clear(); st.again = false; st.fmt = st.cmd = st.cmd2 = null; } else if (id === "scfmt") st.fmt = v; else if (id === "sccmd") { st.cmd = v; st.cmd2 = null; } else st.cmd2 = v;
    show(); load(); });
  load();
}
/** The scan list was just added somewhere. With nothing left to scan here (the cards came from the Windows app, or there's no
    camera), show where they went, with Back going to `up`; otherwise stay, for the next cards. Returns whether it left. */
function scanLeave(from, v, arg = null, up = "collection") {
  if (!from && CANSCAN) { redraw(); return false; }
  history_ = arg ? [{ v: up, arg: null }] : []; go(v, arg, false); return true;
}
/** The scans that won't go into the collection: normal basic lands (see offBasic). */
const scanBasics = () => ["collection", "opened"].includes(SC.dest) ? SC.list.filter(x => !x.proxy && skipBasic(x.c, { finish: x.finish, condition: x.condition || SC.condition, lang: x.lang, marks: x }, SC.folder)) : [];
async function scanCommit() {
  const from = SC.from, out = new Set(scanBasics()), px = scanProxN(), inColl = ["collection", "opened"].includes(SC.dest), list = SC.list.filter(x => !out.has(x) && !(x.proxy && inColl));
  const n = list.reduce((t, x) => t + x.qty, 0), less = [...out].reduce((t, x) => t + x.qty, 0), minus = less ? ` (minus ${basicsText(less)})` : "", went = px && inColl ? ` ${proxN(px)} went to My proxies.` : "";
  if (px && !n && inColl) { scanProxAdd(); scanSent(); toast(`Added ${proxN(px)} to My proxies.${less ? ` ${basicsText(less)} left out.` : ""}`); return scanLeave(from, "proxies"); }
  if (!n && less) { scanSent(); toast(`Nothing added: ${less === 1 ? "that was a normal basic land" : `those were all normal basic lands (${less})`}.`); return redraw(); }
  if (SC.dest === "opened") {
    if (!scanBox()) { const id = await openedForm(); if (!id) { SC.box = ""; return; } SC.box = id; }
    const id = SC.box;
    scanProxAdd(); for (const x of list) openedAdd(id, x.c, { qty: x.qty, finish: x.finish, condition: x.condition || SC.condition, folder_id: SC.folder || null, marks: x, lang: x.lang && x.lang !== "en" ? x.lang : "" });
    scanSent(); openedSplit(id); snapValue(); scanLeave(from, "opened", id); if (minus || went) toast(`Added ${n} card${n === 1 ? "" : "s"}${minus}.${went}`); return openedResult(id, n);
  }
  if (SC.dest === "trade") { const keep = SC.list.filter(x => x.proxy), put = SC.list.filter(x => !x.proxy); if (!put.length) return toast("These are all proxies, so there's nothing to trade."); for (const x of put) for (let k = 0; k < x.qty; k++) tradePush(TR.active, x.c, x.finish, false, x.condition); ScanLog.close(put); SC.list = keep; if (!keep.length) SC.from = ""; return go("trade"); }
  { const fid = SC.dest === "wishlist" ? wishFolder() : SC.folder || null;
    if (SC.dest === "collection") scanProxAdd();
    for (const x of list) addCopies(x.c, { qty: x.qty, finish: x.finish, condition: x.condition || SC.condition, folder_id: fid, marks: SC.dest === "wishlist" ? {} : x, lang: x.lang && x.lang !== "en" ? x.lang : "" });
    toast(`Added ${n} card${n === 1 ? "" : "s"}${fid ? " to " + folderName(fid) : ""}${minus}.${went}`); }
  if (SC.dest === "collection") scanSent(); else { ScanLog.close(SC.list); SC.list = []; SC.from = ""; }
  const fid = SC.dest === "wishlist" ? wishFolder() : SC.folder; scanLeave(from, fid ? "folder" : "collection", fid || null);
}
/** Tells the Windows app that session's cards are in the collection now (or not any more), so it doesn't add them again. */
function scanTell(from, added) { if (from) try { window.chrome?.webview?.postMessage({ scans: from, added }); } catch { /* not in the Windows app */ } }
/** The list went into the collection. */
function scanSent() { ScanLog.close(SC.list); SC.list = []; scanTell(SC.from, true); SC.from = ""; }

// ------------------------------------------------------------------------------------------------ rules
let RU = { q: "", hits: null, card: null, answer: null, asking: false, text: null };
function rulesText() {
  if (RU.text) return RU.text;
  const t = (PHONE && NativeBridge.rulesText ? NativeBridge.rulesText() : "") || RU.web || "";
  if (!t) { rulesLoadWeb(); return null; }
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
  const aiNote = ai === "available" ? "" : !PHONE ? "AI answers aren't available on this device: they need the Android app on a phone with Gemini Nano (Pixel 8 Pro or newer, recent Galaxy S). Rule search works the same."
    : ai === "unavailable" ? "AI answers aren't available on this phone: it doesn't have Gemini Nano (Pixel 8 Pro or newer, recent Galaxy S). Rule search works the same." : `AI answers: ${ai}`;
  return `<div class="row"><input class="grow" id="rq" placeholder="Ask or search: can I respond to cascade? / deathtouch trample / 702.85" value="${esc(RU.q)}"><button class="btn primary" onclick="rulesGo()">Go</button></div>
    <div class="row wrap small muted" style="margin:6px 0 10px">${sugBox("rcard", "…or a card's rulings: type its name", "rulesCard")}</div>
    ${!has ? `<div class="panel">${PHONE && !RU.webFailed ? `The rules aren't on this phone yet. <button class="btn small" onclick="NativeBridge.rulesDownload();toast('Downloading the rules…')">⇩ Download them</button>` : RU.webFailed ? "Couldn't load the rules: check your internet connection and open Rules again." : `<span class="spinner" style="width:14px;height:14px;border-width:2px"></span> Loading the rules…`}</div>` : ""}
    ${RU.asking ? `<div class="panel"><span class="spinner"></span> Thinking (on the phone)…</div>` : RU.answer ? `<div class="panel" style="border-color:var(--teal)"><h3 style="margin-top:0">🤖 Answer (Gemini Nano, on this phone)</h3><div class="ruletext">${esc(RU.answer.text || RU.answer.error || "")}</div>
      <p class="muted small" style="margin-bottom:0">AI can be wrong: the rules below are what it read. A judge has the final word.</p></div>` : ""}
    ${RU.card ? `<div class="panel"><h3 style="margin-top:0">${esc(RU.card.c.name)}</h3><div class="ruletext small">${mana(RU.card.c.oracleText)}</div>${RU.card.r.length ? RU.card.r.map(r => `<p class="small"><b>${esc(r.date)}</b> ${mana(r.text)}</p>`).join("") : `<p class="small muted">No rulings.</p>`}</div>` : ""}
    ${RU.hits ? (RU.hits.length ? RU.hits.map(r => `<div class="panel"><b>${esc(r.id)}</b><div class="ruletext small">${hl(r.text)}</div></div>`).join("") : `<div class="empty">No rules match.</div>`) : ""}
    ${has && aiNote ? `<p class="muted small">${esc(aiNote)}</p>` : ""}`;
};
V.rules.after = () => { $("#rq").addEventListener("keydown", e => { if (e.key === "Enter") rulesGo(); }); };
async function rulesCard(name, picked) { const c = picked || await Cards.named(name); if (c) { RU.card = { c, r: await Cards.rulings(c) }; redraw(); } }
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
const trCond = x => x.condition || "Near Mint";
/** What one copy counts for, in its condition: { p, est }. JustTCG is in dollars, so with Cardmarket prices a played card is always a share of the price. */
function trWorth(x) {
  const p = x.c.prices || {};
  if (TR.src === "cm") return condPrice(null, x.finish, trCond(x), x.finish !== "nonfoil" ? p.eur_foil ?? p.eur : p.eur ?? p.eur_foil);
  if (TR.src === "tcglow") return condPrice(x.c.id, "nonfoil", trCond(x), p.usd ?? p.usd_foil, x.c.lang);
  return condPrice(x.c.id, x.finish, trCond(x), Cards.price(x.c, x.finish), x.c.lang);
}
const trPrice = x => trWorth(x).p;
/** Your own copy's condition: what you give is what's in the collection. More than one: the Near Mint one, else the first. */
function ownCond(c, finish) {
  const xs = Store.byName(c.name).filter(i => i.card_id === c.id && (i.finish || "nonfoil") === finish && !isWant(i));
  return !xs.length || xs.some(i => !isPlayed(i)) ? "Near Mint" : xs[0].condition;
}
const trSide = i => TR.sides[i].reduce((t, x) => t + (trPrice(x) || 0) * x.qty, 0) + (+TR.cash[i] || 0);
function tradePush(side, c, finish = "nonfoil", check = false, condition = side === 0 ? ownCond(c, finish) : "Near Mint") {
  const same = TR.sides[side].find(x => x.c.id === c.id && x.finish === finish && trCond(x) === condition);
  if (same) same.qty++; else TR.sides[side].push({ c, qty: 1, finish, check, condition });
  tradeSave(); tradeFresh();
}
V.trade = () => {
  const a = trSide(0), b = trSide(1), diff = b - a;
  const missing = TR.sides.flat().filter(x => trPrice(x) == null).length;
  const col = i => `<div class="trcol">${TR.sides[i].map((x, k) => { const w = trWorth(x), p = w.p; return `<div class="trline" onclick="tradePop(${i},${k})"><div class="thumb" style="background-image:url('${esc(x.c.image)}')"></div>
      <div class="grow" style="min-width:0"><div class="n">${esc(x.c.name)}${x.finish !== "nonfoil" ? ` <span class="fbadge">F</span>` : ""}</div><div class="s">${setIcon(x.c.setCode)} ${esc(x.c.setCode)} #${esc(x.c.number)}${x.check ? ` <span class="warn">check</span>` : ""}</div>
        <div class="p"><button class="chip" style="float:left;padding:1px 9px;min-height:0" onclick="event.stopPropagation();tradeCond(${i},${k})" title="Condition: ${trCond(x)}. Click to change">${COND_SHORT[trCond(x)]}</button>${w.est ? `<span class="muted" title="${esc(condNote(x.c.id, x.finish, trCond(x), x.c.lang))}">est.</span> ` : ""}${x.qty} × ${trMoney(p)} = <b>${trMoney(p == null ? null : p * x.qty)}</b></div>${tradeOld(x) && (TF.failed || TF.tried.has(x.c.id)) ? `<div class="s" style="color:var(--gold)">${tradeAge(x)}</div>` : ""}</div></div>`; }).join("")}
      ${+TR.cash[i] ? `<div class="trline cash">${icon("cart", "s")} Cash: <b>${trMoney(+TR.cash[i])}</b></div>` : ""}
      ${!TR.sides[i].length && !+TR.cash[i] ? `<div class="muted" style="text-align:center;padding:30px 8px">No cards yet.<br>Search or scan below.</div>` : ""}</div>`;
  return `<div class="trade">${window.ftrDoor?.() ?? ""}
    <div class="trhead"><div>${esc(TR.names[0])}<span>${TR.sides[0].reduce((t, x) => t + x.qty, 0)} cards</span></div><div>${esc(TR.names[1])}<span>${TR.sides[1].reduce((t, x) => t + x.qty, 0)} cards</span></div></div>
    <div class="trcols">${col(0)}<div class="trdiv"></div>${col(1)}</div>
    <div class="trfoot">
      <div class="trside"><div class="row center" style="gap:8px"><button class="fab mini" style="margin:0" onclick="tradeSearch(0)" title="Add a card to ${esc(TR.names[0])}">${icon("add")}</button>${CANSCAN ? `<button class="fab mini" style="margin:0" onclick="startScan('trade:0')" title="Scan a card for ${esc(TR.names[0])}">${icon("camera")}</button>` : ""}</div><div class="tot">${trMoney(a)}</div></div>
      <div class="trmid"><button class="chip" onclick="tradeSource()" title="Which prices to use: TCGplayer or Cardmarket">${esc(TR.src === "cm" ? "EUR" : "USD")} ${icon("caret", "s")}</button>
        <div class="dv ${Math.abs(diff) < 0.005 ? "" : diff > 0 ? "good" : "bad"}">${Math.abs(diff) < 0.005 ? "=" : `${diff > 0 ? "▲" : "▼"} ${trMoney(Math.abs(diff))}`}</div>
        <button class="btn tonal small" onclick="tradeSource()" title="Which prices to use: TCGplayer or Cardmarket">${TR.src === "cm" ? "CARDMARKET" : "MARKET"}</button></div>
      <div class="trside"><div class="row center" style="gap:8px"><button class="fab mini" style="margin:0" onclick="tradeSearch(1)" title="Add a card to ${esc(TR.names[1])}">${icon("add")}</button>${CANSCAN ? `<button class="fab mini" style="margin:0" onclick="startScan('trade:1')" title="Scan a card for ${esc(TR.names[1])}">${icon("camera")}</button>` : ""}</div><div class="tot">${trMoney(b)}</div></div>
    </div>
    <div class="row" style="gap:14px;margin:10px 0"><label class="f grow" style="margin:0"><span>Cash you add</span><input inputmode="decimal" placeholder="0" value="${+TR.cash[0] || ""}" onchange="TR.cash[0]=parseFloat(this.value)||0;tradeSave();redraw()"></label>
      <label class="f grow" style="margin:0"><span>Cash they add</span><input inputmode="decimal" placeholder="0" value="${+TR.cash[1] || ""}" onchange="TR.cash[1]=parseFloat(this.value)||0;tradeSave();redraw()"></label></div>
    <div class="card-s" style="text-align:center"><div style="font-size:19px;font-weight:600" class="${Math.abs(diff) < 1 ? "good" : "warn"}">${Math.abs(diff) < 0.005 ? "Even trade" : diff > 0 ? `You come out ${trMoney(diff)} ahead` : `You're giving ${trMoney(-diff)} more`}</div>
      ${Math.abs(diff) >= 0.5 ? `<div class="muted" style="margin-top:4px">${diff > 0 ? "They'd need" : "You'd need"} ${trMoney(Math.abs(diff))} more (cards or cash) to make it even.</div>` : ""}
      ${missing ? `<div class="warn small" style="margin-top:6px">${missing} card${missing === 1 ? " has" : "s have"} no ${TR.src === "cm" ? "Cardmarket" : "TCGplayer"} price and count as 0.</div>` : ""}
      ${tradeCondNote()}<div id="trage">${tradeAgeNote()}</div>
      <div class="row" style="margin-top:14px;gap:10px"><button class="btn outline grow" onclick="tradeClear()">${icon("trash")} Clear</button><button class="btn primary grow" onclick="tradeDone()">${icon("check")} Do the trade</button></div></div>
    <div style="height:20px"></div></div>`;
};
V.trade.title = () => `Trade<span class="sub">${TR.src === "cm" ? "Cardmarket prices" : "TCGplayer prices"}</span>`;
V.trade.actions = () => `<button class="ib" onclick="go('friends')" title="Friends: look through what they have for trade">${icon("people")}</button><button class="ib" onclick="go('trades')" title="Trade history">${icon("history")}</button><button class="ib" onclick="tradeNames()" title="Change the two names">${icon("edit")}</button>`;
async function tradeSource() {
  const v = await pick("Price source", TR_SRC.map(([k, l]) => [k, l]), TR.src); if (!v) return;
  TR.src = v; tradeSave(); redraw();
}
/* Trades always use today's prices: whatever a card came from (the card database on the phone or PC, up to a week old, or a
   search from hours ago), its price is looked up on Scryfall when it goes into the trade, when the page opens, and again
   before the trade is done. Scryfall gets new prices about once a day. A price that couldn't be refreshed says how old it is. */
const TF = { run: null, failed: false, t: null, tried: new Map() };
const TRADE_FRESH = 36e5;                                                // an hour
const tradeOld = x => !(Date.now() - (x.c.at || 0) < TRADE_FRESH);
/** "price from Dec 28", "price from 3:10 PM" */
function tradeAge(x) {
  if (!x.c.at) return "price of unknown age";
  const d = new Date(x.c.at), today = d.toDateString() === new Date().toDateString();
  return "price from " + (today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" }));
}
/** Get today's price for every card in the trade that doesn't have it. False when some are still old. */
async function tradeFresh() {
  if (TF.run) { await TF.run; }                                          // cards may have been added since it started
  const need = () => TR.sides.flat().filter(x => tradeOld(x) && !(Date.now() - TF.tried.get(x.c.id) < TRADE_FRESH));
  if (!need().length) return !TR.sides.flat().some(tradeOld);
  return TF.run = TF.run || (async () => {
    clearTimeout(TF.t);
    try {
      const ids = need().map(x => x.c.id), got = await Cards.now(ids);
      for (const id of ids) if (!got.has(id)) TF.tried.set(id, Date.now());      // Scryfall doesn't have it: asking again won't help
      for (const x of TR.sides.flat()) { const c = got.get(x.c.id); if (c) x.c = { ...x.c, prices: c.prices, at: c.at }; }
      TF.failed = false; tradeSave();
    } catch { TF.failed = true; TF.t = setTimeout(() => { if (route.v === "trade") tradeFresh(); else TF.failed = false; }, Math.max(1e4, Cards._blocked - Date.now() + 500)); }
    TF.run = null;
    if (route.v === "trade" && !CPOP && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) redrawBehind(); else if (route.v === "trade") tradePaint();
    return !TR.sides.flat().some(tradeOld);
  })();
}
/** Said under the totals: are these today's prices? */
function tradeAgeNote() {
  const all = TR.sides.flat(); if (!all.length) return "";
  const old = all.filter(tradeOld);
  if (!old.length) return `<div class="muted small" style="margin-top:6px">Today's prices, checked at ${new Date(Math.min(...all.map(x => x.c.at))).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>`;
  if (!TF.failed && old.some(x => !(Date.now() - TF.tried.get(x.c.id) < TRADE_FRESH))) return `<div class="muted small" style="margin-top:6px">Getting today's prices…</div>`;
  return `<div class="warn small" style="margin-top:6px">${icon("warn", "s")} ${old.length} card${old.length === 1 ? " doesn't" : "s don't"} have today's price. ${TF.failed ? `Couldn't reach Scryfall. <button class="btn tonal small" onclick="tradeFresh()">Try again</button>` : "Scryfall has no newer one."}</div>`;
}
/** While you're typing the cash, only this part changes, so the box keeps what you typed. */
function tradePaint() { const o = $("#trage"); if (o) o.innerHTML = tradeAgeNote(); }
V.trade.after = () => { if (!TF.failed) tradeFresh(); };                  // after a failure the timer or the button asks again
/* Played cards in a trade: priced from what's already known (or a share of the market price) while you build it, then all of
   them are looked up together, one request for up to 20 cards, when you press the button or do the trade. */
const TRADE_COND_DAYS = 7;                                               // a price looked up this recently is good enough for a trade
const TC = { busy: false, failed: false };
const condDue = x => isPlayed({ condition: trCond(x) }) && (x.c.lang || "en") === "en" && !(Date.now() - Date.parse(Store.meta.condPrices?.[x.c.id]?.at) < TRADE_COND_DAYS * 864e5);
const tradeCondDue = () => TR.src === "cm" || !Sync.user || Store.meta.condOff ? [] : TR.sides.flat().filter(condDue);
/** False when some prices by condition should have been looked up but weren't. */
async function tradeCondLook() {
  const ids = [...new Set(tradeCondDue().map(x => x.c.id))]; if (!ids.length) return true;
  if (TC.busy) return false;
  TC.busy = true; if (route.v === "trade") redrawBehind();
  const r = await condAsk(ids, { days: TRADE_COND_DAYS, kind: "trade" });
  TC.busy = false; TC.failed = !r || !!tradeCondDue().length;
  if (route.v === "trade") redrawBehind();
  return !TC.failed;
}
function tradeCondNote() {
  const played = TR.sides.flat().filter(x => isPlayed({ condition: trCond(x) })); if (!played.length) return "";
  const due = new Set(tradeCondDue().map(x => x.c.id)).size, est = played.filter(x => trWorth(x).est).length;
  if (TC.busy) return `<div class="muted small" style="margin-top:6px">Looking up prices by condition…</div>`;
  if (due) return `<div class="small" style="margin-top:6px">${TC.failed ? `<span class="warn">Couldn't look up the played cards.</span> ` : ""}<button class="btn tonal small" onclick="tradeCondLook()" title="Looks up every played card in this trade together">${icon("search", "s")} Get prices for ${due} played card${due === 1 ? "" : "s"}</button></div>`;
  const at = Math.min(...played.filter(x => !trWorth(x).est).map(x => Date.parse(trWorth(x).at)));            // the oldest one
  return `<div class="muted small" style="margin-top:6px">${[isFinite(at) ? `Played cards: JustTCG prices from ${new Date(at).toLocaleDateString([], { month: "short", day: "numeric" })}.` : "", est ? `${est} played card${est === 1 ? " is" : "s are"} estimated from the market price.` : ""].filter(Boolean).join(" ")}</div>`;
}
async function tradeCond(side, k) {
  const x = TR.sides[side][k]; if (!x) return;
  const v = await pick("Condition", CONDITIONS.map(c => [c, c]), trCond(x)); if (!v) return;
  if (v !== trCond(x)) TR.sides[side][splitOne(TR.sides[side], k)].condition = v;      // one copy only
  tradeSave(); redraw();
}
/** Search sheet that stays open so you can add several cards in a row (the shared card picker). */
function tradeSearch(side) {
  TR.active = side;
  cardFind({ title: `Add to: ${TR.names[side]}`, keepOpen: true, price: c => trMoney(trPrice({ c, finish: "nonfoil" })),
    onPick: c => tradePush(side, c),
    more: (c, back) => addSheet(c, { back, noDest: true, condition: side === 0 ? ownCond(c, quickFinish(c)) : "Near Mint", addLabel: "Add to trade", done: (c2, st) => { for (let k = 0; k < st.qty; k++) tradePush(side, c2, st.finish, false, st.condition); redraw(); } }) });
}
async function tradeNames() {
  const a = await ask("Left side name", TR.names[0]); if (a == null) return; const b = await ask("Right side name", TR.names[1]); if (b == null) return;
  TR.names = [a || "You give", b || "You get"]; tradeSave(); redraw();
}
async function tradeClear() { if (await confirmBox("Clear this trade?", "Both sides and the cash are cleared.", "Clear")) { TR.sides = [[], []]; TR.cash = [0, 0]; tradeSave(); redraw(); } }
async function tradeDone() {
  if (!TR.sides[0].length && !TR.sides[1].length) return toast("Add some cards first.");
  const v = await pick("Do the trade", [["update", "Update my collection (remove what I give, add what I get)"], ["log", "Save it to the history, don't change my collection"], ["clear", "Just clear the trade"]], "");
  if (!v) return;
  if (v !== "clear") {                                                  // the prices that count are the ones right now
    const was = [trSide(0), trSide(1)], fresh = await tradeFresh(), looked = await tradeCondLook(), is = [trSide(0), trSide(1)];
    if (is.some((x, i) => Math.abs(x - was[i]) >= 0.01)) { redraw(); if (!(await confirmBox("The prices just changed", `With today's prices it's ${trMoney(is[0])} for ${trMoney(is[1])}. Before, it was ${trMoney(was[0])} for ${trMoney(was[1])}.`, "Do the trade"))) return; }
    if (!fresh) { const old = TR.sides.flat().filter(tradeOld); if (old.length && !(await confirmBox("Some prices are old", `${old.slice(0, 4).map(x => `${x.c.name}: ${tradeAge(x)}`).join(", ")}${old.length > 4 ? ` and ${old.length - 4} more` : ""}. Today's couldn't be looked up.`, "Trade anyway"))) return; }
    if (!looked && !(await confirmBox("Some prices are estimates", "The played cards couldn't be looked up, so they count as a share of the market price.", "Trade anyway"))) return;
    if (v === "log") tradeRecord();
  }
  if (v === "update") {
    const log = tradeRecord(TR.sides[0].map(tradeTake));
    for (const x of TR.sides[1]) { const worth = copyPrice(x.c, x.finish, trCond(x));      // always dollars, whatever prices the trade used
      addCopies(x.c, { qty: x.qty, finish: x.finish, condition: trCond(x), tags: ["traded"], acquired_at: localDay(), got: { acquired_how: "traded", acquired_ref: log.id, ...(worth != null ? { purchase_price: worth } : {}) } }); }
    snapValue();
    toast("Trade recorded in your collection.");
  }
  TR.sides = [[], []]; TR.cash = [0, 0]; tradeSave(); redraw();
}

/** Outside the Android app (iPhone, web): the rules come from the copy on the website (kept current by a weekly job). */
async function rulesLoadWeb() {
  if (RU.webLoading || RU.web || (PHONE && !RU.webFailed && NativeBridge.rulesText)) return;
  RU.webLoading = true;
  for (const u of ["rules/rules.txt", "https://raw.githubusercontent.com/MrWeasel42/mtg-card-scanner/main/app/rules/rules.txt"]) {
    try { const r = await fetch(u); if (r.ok) { const t = await r.text(); if (t.includes("100.1")) { RU.web = t; break; } } } catch { /* next */ }
  }
  RU.webLoading = false; if (!RU.web) RU.webFailed = true;
  if (route.v === "rules") redraw();
}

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
  if (!err) { const w = shareWaiting(), f = friendWaiting(); SH.id = null; FI.id = null; f ? go("friend", f, false) : w ? go("shared", w, false) : go("home", null, false); }      // a deck link was open: back to it
}

// ------------------------------------------------------------------------------------------------ home
V.home = () => {
  const coll = Store.rows("items").filter(i => !isWant(i));
  const cards = coll.reduce((t, i) => t + i.qty, 0), value = coll.reduce((t, i) => t + (i.price || 0) * i.qty, 0);
  const recent = [...coll].sort((a, b) => (b.created_at || b.updated_at || "").localeCompare(a.created_at || a.updated_at || "")).slice(0, 12);
  const decks = Store.rows("decks").sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || "")).slice(0, 8);
  const tiles = (PHONE ? [["scan", "camera", "Scan"], ["life", "heart", "Life"], ["rules", "gavel", "Rules"], ["trade", "swap", "Trade"]]
    : [["life", "heart", "Life"], ["rules", "gavel", "Rules"], ["trade", "swap", "Trade"], ["search", "search", "Search"]]).filter(t => !(WINAPP && t[0] === "life"));   // no life counter in the Windows app
  return `<div class="row" style="padding:14px 4px 6px"><img src="icon-512.png" alt="" style="width:40px;height:40px;border-radius:10px"><div class="grow" style="font-size:22px;font-weight:700">Schmidt TCG</div>
      <span class="sync" onclick="Sync.run()" style="color:var(--muted)">${Sync.busy ? `<span class="spinner" style="width:16px;height:16px;border-width:2px"></span>` : Sync.error ? syncBad() : ""}</span>
      <button class="ib" onclick="go('settings')" title="Settings">${icon("settings")}</button></div>
    <div class="card-s" onclick="go('collection')" style="cursor:pointer;display:flex;align-items:center;gap:16px"><div class="ico-c" style="background:var(--teal2);color:#cdeee8">${icon("inbox")}</div>
      <div class="grow">${Sync.partial() ? partialNote() : `<div class="muted small">Collection value</div><div style="font-size:30px;font-weight:700">${moneyK(value)}</div><div class="muted">${cards.toLocaleString()} cards · ${Store.rows("decks").length} decks</div>`}</div>${icon("chev")}</div>
    ${updateCard(true)}${alertsCard()}${friendHome()}
    ${PHONE && !Cards.offline() ? `<div class="card-s"><div style="font-weight:600;font-size:17px">Offline card data</div><p class="muted" style="margin:6px 0 12px">Download the card database (about 60 MB) so search, prices and scanning work with no signal at the LGS.</p><button class="btn primary" onclick="go('settings')">Set it up</button></div>` : ""}
    <div class="tiles">${tiles.map(([v, i, t]) => `<button class="tile" onclick="go('${v}')"><div class="ico-c">${icon(i)}</div>${t}</button>`).join("")}</div>
    ${decks.length ? `<div class="row" style="margin-top:8px"><div class="hd grow">Recent decks</div><button class="btn text" onclick="go('decks')">All</button></div><div class="hscroll">${decks.map(deckTile).join("")}</div>` : ""}
    ${badgeHome()}
    ${recent.length ? `<div class="row"><div class="hd grow">Recently added</div><button class="btn text" onclick="go('folder','all')">All</button></div><div class="hscroll">${recent.map(i => `<div class="gc" data-item="${i.id}" onclick="itemTap(this)" oncontextmenu="return itemHold(this,event)"><div class="img" style="background-image:url('${cardImg(i.card_id)}')"><span class="badge p" style="font-size:14px;height:26px">${moneyK(i.price)}</span></div></div>`).join("")}</div>` : ""}`;
};

// ------------------------------------------------------------------------------------------------ collection hub
const FOLDER_COLORS = { green: "#4caf50", blue: "#2196f3", black: "#5f5f5f", white: "#f5f5f5", red: "#f44336", land: "#795548", lands: "#795548", colorless: "#9e9e9e", "multi color": "#ffc107", multicolor: "#ffc107", multi: "#ffc107", gold: "#ffc107", artifacts: "#9e9e9e", wishlist: "#ab47bc", trade: "#26a69a" };
const PALETTE = ["#26a69a", "#ab47bc", "#ef6c00", "#5c6bc0", "#d4e157", "#ec407a", "#29b6f6", "#8d6e63", "#66bb6a", "#ffa726"];
function folderColor(f) {
  if (!f) return "#3d3d3d";
  if (f.color) return f.color;
  const k = f.name.trim().toLowerCase().replace(/\s+(box|binder|bcw box)$/, ""); if (FOLDER_COLORS[k]) return FOLDER_COLORS[k];
  let h = 0; for (const ch of f.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length];
}
/** Shown instead of totals while the library is still coming down from the cloud: a half-loaded count looks like lost cards. */
const partialNote = () => `<div class="row" style="gap:12px">${Sync.busy ? `<span class="spinner"></span>` : `<button class="btn tonal small" onclick="event.stopPropagation();Sync.run()">Try again</button>`}<span data-loading>${esc(Sync.partialText())}</span></div>`;
/** Graded cards you have (they're in the collection too; this is their own section). */
const isGraded = i => !!i.grade && !isWant(i);
const isWish = i => Store.get("folders", i.folder_id)?.kind === "wishlist";
/** Cards you want rather than have: on a wishlist or any other list. They don't count toward what you own. */
const isWant = i => ["wishlist", "list"].includes(Store.get("folders", i.folder_id)?.kind);
/** Tokens, emblems, dungeons…: kept in their own Tokens section, out of the collection's totals unless Settings says otherwise. */
const isToken = i => /\bToken\b|^Emblem|^Dungeon/.test(i.type_line || "");
const tokensWithCards = () => lsGet("tokensInColl", "") === "1";
const inColl = i => !isWant(i) && (tokensWithCards() || !isToken(i));
function folderStats() {
  const by = {};
  for (const i of Store.rows("items")) { const k = i.folder_id && Store.get("folders", i.folder_id) ? i.folder_id : ""; const e = by[k] || (by[k] = { n: 0, v: 0 }); e.n += i.qty; e.v += (i.price || 0) * i.qty; }
  return by;
}
const lsGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
let CH = { tab: "collection", q: "", sort: "custom", wheel: lsGet("wheel", "colorv"), center: lsGet("wheelCenter", "value") };
// the ring = how the collection breaks down; the middle = a headline number
const WHEELS = [["colorv", "Value by color"], ["color", "Cards by color"], ["rarity", "Cards by rarity"], ["type", "Cards by type"], ["set", "Value by set"]];
if (!WHEELS.some(w => w[0] === CH.wheel)) CH.wheel = "colorv";      // a choice saved before "Value by binder" was removed
const CENTERS = [["value", "Market value"], ["cards", "Number of cards"], ["change", "Today's change"], ["mover", "Biggest mover today"]];
const RAR_COL = { common: "#d0d0d0", uncommon: "#6fa7c8", rare: "#c9a85a", mythic: "#e0662d", special: "#a64ed8", bonus: "#c8202b" };
const TYPE_C = { Creature: "#ff6b63", Artifact: "#d0d0d0", Land: "#8d6e63", Instant: "#6b8cff", Sorcery: "#7bd14f", Enchantment: "#ffd75e", Planeswalker: "#b07cff", Battle: "#ff9f43", Other: "#888" };
const colorKey = i => { const c = (i.colors || "").replace(/[^WUBRG]/g, ""); return !c ? ((i.type_line || "").includes("Land") ? "L" : "C") : c.length > 1 ? "M" : c; };
const COLOR_NAMES = { W: ["White", "#f4efc0"], U: ["Blue", "#2196f3"], B: ["Black", "#5f5f5f"], R: ["Red", "#f44336"], G: ["Green", "#4caf50"], M: ["Multicolor", "#ffc107"], C: ["Colorless", "#9e9e9e"], L: ["Land", "#795548"] };
/** A card's change in today's price update. price_prev is what it was before today's first update. */
const dayMove = i => i.price_prev != null && i.price != null && i.price_at && Date.parse(i.price_at) >= new Date().setHours(0, 0, 0, 0) ? (i.price - i.price_prev) * i.qty : 0;
/** What the change is measured from: "today", or "since Dec 24" when the prices weren't checked on the days between. */
function moveSince() {
  const today = localDay(), prev = logs("value").map(l => l.day).filter(d => d < today).sort().pop();
  if (!prev || Date.parse(today) - Date.parse(prev) <= 864e5) return "today";
  return "since " + new Date(prev + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
/** Copies that share a price: same printing, finish and condition. */
const priceKey = i => i.card_id + "|" + (i.finish || "nonfoil") + "|" + (i.condition || "Near Mint") + (i.grade ? "|" + gradeKey(i.grade) : "");
/** Today's movers, one entry per printing and finish however many binders it's in, biggest first. Their moves add up to the total. */
function dayMovers(coll) {
  const m = new Map();
  for (const i of coll) { const mv = dayMove(i); if (!mv) continue;
    const k = priceKey(i), e = m.get(k) || m.set(k, { i, qty: 0, move: 0, lo: i.price_prev, hi: i.price_prev }).get(k);
    e.qty += i.qty; e.move += mv; e.lo = Math.min(e.lo, i.price_prev); e.hi = Math.max(e.hi, i.price_prev); }
  return [...m.values()].filter(e => Math.abs(e.move) >= 0.005).sort((a, b) => Math.abs(b.move) - Math.abs(a.move));
}
const moverWas = e => `${money(e.lo)}${e.hi - e.lo >= 0.005 ? ` to ${money(e.hi)}` : ""} → ${money(e.i.price)}`;
/** The cards behind the change: what went up, then what went down, each with its total. */
function moverLists(movers) {
  const row = e => `<div class="li" data-item="${e.i.id}" onclick="itemTap(this)"><div class="thumb" style="background-image:url('${cardImg(e.i.card_id)}')"></div><div class="grow"><div class="t1">${esc(e.i.name)}</div><div class="t2" style="white-space:normal">${setIcon(e.i.set_code)} ${esc((e.i.set_code || "").toUpperCase())}${e.i.finish && e.i.finish !== "nonfoil" ? ` · ${cap(e.i.finish)}` : ""}${isPlayed(e.i) ? ` · ${COND_SHORT[e.i.condition]}` : ""} · ${moverWas(e)}${e.qty > 1 ? ` · ${e.qty} copies` : ""}</div></div><div class="end ${e.move > 0 ? "good" : "bad"}">${e.move > 0 ? "+" : "−"}${money(Math.abs(e.move))}</div></div>`;
  const part = (key, title, xs) => { if (!xs.length) return ""; const n = CH[key] || 5, sum = xs.reduce((t, e) => t + e.move, 0);
    return `<div class="hd row" data-movers="${key}"><span class="grow">${title} <span class="muted small">${xs.length.toLocaleString()} card${xs.length === 1 ? "" : "s"}</span></span><span class="${sum > 0 ? "good" : "bad"}">${sum > 0 ? "+" : "−"}${money(Math.abs(sum))}</span></div>
      <div class="list">${xs.slice(0, n).map(row).join("")}</div>${xs.length > n ? `<div class="row center" style="justify-content:center;margin:-4px 0 6px"><button class="chip" onclick="CH.${key}=${n + 25};redraw()">Show more</button></div>` : ""}`; };
  const ups = movers.filter(e => e.move > 0), downs = movers.filter(e => e.move < 0), tot = xs => money(Math.abs(xs.reduce((t, e) => t + e.move, 0)));
  return (ups.length && downs.length ? `<div class="center" style="text-align:center;margin-top:8px"><span class="good">+${tot(ups)} up</span> <span class="muted">and</span> <span class="bad">−${tot(downs)} down</span></div>` : "") + part("ups", "Went up", ups) + part("downs", "Went down", downs);
}
function wheelParts(coll) {
  const add = (m, k, v, c, label) => { const e = m.get(k) || m.set(k, { v: 0, c, label }).get(k); e.v += v; };
  const m = new Map(), val = i => (i.price || 0) * i.qty;
  if (CH.wheel === "color" || CH.wheel === "colorv") for (const i of coll) { const k = colorKey(i); add(m, k, CH.wheel === "color" ? i.qty : val(i), COLOR_NAMES[k][1], COLOR_NAMES[k][0]); }
  else if (CH.wheel === "rarity") for (const i of coll) add(m, i.rarity || "other", i.qty, RAR_COL[i.rarity] || "#666", cap(i.rarity || "other"));
  else if (CH.wheel === "type") for (const i of coll) { const t = typeOf(i.type_line); add(m, t, i.qty, TYPE_C[t] || "#888", t); }
  else if (CH.wheel === "set") { const by = new Map(); for (const i of coll) by.set(i.set_code, (by.get(i.set_code) || 0) + val(i));
    const top = [...by.entries()].sort((a, b) => b[1] - a[1]); top.slice(0, 8).forEach(([k, v], n) => add(m, k, v, PALETTE[n % PALETTE.length], (k || "?").toUpperCase())); const rest = top.slice(8).reduce((t, x) => t + x[1], 0); if (rest) add(m, "_o", rest, "#555", "Other sets"); }
  return [...m.values()].sort((a, b) => b.v - a.v);
}
V.collection = () => {
  const by = folderStats(), lists = CH.tab === "lists";
  const kinds = lists ? ["wishlist", "list"] : ["binder", "box", "trade", "deckbox"];
  const mainWish = folders("wishlist")[0]?.id;
  let fs = folders().filter(f => kinds.includes(f.kind) && !(lists && f.id === mainWish));
  const coll = Store.rows("items").filter(inColl), cards = coll.reduce((t, i) => t + i.qty, 0), value = coll.reduce((t, i) => t + (i.price || 0) * i.qty, 0);
  const move = coll.reduce((t, i) => t + dayMove(i), 0), base = value - move;
  const sorter = { name: (a, b) => a.name.localeCompare(b.name), value: (a, b) => ((by[b.id] || {}).v || 0) - ((by[a.id] || {}).v || 0), cards: (a, b) => ((by[b.id] || {}).n || 0) - ((by[a.id] || {}).n || 0) }[CH.sort];
  if (sorter) fs = [...fs].sort(sorter);
  const parts = wheelParts(coll);
  const q = CH.q.toLowerCase(); fs = fs.filter(f => !q || f.name.toLowerCase().includes(q));
  const moveTxt = Math.abs(move) >= 0.005 ? `<span class="${move > 0 ? "good" : "bad"}" style="font-size:14px;font-weight:600">${move > 0 ? "+" : "−"}${moneyK(Math.abs(move))} (${move > 0 ? "+" : "−"}${base ? Math.abs(move / base * 100).toFixed(2) : "0"}%)</span>` : "";
  const card = (f, id, name, kind) => { const s = by[id] || { n: 0, v: 0 }, mv = Store.rows("items").filter(i => (i.folder_id || "") === id).reduce((t, i) => t + dayMove(i), 0);
    return `<div class="binder" style="--c:${f ? folderColor(f) : "#3d3d3d"}" onclick="go('folder','${id || "none"}')"><div class="grow"><div class="n">${esc(name)}</div><div class="c">${s.n.toLocaleString()} card${s.n === 1 ? "" : "s"}</div><div class="k">${icon(KIND_ICON[kind] || "inbox", "s")} ${KIND_LABEL[kind] || "Not in a binder"}</div></div>
      <div class="v">${moneyK(s.v)}${Math.abs(mv) >= 0.005 ? `<div class="${mv > 0 ? "good" : "bad"}" style="font-size:15px;font-weight:500">${mv > 0 ? "+" : "−"}${Math.abs(mv).toFixed(2)}</div>` : ""}</div></div>`; };
  const wantMovers = CH.center === "mover" || CH.center === "change", movers = wantMovers ? dayMovers(coll) : [];
  const pct = base ? ` (${move >= 0 ? "+" : "−"}${Math.abs(move / base * 100).toFixed(2)}%)` : "", sign = v => (v >= 0 ? "+" : "−") + moneyK(Math.abs(v));
  const top = movers[0];
  const mid = CH.center === "cards" ? `<b>${cards.toLocaleString()}</b><span>cards · ${new Set(coll.map(i => i.name)).size.toLocaleString()} unique</span><span class="muted" style="font-size:13px">${moneyK(value)}</span>`
    : CH.center === "change" ? `<b class="${move >= 0 ? "good" : "bad"}" style="font-size:26px">${sign(move)}</b><span>${Math.abs(move) >= 0.005 ? `${pct.trim()} ${moveSince()}` : "No change yet today"}</span><span class="muted" style="font-size:13px">${moneyK(value)}</span>`
    : CH.center === "mover" ? (top ? `<span style="font-size:13px;max-width:150px;text-align:center;line-height:1.2">${esc(top.i.name)}</span><b class="${top.move > 0 ? "good" : "bad"}" style="font-size:24px">${sign(top.move)}</b><span class="muted" style="font-size:13px">${moverWas(top)}</span>` : `<span class="muted">No price moves yet</span>`)
    : `${moveTxt}<b>${moneyK(value)}</b><span>${cards.toLocaleString()} cards</span>`;
  if (Sync.partial()) return `<div class="empty">${partialNote().replace('class="row"', 'class="row center"')}<p class="small">Your binders and totals show up here once every card has arrived.</p></div>`;
  return `<div style="position:relative">${donut(parts, mid)}<button class="ib" onclick="collCenter()" title="What's in the middle" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:150px;height:150px;border-radius:75px;opacity:0"></button></div>
    <div class="row center" style="justify-content:center;margin:-4px 0 6px;gap:8px"><button class="chip" onclick="collWheel()" title="What the ring shows">${icon("chart", "s")} ${esc(WHEELS.find(w => w[0] === CH.wheel)[1])}</button><button class="chip" onclick="collCenter()" title="What the middle of the ring shows">${icon("info", "s")} ${esc(CENTERS.find(w => w[0] === CH.center)[1])}</button></div>
    ${legend(parts.slice(0, 10).map(p => ({ ...p, v: CH.wheel === "color" || CH.wheel === "rarity" || CH.wheel === "type" ? p.v.toLocaleString() : moneyK(p.v) })))}
    ${wantMovers ? moverLists(movers) : ""}
    ${!lists && coll.length ? valueChart() : ""}
    ${WINAPP && !lists ? badgeHome() : ""}
    <div class="tabbar"><button class="${!lists ? "on" : ""}" onclick="CH.tab='collection';redraw()">${icon("inbox")} Collection</button><button class="${lists ? "on" : ""}" onclick="CH.tab='lists';redraw()">${icon("wish")} Lists</button></div>
    ${!lists ? `<button class="allbtn" onclick="go('folder','all')">${icon("inbox")} View entire collection</button>${slabButton()}${tradeButton()}<button class="allbtn" onclick="go('opened')">${icon("box")} Opened packs and boxes</button>${(() => { const tk = Store.rows("items").filter(i => isToken(i) && !isWish(i)); return tk.length || !tokensWithCards() ? `<button class="allbtn" onclick="go('folder','tokens')">${icon("copy")} Tokens <span class="muted" style="margin-left:6px">${tk.reduce((t, i) => t + i.qty, 0).toLocaleString()}</span></button>` : ""; })()}` : `<button class="allbtn" onclick="go('folder',wishFolder())">${icon("wish")} Wishlist</button>`}
    <div class="searchbar" style="margin-bottom:14px">${icon("search")}<input id="chq" placeholder="Search ${lists ? "lists" : "binders"}" value="${esc(CH.q)}" autocomplete="off"></div>
    ${fs.map(f => card(f, f.id, f.name, f.kind)).join("")}${!lists && by[""] && !q ? card(null, "", "Not in a binder", "") : ""}
    ${!fs.length && !(by[""] && !lists) ? `<div class="empty">${icon(lists ? "wish" : "inbox")}${lists ? "Your wishlist is above. Make other lists (want lists, cube, gifts…) with the button below." : "No binders yet. Scan, search or import cards, or make a binder below."}</div>` : ""}
    <div style="height:90px"></div>
    <div class="fabs"><button class="fab mini" onclick="collSort()" title="Sort binders and boxes">${icon("sort")}</button><button class="fab" onclick="newFolder('${lists ? "wishlist" : "binder"}')" title="${lists ? "New wishlist or list" : "New binder or box"}">${icon("newfolder")}</button></div>`;
};
async function collWheel() { const v = await pick("Ring shows", WHEELS, CH.wheel); if (v) { CH.wheel = v; try { localStorage.setItem("wheel", v); } catch { /* */ } redraw(); } }
async function collCenter() { const v = await pick("Middle shows", CENTERS, CH.center); if (v) { CH.center = v; try { localStorage.setItem("wheelCenter", v); } catch { /* */ } redraw(); } }
/** The line with its new price. Several updates in one day keep the price the day started with, and copies of the same
    printing all measure from the same old price (a copy imported later can carry an older or different one). */
function reprice(i, p, was) {
  const now = new Date(), today = i.price_at && Date.parse(i.price_at) >= new Date().setHours(0, 0, 0, 0);
  return { ...i, price_prev: today && i.price_prev != null ? i.price_prev : was ?? i.price ?? p, price: p, price_at: now.toISOString() };
}
/** card|finish|condition -> the old price to measure from: the one on the copy whose price was updated last, or today's starting price. */
function oldPrices(items) {
  const last = new Map(), day = new Date().setHours(0, 0, 0, 0);
  for (const i of items) if (i.price_at && i.price != null) { const k = priceKey(i), at = Date.parse(i.price_at), e = last.get(k);
    if (!e || at > e.at) last.set(k, { at, p: at >= day && i.price_prev != null ? i.price_prev : i.price }); }
  return last;
}
const COND_DAYS = 28;                                                    // every played card is looked up again at least this often
/** Ask the server for prices by condition. It answers from what it already has, and sends JustTCG only what's older than
    `days`, 20 cards to a request. Returns false when it couldn't be asked. */
async function condAsk(ids, { days = COND_DAYS, kind = "monthly" } = {}) {
  if (!Sync.user || Store.meta.condOff || !ids.length || navigator.onLine === false) return false;
  try {
    const { data, error } = await Sync.sb.functions.invoke("condition-prices", { body: { ids, days, kind, fill: condIds() } });
    if (data?.off) { Store.setMeta("condOff", true); return data; }        // the JustTCG key is for the owner's account only: everyone else gets estimates
    if (error || !data?.rows) throw new Error(error?.message || data?.error || "no answer");
    Store.setMeta("condPrices", { ...(Store.meta.condPrices || {}), ...data.rows });
    if (data.error) console.warn("condition prices", data.error);
    return data;
  } catch (e) { console.warn("condition prices", e); return false; }
}
/** The printings of every card in the library that isn't Near Mint, the most valuable first. */
const condIds = () => [...new Set(Store.rows("items").filter(i => isPlayed(i) && !i.grade && i.card_id && (i.lang || "en") === "en").sort((a, b) => (b.price || 0) - (a.price || 0)).map(i => i.card_id))];
/** Once a day, all the played cards in one go: ones marked since yesterday and ones not checked for COND_DAYS. True when there may be news. */
async function condRefresh() {
  const today = localDay(); if (!Sync.user || Sync.partial() || Store.meta.condDay === today) return false;
  const ids = condIds();
  if (ids.length && !Store.meta.condOff && !await condAsk(ids)) return false;
  Store.setMeta("condDay", today); return ids.length > 0;
}
/** Once a day: refresh every collection line's price from the card data, keeping the old price for "today's movers". */
async function refreshPrices(force = false) {
  const today = localDay();                                            // your day, not London's: that one starts at 7 PM Eastern
  if (refreshPrices.busy) return;
  if (!force && Store.meta.priceDay === today && Store.meta.condDay === today) return;
  if (!Cards.offline() && navigator.onLine === false) return;
  refreshPrices.busy = true;
  try {
    const had = Store.meta.condPrices || {}, news = await condRefresh(), done = !force && Store.meta.priceDay === today;
    gradedRefresh();                                                     // slabs: their own prices, on their own schedule
    if (done && !news) return;
    // Played cards first: a big collection takes minutes to go through, and the ones JustTCG priced don't need to wait for it
    const items = Store.rows("items").filter(i => !done || isPlayed(i)).sort((a, b) => isPlayed(b) - isPlayed(a)); const ids = [...new Set(items.map(i => i.card_id).filter(Boolean))];
    let changed = 0, missed = false; const was = oldPrices(items);
    const put = (i, p) => {
      if (p == null || i.price === p) return;
      // A played copy only "moved" when one JustTCG price replaced another: going from the market price or an estimate to a real one isn't a move
      const moved = !isPlayed(i) || had[i.card_id]?.p?.[i.finish || "nonfoil"]?.[COND_SHORT[i.condition]]?.[0] === i.price;
      Store.save("items", moved ? reprice(i, p, was.get(priceKey(i))?.p) : { ...i, price: p, price_prev: null, price_at: null }); changed++; };
    const show = () => { if (changed && ["collection", "folder", "home"].includes(route.v) && !$("#sheet")) redraw(); };
    for (const i of items) { if (!isPlayed(i)) break; if (i.grade) continue; const q = condPrice(i.card_id, i.finish, i.condition, null, i.lang); if (!q.est) put(i, q.p); }
    show();
    for (let k = 0; k < ids.length; k += 750) {
      const m = await Cards.getMany(ids.slice(k, k + 750), { today: true }); ibKeep(m); if (m.failed.length) missed = true;
      for (const row of items) { const c = m.get(row.card_id), i = c && Store.get("items", row.id); if (i) put(i, linePrice(i, c)); }   // the line as it is now: it may have changed while the prices loaded
    }
    if (!missed) Store.setMeta("priceDay", today);                     // some couldn't be looked up: try again next time
    snapValue(); checkAlerts();
    show();
  } catch (e) { console.warn("prices", e); } finally { refreshPrices.busy = false; }
}
V.collection.title = () => "Collection";
V.collection.actions = () => `<button class="ib" onclick="collMenu()" title="Collection options: import, export, labels…">${icon("more")}</button>`;
V.collection.after = () => { const i = $("#chq"); if (i) { let t; i.oninput = () => { clearTimeout(t); t = setTimeout(() => { CH.q = i.value; redraw(); }, 200); }; } };
async function collSort() { const v = await pick("Sort binders", [["custom", "Custom"], ["name", "Name"], ["value", "Value"], ["cards", "Number of cards"]], CH.sort); if (v) { CH.sort = v; redraw(); } }
async function collMenu() {
  const k = await menu("", [["imp", "upload", "Import / export"], ["deck", "decks", "Add a deck's cards"], ["new", "newfolder", "New binder, box or list"], ["ext", "swap", "Extras to sell or trade"], ["open", "box", "Opened packs and boxes"], ["pk", "box", "Packs & lots"], ["lbl", "box", "Print labels for binders and boxes"], ["set", "settings", "Settings"]]);
  if (k === "deck") deckAddPick(); else if (k === "ext") go("extras"); else if (k === "open") go("opened"); else if (k === "pk") go("packs"); else if (k === "lbl") go("label", "all"); else if (k === "imp") go("import"); else if (k === "new") newFolder(); else if (k === "set") go("settings");
}
async function newFolder(kind = "binder") {
  let pockets = 9, name = "", layout = "hand", set = ""; const paged = () => ["binder", "trade"].includes(kind);
  const body = () => `<div class="shead" style="margin:-14px -18px 14px">New</div><label class="f"><span>Name</span><input id="nf_n" placeholder="e.g. Trade binder, Box 3, Wishlist" value="${esc(name)}"></label>
    <div class="chips">${["binder", "box", "trade", "wishlist", "list", "deckfolder"].map(k => `<button class="chip ${kind === k ? "on" : ""}" data-k="${k}">${icon(KIND_ICON[k], "s")} ${KIND_LABEL[k]}</button>`).join("")}</div>
    ${paged() ? `<div class="hd">Binder pages</div><div class="chips">${POCKETS.map(([n, l]) => `<button class="chip ${pockets === +n ? "on" : ""}" data-p="${n}">${l}</button>`).join("")}</div>${pockets ? `<div class="hd" style="margin-top:16px">What it's for</div>${bkKinds(layout, set)}` : ""}` : ""}
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn text" data-a="x">Cancel</button><button class="btn primary" data-a="ok">Create</button></div>`;
  const d = sheet(body(), async e => {
    const t = e.target.closest("button"); if (!t) return; name = $("#nf_n").value; set = $("#bl_set")?.value ?? set; const draw = () => { d.querySelector(".box").innerHTML = body(); };
    if (t.dataset.a === "x") return closeSheet();
    if (t.dataset.a === "ok") {
      const n = name.trim(), pages = paged() && pockets; if (!n) return toast("Give it a name first."); const code = pages && layout === "set" ? bkSetRead(set) : null; if (code === "") return toast("Which set? Type its code, like LTR, or its name.");
      closeSheet(); const f = Store.save("folders", { name: n, kind, pockets: pages || null, ...(pages ? { page_opts: { layout, ...(code ? { set: code } : {}), sort: "set", dir: "asc" } } : {}) }); return go(kind === "deckfolder" ? "deckfolder" : "folder", f.id); }
    if (t.dataset.k) kind = t.dataset.k; if (t.dataset.p) pockets = +t.dataset.p; if (t.dataset.l) layout = t.dataset.l; draw();
    if (layout === "set" && !SETS_LIST) { SETS_LIST = await Cards.sets().catch(() => null); if (SETS_LIST && document.body.contains(d) && document.activeElement?.id !== "bl_set") { name = $("#nf_n").value; draw(); } }
  });
  setTimeout(() => $("#nf_n")?.focus(), 50);
}

// ------------------------------------------------------------------------------------------------ All collection / one binder: card grid
const IB_SORTS = [["created", "Date added"], ["acquired", "Date I got it"], ["edited", "Edit date"], ["printed", "Date printed"], ["name", "Name"], ["color", "Color"], ["number", "Number"], ["price", "Price"], ["purchase", "Purchase price"], ["value", "Total value"], ["qty", "Quantity"], ["mv", "Mana value"], ["set", "Set"], ["rarity", "Rarity"], ["change", "Today's change"]];
const COLOR_ORDER = { W: 0, U: 1, B: 2, R: 3, G: 4, M: 5, C: 6, L: 7 };
const IB_GROUPS = [["none", "No group"], ["binder", "Binder"], ["set", "Set"], ["color", "Color"], ["rarity", "Rarity"], ["type", "Type"], ["finish", "Finish"], ["grade", "Grade"], ["how", "How I got it"]];
const RANKR = { common: 0, uncommon: 1, rare: 2, mythic: 3, special: 4, bonus: 5 };
const F_MARKS = [...MARKS, ["grade", "Graded"]];
const IF_DEFAULT = () => ({ cond: [], finish: [], marks: [], how: [], lang: [], folder: [], tags: "", cmode: ">=", colors: [], type: "", rarity: [], pmin: "", pmax: "", mvmin: "", mvmax: "", set: "" });
let IB = { key: null, q: "", sort: "price", dir: "desc", group: "none", mode: "grid", f: IF_DEFAULT(), fs: null, limit: 150, all: false, loading: 0, failed: 0, fresh: [] };
/** The card data behind collection lines (for the search-style filters and "date printed"), loaded in the background. */
const IBC = new Map();
async function ibLoadCards(items) {
  if (ibLoadCards.busy) return; ibLoadCards.busy = true;
  const show = () => { if (route.v === "folder") redrawBehind(); };
  try {
    let lost = 0;
    for (const s of ibInSets()) { const r = await Cards.search(`s:${s}`, { limit: 3000 }).catch(() => null); if (r) INSET.set(s, new Set(r.map(c => c.name))); else lost = items.length; }
    let need = [...new Set(items.map(i => i.card_id).filter(id => id && !IBC.has(id)))];
    IB.loading = need.length; IB.failed = lost;
    if (Cards.keeps()) {                                                            // looked up in the last week: kept on the device
      const kept = await Store.cacheGetMany(need.map(id => "cd:" + id)), old = Date.now() - 7 * 864e5;
      for (const [k, v] of kept) if (v.t > old) IBC.set(k.slice(3), v.c);
      need = need.filter(id => !IBC.has(id)); IB.loading = need.length; if (kept.size && need.length) show();
    }
    for (let k = 0; k < need.length; k += 300) {
      const part = need.slice(k, k + 300), m = await Cards.getMany(part), bad = new Set(m.failed); ibKeep(m);
      for (const id of part) if (!m.has(id) && !bad.has(id)) IBC.set(id, null);        // Scryfall doesn't know this one
      if (bad.size) { IB.failed = need.length - k - part.length + bad.size; break; }
      IB.loading = Math.max(0, need.length - k - 300); if (IB.loading) show();
    }
  } catch (e) { console.warn("card details", e); IB.failed = IB.loading; }
  finally { ibLoadCards.busy = false; IB.loading = 0; show(); }
}
/** Keep what the filters look at, in memory and on the device, so filtering the collection is instant next time. */
const IB_KEEP = ["name", "typeLine", "oracleText", "manaCost", "manaValue", "power", "toughness", "loyalty", "prices", "setCode", "rarity", "colors", "colorIdentity", "legal", "banned", "lang", "layout", "gameChanger", "reserved", "imageBack", "finishes", "released", "artist", "promo", "edhrecRank"];
function ibKeep(m) {
  const out = [];
  for (const [id, c] of m) { const s = {}; for (const k of IB_KEEP) s[k] = c[k]; IBC.set(id, s); out.push(["cd:" + id, { t: Date.now(), c: s }]); }
  if (out.length && Cards.keeps()) Store.cacheSetMany(out);
}
/** "Reprint" set filters need to know which cards were in that set. */
const ibInSets = () => [...ibQuery().matchAll(/(?:^|\s)-?in:(\S+)/g)].map(m => m[1].toLowerCase()).filter(s => !INSET.has(s));
/** Can this line match the color filter at all? Its own colors rule most of a big collection out before any lookup
    (a card's color identity always includes its colors). */
function ibColorsFit(i) {
  const F = IB.fs; if (!F?.colors.length || F.cmode === ">=" || !i.colors) return true;
  return [...i.colors.replace(/[^WUBRG]/g, "")].every(c => F.colors.includes(c));
}
const ibQuery = () => IB.fs ? searchQuery(IB.fs, "") : "";
const ibNcol = () => IB.fs && (IB.fs.ncol[0] > 0 || IB.fs.ncol[1] < 5);
function ibRows(key) {
  const q = IB.q.trim().toLowerCase(), f = IB.f;
  const num = x => x === "" || x == null ? null : Number(x);
  const pmin = num(f.pmin), pmax = num(f.pmax), mmin = num(f.mvmin), mmax = num(f.mvmax), tl = f.type.toLowerCase().split(/[,\s]+/).filter(Boolean);
  const here = i => {
    if (key === "all") { if (!inColl(i)) return false; } else if (key === "tokens") { if (isWish(i) || !isToken(i)) return false; } else if (key === "graded") { if (!isGraded(i)) return false; } else if (key === "uptrade") { if (!isUpTrade(i)) return false; } else if (key === "none") { if (i.folder_id && Store.get("folders", i.folder_id)) return false; } else if (i.folder_id !== key) return false;
    return true;
  };
  const typed = i => !q || i.name.toLowerCase().includes(q) || nameHas(i.name, q) || nameHas(altOf(i), q) || (i.set_code || "").toLowerCase() === q || (i.type_line || "").toLowerCase().includes(q) || (i.tags || []).some(t => t.toLowerCase().includes(q)) || (i.signed && signedText(i).toLowerCase().includes(q)) || (!!i.grade && (gradeText(i.grade).toLowerCase().includes(q) || (i.grade.cert || "").toLowerCase() === q || q === "graded"));
  const mine = Store.rows("items").filter(here); let rows = mine.filter(typed), close = null;
  if (q && !rows.length) { const at = closeNames(IB.q, [...new Set(mine.flatMap(i => [i.name, altOf(i)]).filter(Boolean))]); if (at.length) { close = at; rows = mine.filter(i => at.includes(i.name) || at.includes(altOf(i))); } }      // nothing as typed: a slip of the keys?
  rows = rows.filter(i => {
    if (f.cond.length && !f.cond.includes(i.condition)) return false;
    if (f.finish.length && !f.finish.includes(i.finish)) return false;
    if (f.marks.length && !f.marks.some(k => i[k])) return false;            // signed, altered, misprint, grade
    if (f.how.length && !f.how.includes(i.acquired_how || "")) return false;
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
  const cq = ibQuery(), needCards = cq || ibNcol() || IB.sort === "printed";
  if (needCards) { if (cq) rows = rows.filter(ibColorsFit);
    const all = rows, need = all.some(i => i.card_id && !IBC.has(i.card_id)) || ibInSets().length;
    if (need && !IB.failed && !ibLoadCards.busy) { IB.loading = IB.loading || new Set(all.map(i => i.card_id).filter(id => id && !IBC.has(id))).size || 1; setTimeout(() => ibLoadCards(all), 0); }
    if (cq || ibNcol()) rows = rows.filter(i => { const c = IBC.get(i.card_id); if (!c) return false;
      if (ibNcol()) { const n = (c.colors || "").replace(/[^WUBRG]/g, "").length; if (n < IB.fs.ncol[0] || n > IB.fs.ncol[1]) return false; }
      return !cq || cardMatches(c, cq, i); }); }
  const d = IB.dir === "asc" ? 1 : -1;
  const by = { printed: i => IBC.get(i.card_id)?.released || "", color: i => COLOR_ORDER[colorKey(i)] + (i.colors || ""), change: i => dayMove(i), created: i => i.created_at || i.added_at || "", acquired: i => i.acquired_at || "", edited: i => i.updated_at || "", name: i => i.name, number: i => String(parseInt(i.number) || 0).padStart(5, "0") + (i.set_code || ""), price: i => i.price ?? -1, purchase: i => i.purchase_price ?? -1,
    value: i => (i.price || 0) * i.qty, qty: i => i.qty, mv: i => i.mana_value ?? 99, set: i => (i.set_code || "") + String(parseInt(i.number) || 0).padStart(5, "0"), rarity: i => RANKR[i.rarity] ?? 9 }[IB.sort] || (i => i.name);
  rows.sort((a, b) => { const x = by(a), y = by(b); return (x < y ? -1 : x > y ? 1 : 0) * d || a.name.localeCompare(b.name); });
  IB.close = !!close && rows.length > 0;
  if (close) return rows.sort((a, b) => closeAt(close, a) - closeAt(close, b));
  return rankByName(IB.q, rows);      // while searching, the best match comes first and the sort orders equal matches
}
function itemTile(i, showBinder) {
  const f = Store.get("folders", i.folder_id);
  return `<div class="gc icard ${IB.sel?.has(i.id) ? "picked" : ""} ${IB.fresh[0] === i.id ? "just" : ""}" data-item="${i.id}" onclick="itemTap(this)" oncontextmenu="return itemHold(this,event)"><div class="img" style="background-image:url('${cardImg(i.card_id)}')"><span class="badge q">${i.qty}</span>
      ${i.price != null ? `<span class="badge p">${i.finish !== "nonfoil" ? `<span class="fbadge">${i.finish === "etched" ? "E" : "F"}</span>` : ""}${isEst(i.grade) ? "~" : ""}${moneyK(i.price)}</span>` : ""}${i.lang && i.lang !== "en" ? `<span class="badge tl">${esc(i.lang.toUpperCase())}</span>` : ""}${i.grade ? `<span class="badge gr" title="Graded: ${esc(gradeText(i.grade))}${isEst(i.grade) ? ". The price is an estimate." : ""}">${esc(gradeText(i.grade))}</span>` : ""}${i.signed ? `<span class="badge sg" title="${esc(signedText(i))}">${icon("edit", "s")}</span>` : ""}</div>
    <div class="nm">${esc(i.name)}</div>
    <div class="sl">${setIcon(i.set_code)} <span>${esc((i.set_code || "").toUpperCase())}</span><span class="n">#${esc(i.number)}</span></div>
    ${showBinder && f ? `<div class="bnd"><span>${icon(KIND_ICON[f.kind] || "inbox", "s")}${esc(f.name)}</span></div>` : ""}${i.for_trade && IB.key !== "uptrade" ? `<div class="bnd"><span title="On your Up for trade list">${icon("swap", "s")}For trade</span></div>` : ""}</div>`;
}
const groupKey = i => ({ binder: () => folderName(i.folder_id) || "Not in a binder", set: () => i.set_name || (i.set_code || "").toUpperCase(),
  color: () => { const c = (i.colors || "").replace(/[^WUBRG]/g, ""); return !c ? ((i.type_line || "").includes("Land") ? "Land" : "Colorless") : c.length > 1 ? "Multicolor" : { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" }[c]; },
  rarity: () => cap(i.rarity || "other"), type: () => typeOf(i.type_line), finish: () => (FINISHES.find(f => f[0] === i.finish) || ["", "Normal"])[1], grade: () => i.grade ? gradeText(i.grade) : "Not graded", how: () => HOWS.find(h => h[0] === i.acquired_how)?.[1] || "Not set" }[IB.group] || (() => ""))();
V.folder = key => {
  if (IB.key !== key) { const pf = Store.get("folders", key); const lib = IB.paged ? IB.lib : IB.mode; IB = { ...IB, key, q: "", f: IF_DEFAULT(), limit: 150, page: 0, sel: null, place: null, show: null, fresh: [], failed: 0, lib, paged: !!pf?.pockets, mode: pf?.pockets ? lsGet("bkMode", "pages") : lib === "pages" ? "grid" : lib }; }
  const f = Store.get("folders", key);
  if (!["all", "none", "tokens", "graded", "uptrade"].includes(key) && !f) return `<div class="empty">This binder was deleted.</div>`;
  let rows = ibRows(key);
  const close = IB.close;                                                // (read now: other lists on the page run ibRows too)
  if (!$("#sheet")) IB.fresh = [];
  if (IB.fresh.length && IB.mode !== "pages") {      // just added from the popup: on top while it's open, whatever the sort or filter
    const top = IB.fresh.map(id => Store.get("items", id)).filter(i => i && (key === "all" ? inColl(i) : key === "graded" ? isGraded(i) : key === "uptrade" ? isUpTrade(i) : key === "none" ? !i.folder_id : i.folder_id === key));
    rows = [...top, ...rows.filter(i => !IB.fresh.includes(i.id))];
  }
  const cards = rows.reduce((t, i) => t + i.qty, 0), value = rows.reduce((t, i) => t + (i.price || 0) * i.qty, 0);
  const fon = JSON.stringify(IB.f) !== JSON.stringify(IF_DEFAULT());
  const head = `<div class="sbar"><div class="searchbar">${icon("search")}<input id="ibq" placeholder="Search" value="${esc(IB.q)}" autocomplete="off">${IB.q ? `<button class="ib" onclick="IB.q='';redraw()" title="Clear the search">${icon("close")}</button>` : ""}
      <button class="ib f ${fon || ibQuery() || ibNcol() ? "on" : ""}" onclick="go('cfilter','${key}')" title="Filter by condition, color, price…">${icon("filter")}</button></div><button class="ib sq" onclick="ibMode()" title="Show as (now: ${{ pages: "Binder pages", grid: "Grid", list: "List", collector: "Set completion" }[IB.mode] || ""})">${icon("caret")}</button></div>`;
  let body;
  if (IB.mode === "pages" && f?.pockets) body = pagesView(key, f, rows);
  else if (IB.mode === "collector") body = collectorView(rows);
  else {
    const showB = key === "all" || key === "graded" || key === "uptrade", lim = rows.slice(0, IB.limit);
    const render = xs => IB.mode === "list" ? `<div class="list">${xs.map(i => `<div class="li ${IB.sel?.has(i.id) ? "picked" : ""} ${IB.fresh[0] === i.id ? "just" : ""}" data-item="${i.id}" onclick="itemTap(this)" oncontextmenu="return itemHold(this,event)"><div class="thumb" style="background-image:url('${cardImg(i.card_id)}')"></div><div class="grow"><div class="t1">${esc(i.name)}</div><div class="t2">${setIcon(i.set_code)} ${esc((i.set_code || "").toUpperCase())} #${esc(i.number)} · ${i.grade ? `<b class="gold">${esc(gradeText(i.grade))}</b>` : COND_SHORT[i.condition] || ""}${i.finish !== "nonfoil" ? ` · <span class="warn">${esc(i.finish)}</span>` : ""}${MARKS.filter(([k]) => i[k]).map(([k, l]) => ` · <span class="warn">${k === "signed" ? esc(signedText(i)) : l}</span>`).join("")}${showB && i.folder_id ? " · " + esc(folderName(i.folder_id)) : ""}</div></div><div class="end"><span class="qty" style="background:var(--s3)">${i.qty}</span><div class="price">${isEst(i.grade) ? "~" : ""}${money(i.price)}</div></div></div>`).join("")}</div>`
      : `<div class="grid">${xs.map(i => itemTile(i, showB)).join("")}</div>`;
    if (IB.group === "none") body = render(lim);
    else { const g = new Map(); for (const i of lim) { const k = groupKey(i); (g.get(k) || g.set(k, []).get(k)).push(i); }
      body = [...g.entries()].map(([k, xs]) => `<div class="grp" style="margin-top:10px;margin-bottom:10px"><div class="t" style="text-transform:none">${esc(k)}</div><div class="r">${xs.reduce((t, i) => t + i.qty, 0)} cards<br>${moneyK(xs.reduce((t, i) => t + (i.price || 0) * i.qty, 0))}</div></div>${render(xs)}`).join(""); }
    if (rows.length > IB.limit) body += `<div class="row center" style="margin:16px 0"><button class="btn tonal" onclick="IB.limit+=300;redraw()">Show more (${(rows.length - IB.limit).toLocaleString()} more)</button></div>`;
    if (!rows.length) body = IB.loading ? `<div class="empty"><span class="spinner"></span><br><br>Checking your cards…</div>` : IB.failed ? "" : `<div class="empty">${icon("inbox")}${IB.q || fon || ibQuery() || ibNcol() ? "No cards match." : key === "uptrade" ? "Nothing up for trade yet. Tap + and pick cards from your collection. They stay in the binder, box or deck they're in." : "Nothing here yet. Scan cards, search and add them, import a CSV, or sync from the sorter."}</div>`;
  }
  const fchips = [...(IB.fs ? [...IB.fs.legal.map(cap), ...(IB.fs.colors.length ? [COLOR_MODES.find(m => m[0] === IB.fs.cmode)[1] + " " + IB.fs.colors.join("") + (IB.fs.ident && IB.fs.cmode !== "cmd" ? " (identity)" : "")] : []),
    ...(ibNcol() ? [IB.fs.ncol[0] === IB.fs.ncol[1] ? `${IB.fs.ncol[0]} colors` : `${IB.fs.ncol[0]} to ${IB.fs.ncol[1]} colors`] : []), ...(IB.fs.type ? ["Type: " + IB.fs.type] : []), ...(IB.fs.artist ? ["Artist: " + IB.fs.artist] : []), ...(IB.fs.adv.trim() ? [IB.fs.adv.trim()] : []), ...IB.fs.added.map(f => f.label)] : []),
    ...IB.f.cond.map(c => COND_SHORT[c]), ...IB.f.finish.map(f => (FINISHES.find(x => x[0] === f) || ["", f])[1]), ...F_MARKS.filter(([k]) => IB.f.marks.includes(k)).map(([, l]) => l), ...IB.f.how.map(k => HOWS.find(h => h[0] === k)?.[1] || "How I got it: not set"), ...IB.f.lang.map(l => l.toUpperCase()), ...IB.f.folder.map(id => folderName(id) || "Not in a binder"),
    ...(IB.f.tags ? ["Tag: " + IB.f.tags] : []), ...(IB.f.pmin ? ["From $" + IB.f.pmin] : []), ...(IB.f.pmax ? ["Up to $" + IB.f.pmax] : [])];
  return `${ibSelHtml()}${head}${fchips.length ? `<div class="chips" style="margin:6px 0">${fchips.map(l => `<span class="chip on">${esc(l)}</span>`).join("")}<button class="chip" onclick="IB.fs=null;IB.f=IF_DEFAULT();redraw()">Clear filters</button></div>` : ""}
    <div class="${f?.pockets ? "bkbar" : ""}"><div class="count">${Sync.partial() ? partialNote() : `${IB.loading ? `<span class="spinner" style="width:15px;height:15px;border-width:2px"></span> checking your cards (${IB.loading.toLocaleString()} left) · ` : ""}${cards.toLocaleString()} card${cards === 1 ? "" : "s"}${IB.loading ? " so far" : ""} · ${moneyK(value)}`}</div>${f?.pockets ? `<div class="seg">${BK_MODES.map(([k, l, ic]) => `<button class="${IB.mode === k ? "on" : ""}" onclick="ibModeSet('${k}')" title="Show it as ${k === "pages" ? "binder pages" : "a " + l.toLowerCase()}">${icon(ic, "s")} ${l}</button>`).join("")}</div>` : ""}</div>
    ${IB.failed ? `<div class="row" style="margin:8px 2px 14px;gap:12px"><span class="warn grow">Couldn't look up ${IB.failed.toLocaleString()} of your cards, so some may be missing here.</span><button class="btn tonal small" onclick="IB.failed=0;redraw()">Try again</button></div>` : ""}${close && IB.q ? closeNote(IB.q) : ""}${body}<div style="height:90px"></div>
    <div class="fabs" ${IB.sel ? `style="display:none"` : ""}><button class="fab wide ${IB.mode === "collector" ? "" : "mini"}" style="${IB.mode === "collector" ? "" : "width:auto;padding:0 18px;margin-bottom:9px"}" onclick="ibModeSet(IB.mode==='collector'?'${f?.pockets ? "pages" : "grid"}':'collector')">${IB.mode === "collector" ? icon("check") : ""} Collector</button><button class="fab mini" onclick="${f?.pockets && IB.mode === "pages" ? `bkLayout()" title="Binder pages: which pocket cards go in` : `ibSort()" title="Sort and group (now: ${IB_SORTS.find(s => s[0] === IB.sort)?.[1] || ""}, ${IB.dir === "asc" ? "low to high" : "high to low"})`}">${icon("sort")}</button>${f ? `<button class="fab" onclick="folderAddAsk()" title="Add a card here">${icon("add")}</button>` : key === "uptrade" ? `<button class="fab" onclick="tradePickCards()" title="Pick cards to put up for trade">${icon("add")}</button>` : key === "graded" ? `<button class="fab" onclick="slabAdd()" title="Add a graded card">${icon("add")}</button>` : ""}</div>`;
};
function folderAddAsk() {
  const f0 = Store.get("folders", route.arg);
  if (f0?.pockets && IB.mode === "pages" && bkOpts(f0).layout === "hand") return pkFill(pkNextFree(f0, Math.max(0, IB.two ? 2 * bkSpread(IB.page) - 1 : IB.page) * f0.pockets - 1));      // the first empty pocket from the page you're on
  const f = Store.get("folders", route.arg), fid = f?.id || "", wish = isWish({ folder_id: fid });
  const added = i => { IB.show = i.id; IB.fresh = [i.id, ...IB.fresh.filter(x => x !== i.id)]; };
  cardFind({ title: wish ? "Add to the wishlist" : `Add to ${f ? f.name : "the collection"}`, keepOpen: true, dock: true,
    onPick: c => { added(addCopies(c, { qty: 1, folder_id: fid || null })); redrawBehind(true); },      // it shows up behind the popup right away
    more: (c, back) => addSheet(c, { dest: wish ? "wishlist" : "collection", folder: fid, dock: true, back, added }) });
}
V.folder.title = key => key === "all" ? "All collection" : key === "tokens" ? "Tokens" : key === "graded" ? "Graded cards" : key === "uptrade" ? "Up for trade" : key === "none" ? "Not in a binder" : esc(Store.get("folders", key)?.name || "");
V.folder.actions = () => `<button class="ib" onclick="folderMenu()" title="Options: export, select, rename, label…">${icon("more")}</button>`;
V.folder.after = () => { if ($("#bk")) { bkFit(); bkPin(); } const i = $("#ibq"); if (i) { let t; i.oninput = () => { clearTimeout(t); t = setTimeout(() => { IB.q = i.value; IB.limit = 150; IB.pageJump = true; redraw(); $("#ibq")?.focus(); }, 220); }; } };
async function ibMode() { const f = Store.get("folders", IB.key); const v = await pick("Show as", [...(f?.pockets ? [["pages", "Binder pages", icon("collection")]] : []), ["grid", "Grid", icon("grid")], ["list", "List", icon("list")], ["collector", "Set completion", icon("box")]], IB.mode); if (v) ibModeSet(v); }
const BK_MODES = [["pages", "Binder", "book"], ["grid", "Grid", "grid"], ["list", "List", "list"]];
/** A binder remembers how you like to look at binders; everything else keeps its own choice. */
function ibModeSet(v) { IB.mode = v; IB.place = null; if (IB.paged && v !== "collector") try { localStorage.setItem("bkMode", v); } catch { /* full */ } redraw(); }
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
  const chipset = (arr, items, key) => `<div class="chips">${items.map(([v, l]) => `<button class="chip ${arr.includes(v) ? "on" : ""}" data-t="${key}" data-v="${esc(v)}" ${key === "cond" ? `title="${v}"` : ""}>${l}</button>`).join("")}</div>`;
  const read = () => { for (const k of ["tags", "type", "pmin", "pmax", "mvmin", "mvmax", "set"]) { const e = $("#if_" + k); if (e) f[k] = e.value; } };
  const body = () => `<div class="shead" style="margin:-14px -18px 10px"><span class="l"><button class="ib" data-x="1" title="Close">${icon("close")}</button></span>Filters</div>
    <div class="row" style="gap:10px;margin-bottom:6px"><button class="fchip ${tab === "collection" ? "on" : ""}" data-tab="collection">Collection</button><button class="fchip ${tab === "general" ? "on" : ""}" data-tab="general">General</button></div>
    ${tab === "collection" ? `<div class="flt"><div class="lbl">Condition</div>${chipset(f.cond, CONDITIONS.map(c => [c, COND_SHORT[c]]), "cond")}</div>
      <div class="flt"><div class="lbl">Finish</div>${chipset(f.finish, FINISHES, "finish")}</div>
      <div class="flt"><div class="lbl">Special</div>${chipset(f.marks, F_MARKS, "marks")}</div>
      <div class="flt"><div class="lbl">Language</div>${chipset(f.lang, langs.map(l => [l, l.toUpperCase()]), "lang")}</div>
      ${IB.key === "all" ? `<div class="flt"><div class="lbl">Binder</div>${chipset(f.folder, [["", "Not in a binder"], ...folders().filter(x => !["wishlist", "deckfolder"].includes(x.kind)).map(x => [x.id, esc(x.name)])], "folder")}</div>` : ""}
      <div class="flt"><div class="lbl">Tag</div><input id="if_tags" value="${esc(f.tags)}" placeholder="e.g. traded"></div>`
    : `<div class="flt"><div class="lbl">Colors</div><div class="seg">${[[">=", "Including"], ["=", "Exactly"], ["<=", "At most"]].map(([v, l]) => `<button class="${f.cmode === v ? "on" : ""}" data-cm="${v}">${l}</button>`).join("")}</div>
        <div class="pips6">${["W", "U", "B", "R", "G", "C"].map(k => `<button class="${f.colors.includes(k) ? "on" : ""}" data-t="colors" data-v="${k}" title="${COLOR_NAMES[k][0]}"><i class="ms ms-${k.toLowerCase()} ms-cost"></i></button>`).join("")}</div></div>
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
/** Filter the collection with the same filter page as card search, plus collection things (condition, finish, language, binder). */
V.cfilter = key => {
  if (!IB.fs) IB.fs = FS_DEFAULT(); FS = IB.fs;
  const f = IB.f, langs = [...new Set(Store.rows("items").map(i => i.lang || "en"))].sort();
  const chipset = (arr, items, k) => `<div class="chips">${items.map(([v, l]) => `<button class="chip ${f[k].includes(v) ? "on" : ""}" onclick="cfToggle('${k}','${esc(v)}')" ${k === "cond" ? `title="${v}"` : ""}>${l}</button>`).join("")}</div>`;
  return `<div class="hd teal" style="margin-top:14px">Your copies</div>
    <div class="flt"><div class="lbl">Condition</div>${chipset(f.cond, CONDITIONS.map(c => [c, COND_SHORT[c]]), "cond")}</div>
    <div class="flt"><div class="lbl">Finish</div>${chipset(f.finish, FINISHES, "finish")}</div>
    <div class="flt"><div class="lbl">Special</div>${chipset(f.marks, F_MARKS, "marks")}</div>
    <div class="flt"><div class="lbl">How I got it</div>${chipset(f.how, [...HOWS, ["", "Not set"]], "how")}</div>
    ${langs.length > 1 ? `<div class="flt"><div class="lbl">Language</div>${chipset(f.lang, langs.map(l => [l, l.toUpperCase()]), "lang")}</div>` : ""}
    ${key === "all" ? `<div class="flt"><div class="lbl">Binder or box</div>${chipset(f.folder, [["", "Not in a binder"], ...folders().filter(x => !["wishlist", "deckfolder", "list"].includes(x.kind)).map(x => [x.id, esc(x.name)])], "folder")}</div>` : ""}
    <div class="flt"><div class="lbl">Tag</div><input value="${esc(f.tags)}" placeholder="e.g. traded" oninput="IB.f.tags=this.value"></div>
    <div class="flt"><div class="lbl">Price you see <small>(each)</small></div><div class="line"><input inputmode="decimal" placeholder="from $0" value="${esc(f.pmin)}" oninput="IB.f.pmin=this.value"><input inputmode="decimal" placeholder="to ∞" value="${esc(f.pmax)}" oninput="IB.f.pmax=this.value"></div></div>
    ${filterPage(true)}
    <div class="fabs"><button class="fab wide" onclick="IB.limit=150;IB.failed=0;back()">${icon("check")} Apply filters</button></div>`;
};
V.cfilter.title = key => `Filter ${key === "all" ? "collection" : esc(V.folder.title(key))}`;
V.cfilter.after = () => fsWire();
function cfToggle(k, v) { const a = IB.f[k], i = a.indexOf(v); i >= 0 ? a.splice(i, 1) : a.push(v); redraw(); }

/** Set completion: for each set you own cards from, how many of its cards you have. */
function collectorView(rows) {
  if (!SETS_LIST) { Cards.sets().then(s => { SETS_LIST = s; if (route.v === "folder") redraw(); }); return `<div class="empty"><span class="spinner"></span></div>`; }
  const own = new Map(); for (const i of rows) { const k = (i.set_code || "").toUpperCase(); (own.get(k) || own.set(k, new Set()).get(k)).add(String(i.number)); }
  const list = SETS_LIST.filter(s => own.has(s.code) || IB.all).slice(0, IB.all ? 400 : 1000);
  return `<div class="row" style="margin:4px 0 12px"><span class="grow muted">${own.size} sets</span><label class="row small">Show all sets ${sw(IB.all, "IB.all=!IB.all;redraw()")}</label></div>
    <div class="grid2">${list.map(s => { const n = (own.get(s.code) || new Set()).size, pc = setPct(n, s.n);
      return `<div class="setc" onclick="go('set','${esc(s.code)}')"><div class="si">${setIcon(s.code)}</div><div class="nm">${esc(s.name)}</div><div class="ct">${n} / ${s.n || "?"}</div><div class="bar" style="width:${pc}%"></div><div class="pc">${pctText(n, s.n)}</div></div>`; }).join("")}</div>`;
}
async function folderMenu() {
  const key = route.arg, f = Store.get("folders", key), rows = ibRows(key);
  const items = [["csv", "download", "Export CSV (ManaBox format)"]];
  if (f?.kind === "wishlist" || f?.kind === "list") items.push(["tcg", "cart", "Buy these cards"]);
  if (key === "uptrade") items.push(["fr", "people", "Who can see this list"]);
  items.push(key === "uptrade" ? ["pickt", "add", "Pick cards to put up for trade"] : ["add", "add", "Add a card"], ["sel", "checkc", "Select cards (to move or delete)"]);
  if (f && ["binder", "trade"].includes(f.kind)) items.push(["pages", "grid", `What it's for, and its pages: ${!f.pockets ? "no pages" : bkOpts(f).layout === "set" ? `${bkOpts(f).set} set` : "any cards"}`]);
  if (f && f.kind !== "wishlist" && f.kind !== "list") items.push(["label", "box", "Print a label (QR)"]);
  if (f) items.push(["ren", "edit", "Rename"], ["kind", "folder", "Change type"], ["del", "trash", "Delete", "bad"]);
  if (key === "all") items.push(["clear", "trash", "Delete all cards in my collection", "bad"]);
  const k = await menu("", items);
  if (k === "pages") return bkLayout(key);
  if (k === "label") return go("label", "folder:" + key);
  if (k === "csv") exportRows(rows, f ? f.name : "Collection");
  else if (k === "tcg") tcgMassEntry(key);
  else if (k === "add") folderAddAsk();
  else if (k === "sel") { IB.sel = new Set(); redraw(); }
  else if (k === "fr") go("friends"); else if (k === "pickt") tradePickCards();
  else if (k === "clear") clearCollection();
  else if (k === "ren") renameFolder(key);
  else if (k === "kind") { const v = await pick("Type", ["binder", "box", "trade", "wishlist", "list"].map(x => [x, KIND_LABEL[x], icon(KIND_ICON[x])]), f.kind); if (v) { Store.save("folders", { ...f, kind: v }); redraw(); } }
  else if (k === "del") deleteFolder(key);
}
async function folderAdd(name) { const c0 = await Cards.named(name); const c = c0 && await Cards.standard(c0); if (!c) return toast("Card not found."); const fid = Store.get("folders", route.arg)?.id || ""; addSheet(c, { dest: isWish({ folder_id: fid }) ? "wishlist" : "collection", folder: fid }); }
async function renameFolder(id) { const f = Store.get("folders", id); const n = await ask("Rename", f.name); if (n) { Store.save("folders", { ...f, name: n }); redraw(); } }
async function deleteFolder(id) {
  const f = Store.get("folders", id);
  if (!await confirmBox(`Delete ${f.name}?`, f.kind === "wishlist" || f.kind === "list" ? "Its cards are removed too." : "The cards stay in your collection, just not in this binder.", "Delete")) return;
  for (const i of Store.rows("items").filter(i => i.folder_id === id)) f.kind === "wishlist" || f.kind === "list" ? Store.remove("items", i.id) : Store.save("items", { ...i, folder_id: null });
  Store.remove("folders", id); back();
}
function tcgMassEntry(id) { const rows = ibRows(id).map(i => ({ qty: i.qty, name: i.name, set: i.set_code })); if (!rows.length) return toast("Nothing to buy."); buyCards(rows, `Buy ${rows.reduce((t, r) => t + r.qty, 0)} cards`); }
function collectionRows(folderId) { return ibRows(folderId === undefined ? "all" : folderId); }

/** The price of a collection line's card in another finish or condition. undefined = the card isn't looked up yet. */
const finishPrice = (cardId, finish, condition = "Near Mint", lang = "en") => { const c = IBC.get(cardId); return c ? copyPrice(c, finish, condition, lang) ?? null : c; };
async function finishLoad(cardId) { try { if (!IBC.get(cardId)) ibKeep(await Cards.getMany([cardId])); } catch (e) { console.warn("price", e); } return finishPrice(cardId, "nonfoil") !== undefined; }
/** A line whose finish or condition changed takes that one's price. Not a market move, so "today's movers" forgets the old price.
    No price known yet: blank rather than the other finish's, and filled in as soon as the card is looked up. */
function finishReprice(line) { return { ...line, price: gradeWorth(line.grade) ?? finishPrice(line.card_id, line.finish, line.grade ? "Near Mint" : line.condition, line.lang) ?? null, price_prev: null, price_at: null }; }
async function finishFill(lines) {
  if (!await finishLoad(lines[0].card_id)) return Store.setMeta("priceDay", "");      // no signal: the next daily refresh runs again and fills it in
  for (const { id } of lines) { const i = Store.get("items", id); if (i && i.price == null) { const p = gradeWorth(i.grade) ?? finishPrice(i.card_id, i.finish, i.grade ? "Near Mint" : i.condition, i.lang); if (p != null) Store.save("items", { ...i, price: p }); } }
  if (!$("#sheet")) redraw();
}

/** The lines of card i in the spot it's in, i first: its pocket, else its binder or box. */
function itemSpot(i) {
  const f = Store.get("folders", i.folder_id), rows = Store.byName(i.name).filter(x => x.id !== i.id && (x.folder_id || null) === (i.folder_id || null)), s = f?.pockets && !bkOpts(f).split ? pkOf(i) : null;
  const here = s != null && new Set(pkLines(f, s).map(x => x.id)); return { rows: [i, ...(here ? rows.filter(x => here.has(x.id)) : rows)], slot: s, where: s != null ? "in this pocket" : f ? `in ${esc(f.name)}` : "" };
}
const ITEM_KIND = ["card_id", "name", "set_code", "set_name", "number", "rarity", "type_line", "mana_value", "colors", "lang", "finish"];
/** Tells copies of one printing and finish apart. */
const itemSays = x => [x.grade ? gradeText(x.grade) : COND_SHORT[x.condition] || "NM", x.signed && "Signed", x.altered && "Altered", x.misprint && "Misprint", x.purchase_price != null && money(x.purchase_price), x.acquired_at && usDate(x.acquired_at)].filter(Boolean).join(" · ");
/** Edit a card you have, on the same form as adding one (cardForm in ui.js). This is what a tap on any card you have opens.
    The count is of the printing and finish on screen, in this spot. order: the cards on screen, to go through them one by one. */
function editItem(id, order = null, back = null) {
  const i0 = Store.get("items", id); if (!i0) return;
  const ids = (order || []).filter(x => Store.get("items", x)), spot = itemSpot(i0), es = spot.rows.map(r => cfDraft(r, { ...r, tags: [...(r.tags || [])] })), mineIds = new Set(spot.rows.map(r => r.id));
  let e = es[0], st = e.st; const put = n => { e = n; st = n.st; };
  const was = () => e.row || e.from[0]?.e.row || st;
  const other = () => !e.row || gradeKey(st.grade) !== gradeKey(e.row.grade) || (st.grade?.my ?? null) !== (e.row.grade?.my ?? null) || st.condition !== e.row.condition;      // a different copy: a different price
  const shown = () => gradeWorth(st.grade) ?? (!other() ? e.row.price : finishPrice(st.card_id, st.finish, st.grade ? "Near Mint" : st.condition, st.lang));
  /** A kind there's none of here yet. Another printing goes in the pocket you're looking at. */
  const fresh = to => { const { id: _i, updated_at, _dirty, restored_at, created_at, added_at, price_prev, price_at, ...x } = i0, n = { ...x, ...to, qty: 0, condition: "Near Mint", tags: [], note: "", grade: null, for_trade: false, alert_price: null, prev_folder_id: null, pocket_pos: null, ...marksOf({}), ...Object.fromEntries(OWN_COPY.map(k => [k, null])) };
    if (spot.slot != null && n.card_id !== i0.card_id) n.pocket = pkVal(i0.folder_id, spot.slot); return n; };
  const show = to => put(cfGo(es, e, to, fresh)), label = x => `${itemSays(x)}`;
  const body = () => { const wish = isWish(st), i = e.row; st.grade = gradeNow(st, was()); const when = i && (i.created_at || i.added_at);
    return cardForm(st, { raw: gradeRaw(st), edit: true, copies: i?.qty > 1 && cfBase(e) > 1 && !cfAdding(e) ? st.qty : 1, all: e.all, say: cfAddSay(e), id: st.card_id, name: st.name, set: st.set_code, setName: st.set_name, number: st.number, img: cardImg(st.card_id), c: IBC.get(st.card_id), price: shown(), cond: true, page: true, top: cardFormNav(ids, id),
      count: cfView(es, e, { where: spot.where, label, print: x => `${(x.set_code || "").toUpperCase()} #${x.number}`, gone: wish ? "off your wishlist" : "out of your collection" }),
      info: (other() ? "" : dayChange(i) + gradeSales(st)) + (i?.acquired_ref && st.acquired_how === i.acquired_how ? `<div class="small">${gotLine(i)}</div>` : ""), own: ownPop(itemAsCard(st), st.finish, mineIds), foot: when ? `Added on ${new Date(when).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}` : "",
      acts: [["deck", "decks", "Add to a deck"], ...(spot.slot == null ? [] : [["pocket", "book", "Its pocket", "Add a card to this pocket, or move this one to another"]]), ...(route.v === "folder" ? [["sel", "checkc", "Select", "Select it, then pick more to move or delete"]] : [])],
      dest: wish ? "wishlist" : "collection", folderLabel: "Binder / list", noFolder: "None", folders: folders().filter(f => f.kind !== "deckfolder"),
      buttons: `${i ? `<button class="btn text danger" data-a="del">${icon("trash")} Delete</button>` : ""}<span class="grow"></span><button class="btn text" data-a="x">Cancel</button><button class="btn primary" data-a="save">Save</button>` }); };
  const finish = () => { redraw(); back?.(); };
  const d = sheet(body(), async ev => {
    const t = ev.target.closest("button,[data-a]"); if (!t) return;
    const a = t.dataset.a, leave = then => cardFormLeave(changed(), save, again, then), at = e.row?.id || id;
    if (t.dataset.copies) { cardFormRead(st); e.all = t.dataset.copies === "all"; return draw(); }
    if (t.dataset.q || t.dataset.fin || t.dataset.go || t.dataset.swap) { cardFormRead(st);
      if (t.dataset.q) { const q = +t.dataset.q, more = cfAdding(e), n = cfStep(es, e, q); if (n === e) cfCount(e, more); else put(n); }
      else if (t.dataset.fin) show({ finish: t.dataset.fin }); else if (t.dataset.go) put(es[+t.dataset.go]);
      else { cfSwap(e, ITEM_KIND); st = e.st; if (spot.slot != null && st.card_id !== e.src.st.card_id && st.folder_id === i0.folder_id) st.pocket = pkVal(i0.folder_id, spot.slot); }
      if (shown() == null) lookUp(); return draw(); }
    if (await cardFormTap(t, st, st.card_id)) { if (!document.body.contains(d)) return;
      if ((t.dataset.cond || t.dataset.grade || t.dataset.gco) && shown() == null) lookUp();
      return draw(); }
    if (a === "x") { closeSheet(); return back?.(); }
    if (t.dataset.step) return leave(() => editItem(t.dataset.step, ids));
    if (a === "card") return leave(() => { if (route.v !== "card" || route.arg !== st.card_id) go("card", st.card_id); else window.scrollTo(0, 0); });
    if (a === "from") return leave(() => gotFrom(e.row));
    if (a === "pocket") return leave(() => pkMenu(Store.get("items", at) ? at : id));
    if (a === "sel") return leave(() => { IB.sel = new Set([at]); redraw(); });
    if (a === "deck") return leave(async () => { const c = await Cards.get(st.card_id).catch(() => null); c ? addSheet(c, { dest: "deck", finish: st.finish }) : toast("Couldn't look it up. Try again in a moment."); });
    if (a === "del") { const i = e.row; cardFormRead(st); const part = !e.all && i.qty > 1; if (!await confirmBox(part ? `Delete 1 of your ${i.qty} copies of ${i.name}?` : `Delete ${i.qty > 1 ? i.qty + "× " : ""}${i.name}?`, isWish(i) ? "Removes it from your wishlist." : "Removes it from your collection.", "Delete")) return again();
      const now = Store.get("items", i.id); part && now?.qty > 1 ? Store.save("items", { ...now, qty: now.qty - 1 }) : Store.remove("items", i.id); toast(part ? `Deleted 1 of ${i.qty} copies.` : "Deleted."); return finish(); }
    if (a === "print") {
      cardFormRead(st); const c = await Cards.get(st.card_id).catch(() => null), ps = c ? await Cards.printings(c).catch(() => []) : []; if (!document.body.contains(d)) return;
      if (!ps.length) return toast("Couldn't look up its printings. Try again in a moment.");
      const v = await pickPrinting(ps, st.card_id), n = v && ps.find(p => p.id === v);
      if (n && n.id !== st.card_id) { ibKeep(new Map([[n.id, n]])); const { qty: _q, price: _p, ...card } = itemFromCard(n), has = f => !n.finishes?.length || n.finishes.includes(f), here = es.find(x => x.st.card_id === n.id && x.st.qty > 0);
        show({ ...card, finish: has(st.finish) && (!here || cfNum(es, `${n.id}|${st.finish}`)) ? st.finish : here ? here.st.finish : n.finishes[0] }); }
      return again();
    }
    if (a === "save") return save();
  }, { back: back && (() => { closeSheet(); back(); }) });
  /** What each draft looked like when it was first shown, so only real changes count. */
  const see = () => { if (e.seen == null) { cardFormRead(st); e.seen = JSON.stringify(st); } };
  const draw = () => { d.querySelector(".box").innerHTML = body(); see(); }, again = () => { sheetAgain(d); draw(); }; see();
  const dirty = x => x.row ? x.out > 0 || (x.seen != null && JSON.stringify(x.st) !== x.seen) : x.st.qty > 0, changed = () => { cardFormRead(st); return es.some(dirty); };
  /** What to save of a draft: its fields, priced, with its pocket. */
  const filled = x => { const s = x.st, i = x.row || x.from[0]?.e.row;
    if (s.acquired_how === "gift") s.purchase_price = null;
    s.grade = gradeNow(s, i || s); const slab = !!s.grade && (!x.row || gradeKey(s.grade) !== gradeKey(i.grade)), diff = !x.row || slab || !!s.grade !== !!i.grade || (s.grade?.my ?? null) !== (i.grade?.my ?? null) || s.condition !== i.condition;
    if (diff) Object.assign(s, finishReprice(s)); if (!x.row && s.acquired_value != null) s.acquired_value = s.price;
    if (i && (s.acquired_how || null) !== (i.acquired_how || null)) s.acquired_ref = s.acquired_value = null;               // not from that trade or box after all
    if (!i || pkSlot(s) !== pkSlot(i) || s.folder_id !== i.folder_id || s.card_id !== i.card_id) { s.pocket = pkPut({ ...s, id: i?.id }); s.pocket_pos = null; }
    const { id: _i, qty, updated_at, _dirty, restored_at, ...to } = { ...s, ...marksOf(s) };
    return { to, after: line => { if (line && diff && line.price == null) finishFill([line]); if (line?.grade && slab) gradedRefresh([line.id]); return line; } }; };
  /** Copies that aren't on a line yet. */
  const lineAdd = (to, n) => { const { id: _i, created_at, added_at, updated_at, ...x } = to, twin = Store.byName(x.name).find(r => itemTwin(r, x)); return Store.save("items", twin ? { ...twin, qty: twin.qty + n } : { ...x, source: PHONE ? "phone" : "web", qty: n }); };
  const save = async () => {
    cardFormRead(st);
    const todo = es.filter(x => dirty(x) || (x === e && x.row)), named = todo.find(x => x.st.folder_id === "new" && x.st.qty > 0);
    if (named) { if (!await cardFormFolder(named.st, false)) { again(); return false; } for (const x of es) if (x.st.folder_id === "new") x.st.folder_id = named.st.folder_id; }
    closeSheet(); const gone = [];
    for (const x of todo.filter(x => !x.row && x.st.qty > 0)) {      // kinds that weren't here: switched copies keep their line's history, the rest are new
      const { to, after } = filled(x); let left = x.st.qty, line = null;
      for (const { e: from, n } of x.from) { const row = Store.get("items", from.row.id); if (row) { line = itemSet(row, to, n); left -= n; } }
      if (left > 0) line = line ? Store.save("items", { ...line, qty: line.qty + left }) : lineAdd(to, left);
      after(line);
    }
    for (const x of todo.filter(x => x.row)) {
      const { st: s, row: i } = x, base = cfBase(x), n = s.qty - base; if (!base && !s.qty) continue;
      if (n > 0 && base && OWN_COPY.every(k => s[k] == null) && itemTwin(i, { ...s, ...marksOf(s), ...Object.fromEntries(OWN_COPY.map(k => [k, i[k]])) })) for (const k of OWN_COPY) s[k] = i[k];      // nothing but the count: more of the same
      if (!s.qty) { const now = Store.get("items", i.id); if (now) { gone.push([now, base]); now.qty > base ? Store.save("items", { ...now, qty: now.qty - base }) : Store.remove("items", i.id); } continue; }
      const { to, after } = filled(x), slab = s.grade && gradeKey(s.grade) !== gradeKey(i.grade);
      if (!base) { after(lineAdd(to, s.qty)); continue; }
      let now = Store.get("items", i.id); if (!now) continue;
      if (n < 0) gone.push([now, -n]); if (n) now = Store.save("items", { ...now, qty: now.qty + n });
      after(itemSet(now, to, n > 0 ? slab ? 1 : n : x.all && !(s.grade && s.qty > 1) ? now.qty : 1));      // more copies: only the new ones get the changes. The count is for the whole line, everything else for one copy
    }
    if (gone.length) { const k = gone.reduce((t, [, n]) => t + n, 0);
      toastAct(`Took ${k > 1 ? `${k} copies` : "1 copy"} of ${i0.name} ${isWish(i0) ? "off your wishlist" : "out of your collection"}.`, "Undo", () => { for (const [row, n] of gone) { const now = Store.get("items", row.id); Store.save("items", now ? { ...now, qty: now.qty + n } : { ...row, qty: n, deleted: false }); } redraw(); }); }
    return finish();
  };
  /** The card's prices and finishes, when they aren't here yet. While you're typing only the prices are filled in, so nothing is lost. */
  const lookUp = () => finishLoad(st.card_id).then(() => { if (!document.body.contains(d)) return;
    if (!document.activeElement?.matches?.("#sheet input, #sheet select")) { cardFormRead(st); d.querySelector(".box").innerHTML = body(); return; }
    const p = $("#ei_pr"), m = $("#ei_mk"); const r = $("#ei_raw"); if (p) p.textContent = (isEst(st.grade) ? "~" : "") + money(shown()); if (r) r.textContent = "Ungraded: " + money(gradeRaw(st)); if (m) m.innerHTML = marketLine(IBC.get(st.card_id)); });
  if (!IBC.get(i0.card_id)) lookUp();
}

// ------------------------------------------------------------------------------------------------ import / export
function exportRows(rows, name = "Collection") {
  const out = [["Name", "Set code", "Set name", "Collector number", "Foil", "Rarity", "Quantity", "Scryfall ID", "Purchase price", "Misprint", "Altered", "Signed", "Condition", "Language", "Binder Name", "Binder Type", "Signed By", "Date Acquired", "How Acquired", "Grading Company", "Grade", "Cert Number"]];
  for (const i of rows) out.push([i.name, i.set_code, i.set_name, i.number, i.finish === "nonfoil" ? "normal" : i.finish, i.rarity, i.qty, i.card_id, i.purchase_price == null ? "" : +(+i.purchase_price).toFixed(4), !!i.misprint, !!i.altered, !!i.signed,
    (i.condition || "Near Mint").toLowerCase().replace(/ /g, "_"), i.lang, folderName(i.folder_id), Store.get("folders", i.folder_id)?.kind === "wishlist" ? "wishlist" : "binder", i.signed ? i.signed_by || "" : "", i.acquired_at || "", i.acquired_how || "", i.grade?.co || "", i.grade ? gradeText(i.grade).slice(i.grade.co.length + 1) : "", i.grade?.cert || ""]);
  download(`${name} - ManaBox.csv`, toCsv(out));
}
V.import = () => `<div class="panel"><h2 style="margin-top:0">Import</h2><p class="muted small">ManaBox, Moxfield, Deckbox or the sorter's CSV exports. Each card is matched by its Scryfall ID (or set + number, or name). ManaBox's binder names become binders here.</p>
    <label class="f"><span>Put cards with no binder name into</span><select id="im_f"><option value="">The collection (no binder)</option>${folders().filter(f => f.kind !== "deckfolder").map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join("")}</select></label>
    <input type="file" id="im_file" accept=".csv,text/csv" style="padding:10px"><div id="im_msg" class="small" style="margin-top:8px"></div></div>
  <div class="panel"><h2 style="margin-top:0">Export</h2><p class="muted small">ManaBox-format CSV (also imports into Moxfield and most other sites).</p>
    <div class="row wrap"><button class="btn" onclick="exportRows(collectionRows(),'Collection')">⇩ Whole collection</button>${folders().filter(f => f.kind !== "deckfolder").map(f => `<button class="btn small" onclick="exportRows(collectionRows('${f.id}'),folderName('${f.id}'))">⇩ ${esc(f.name)}</button>`).join("")}</div></div>
  <div class="panel"><h2 style="margin-top:0">Decks</h2><p class="muted small">Paste a deck list on the Decks page (＋ New deck → Paste a list): Moxfield, ManaBox, Arena and plain "4 Card Name" lists all work.</p></div>`;
V.import.after = () => { $("#im_file").onchange = e => { const f = e.target.files[0]; if (f) f.text().then(t => importCsv(t, $("#im_f").value || null)); }; };
async function importCsv(text, defaultFolder) {
  const msg = $("#im_msg"); const rows = parseCsv(text); if (rows.length < 2) { msg.textContent = ""; return importReport({ added: 0, cards: 0, skipped: [], fatal: "That file has no cards in it." }); }
  const h = rows[0].map(x => x.trim().toLowerCase());
  const col = (...names) => { for (const n of names) { const i = h.indexOf(n); if (i >= 0) return i; } return -1; };
  const iName = col("name", "card name", "card"), iSet = col("set code", "edition code", "set", "edition"), iNum = col("collector number", "card number", "number", "collector_number");
  const iQty = col("quantity", "count", "qty"), iId = col("scryfall id", "scryfall_id", "scryfallid"), iFoil = col("foil", "finish", "printing"), iCond = col("condition"), iLang = col("language", "lang");
  const iBinder = col("binder name", "binder"), iBType = col("binder type"), iPP = col("purchase price");
  const iMis = col("misprint"), iAlt = col("altered", "altered art", "alter"), iSig = col("signed"), iBy = col("signed by"), iHow = col("how acquired", "how i got it"), iGot = col("date acquired", "acquired date", "date i got it", "purchase date");
  const iGco = col("grading company", "grader"), iGr = col("grade"), iCert = col("cert number", "certification number", "cert");
  const yes = (r, k) => k >= 0 && !/^(|false|no|0)$/i.test((r[k] || "").trim());
  if (iName < 0 && iId < 0) { msg.textContent = ""; return importReport({ added: 0, cards: 0, skipped: [], fatal: `Couldn't find a "Name" or "Scryfall ID" column in the first row, so nothing was imported. The first row has: ${rows[0].slice(0, 8).join(", ")}` }); }
  msg.innerHTML = `<span class="spinner"></span> Reading ${rows.length - 1} lines…`;
  const ids = rows.slice(1).map(r => iId >= 0 ? r[iId] : null).filter(Boolean);
  msg.innerHTML = `<span class="spinner"></span> Looking up ${ids.length} cards (big files take a minute)…`;
  let byId;
  try { byId = await Cards.getMany(ids); }
  catch (e) { msg.textContent = ""; return importReport({ added: 0, cards: 0, skipped: [], fatal: "Couldn't reach Scryfall to look up the cards. Check your internet connection and try again. Nothing was imported." }); }
  const binders = new Map(folders().map(f => [f.name.toLowerCase(), f.id]));
  let added = 0, cards = 0; const skipped = [];
  const skip = (n, r, reason) => skipped.push({ line: r.line || n + 2, name: (iName >= 0 && r[iName]) || (iId >= 0 && r[iId]) || "(blank name)", reason, row: r });
  for (const [n, r] of rows.slice(1).entries()) {
    if (r.every(x => !String(x ?? "").trim())) continue;                                   // empty line at the end of a file
    const nm = iName >= 0 ? (r[iName] || "").trim() : "";
    if (/^(back of (a )?magic card|magic card back|card back)$/i.test(nm)) { skip(n, r, "Card back, not a card"); continue; }
    if (!nm && !(iId >= 0 && r[iId])) { skip(n, r, "No card name or Scryfall ID"); continue; }
    const qv = iQty >= 0 ? String(r[iQty] ?? "").trim() : "";
    if (qv && !(parseInt(qv) > 0)) { skip(n, r, `Quantity is "${qv}"`); continue; }
    let c = iId >= 0 ? byId.get(r[iId]) : null;
    if (!c && iSet >= 0 && iNum >= 0 && r[iSet] && r[iNum]) c = await Cards.printingAt(r[iSet], r[iNum]).catch(() => null);
    if (!c && iName >= 0 && r[iName]) { c = await Cards.named(r[iName]).catch(() => null); if (c) c = await Cards.standard(c); }
    if (!c) { skip(n, r, ["Not found on Scryfall", iId >= 0 && r[iId] ? "by ID" : "", iSet >= 0 && r[iSet] && iNum >= 0 && r[iNum] ? `as ${r[iSet].toUpperCase()} #${r[iNum]}` : "", nm ? "by name" : ""].filter(Boolean).join(", ").replace("Scryfall, ", "Scryfall ")); continue; }
    const fv = (iFoil >= 0 ? r[iFoil] : "").toLowerCase();
    const finish = fv.includes("etched") ? "etched" : (fv === "foil" || fv === "true" || fv === "yes" || fv.includes("foil")) && !fv.includes("non") && fv !== "normal" ? "foil" : "nonfoil";
    const cv = (iCond >= 0 ? r[iCond] : "").toLowerCase().replace(/_/g, " ");
    const condition = CONDITIONS.find(x => x.toLowerCase() === cv) || { nm: "Near Mint", lp: "Lightly Played", mp: "Moderately Played", hp: "Heavily Played", dmg: "Damaged", "slightly played": "Lightly Played", excellent: "Lightly Played", good: "Moderately Played", played: "Heavily Played", poor: "Damaged" }[cv] || "Near Mint";
    let folder_id = defaultFolder;
    const bn = iBinder >= 0 ? r[iBinder].trim() : "";
    if (bn) { if (!binders.has(bn.toLowerCase())) binders.set(bn.toLowerCase(), Store.save("folders", { name: bn, kind: (iBType >= 0 && r[iBType].toLowerCase().includes("wish")) ? "wishlist" : (iBType >= 0 && r[iBType].toLowerCase() === "list") ? "list" : (iBType >= 0 && r[iBType].toLowerCase() === "box") ? "box" : "binder" }).id); folder_id = binders.get(bn.toLowerCase()); }
    const q = Math.max(1, parseInt(qv || "1") || 1); cards += q;
    const it = addCopies(c, { qty: q, finish, condition, folder_id, source: "import", acquired_at: iGot >= 0 ? dayRead(r[iGot]) : null, got: iHow >= 0 && HOWS.some(h => h[0] === (r[iHow] || "").trim().toLowerCase()) ? { acquired_how: r[iHow].trim().toLowerCase() } : {},
      marks: { grade: iGco >= 0 && iGr >= 0 ? gradeFrom(r[iGco], r[iGr], iCert >= 0 ? r[iCert] : "") : null, misprint: yes(r, iMis), altered: yes(r, iAlt), signed: yes(r, iSig) || yes(r, iBy), signed_by: iBy >= 0 ? (r[iBy] || "").trim() : "" } });
    const pp = iPP >= 0 ? parseFloat(r[iPP]) : NaN; if (!isNaN(pp)) Store.save("items", { ...it, purchase_price: pp });
    if (iLang >= 0 && r[iLang] && !/^en/i.test(r[iLang])) Store.save("items", { ...Store.get("items", it.id), lang: r[iLang].slice(0, 3).toLowerCase() });
    added++;
    if (added % 200 === 0) { msg.innerHTML = `<span class="spinner"></span> ${added} of ${rows.length - 1} added…`; await new Promise(ok => setTimeout(ok)); }
  }
  snapValue(); Sync.run();
  msg.innerHTML = `✓ Added ${added.toLocaleString()} lines (${cards.toLocaleString()} cards).${skipped.length ? ` <span class="warn">${skipped.length} skipped.</span>` : ""}`;
  IMPORT_SKIPPED = { header: rows[0], skipped };
  importReport({ added, cards, skipped });
}
let IMPORT_SKIPPED = null;
/** The end-of-import dialog: what came in, and every line that didn't with the reason, plus a CSV of just those lines. */
function importReport({ added, cards, skipped, fatal }) {
  const ok = !fatal && !skipped.length;
  sheet(`<div class="shead" style="margin:-14px -18px 12px">${fatal ? "Import failed" : ok ? "Import finished" : "Import finished, with skips"}</div>
    ${fatal ? `<div class="bad" style="font-size:16px">${esc(fatal)}</div>` : `<div style="font-size:18px;font-weight:600" class="good">✓ ${added.toLocaleString()} line${added === 1 ? "" : "s"} added (${cards.toLocaleString()} cards)</div>`}
    ${skipped.length ? `<div class="warn" style="margin:12px 0 6px;font-weight:600">${skipped.length} line${skipped.length === 1 ? "" : "s"} couldn't be imported:</div>
      <div style="max-height:45vh;overflow:auto;border:1px solid var(--line);border-radius:8px">${skipped.slice(0, 300).map(x => `<div class="row" style="padding:7px 10px;border-bottom:1px solid var(--line);align-items:flex-start"><span class="muted small" style="min-width:58px">Line ${x.line}</span><div class="grow"><div>${esc(x.name)}</div><div class="muted small">${esc(x.reason)}</div></div></div>`).join("")}
      ${skipped.length > 300 ? `<div class="muted small" style="padding:8px 10px">+${skipped.length - 300} more in the download</div>` : ""}</div>` : ""}
    <div class="row" style="margin-top:16px;gap:10px">${skipped.length ? `<button class="btn outline grow" data-a="dl">${icon("download")} Skipped lines (CSV)</button>` : ""}<button class="btn primary grow" data-a="${fatal ? "x" : "go"}">${fatal ? "Close" : "View collection"}</button></div>`,
  e => { const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    if (a === "x") closeSheet();
    if (a === "go") { closeSheet(); go("collection"); }
    if (a === "dl" && IMPORT_SKIPPED) { const q = v => /[",\n]/.test(v ?? "") ? `"${String(v).replace(/"/g, '""')}"` : (v ?? "");
      download("skipped lines.csv", [[...IMPORT_SKIPPED.header, "Reason"], ...IMPORT_SKIPPED.skipped.map(x => [...x.row, x.reason])].map(r => r.map(q).join(",")).join("\n")); } });
}

// ------------------------------------------------------------------------------------------------ settings
V.settings = () => {
  const cat = PHONE ? JSON.parse(NativeBridge.catalogStatus?.() || "{}") : null;
  const rules = PHONE ? JSON.parse(NativeBridge.rulesStatus?.() || "{}") : null;
  return `<div class="panel"><h2 style="margin-top:0">Account</h2><div>${esc(Sync.user?.email || "")}</div>
      <div class="muted small">Last synced: ${Store.meta.lastSync ? new Date(Store.meta.lastSync).toLocaleString() : "never"}${Sync.error ? ` · <span class="bad">${esc(Sync.error)}</span>` : ""}</div>
      <div class="row" style="margin-top:10px"><button class="btn" onclick="Sync.run()">↻ Sync now</button>${WINAPP ? "" : `<button class="btn danger" onclick="signOutNow()">Sign out</button>`}</div>
      <p class="muted small">${WINAPP ? "Your library syncs between this PC, the phone app, the web app and the card sorter. To sign out, use the Windows app's own Settings." : `Your library syncs between this ${PHONE ? "phone" : "browser"}, the web app, the Windows app and the card sorter (Settings → Account there).`}</p></div>
    <div class="panel"><h2 style="margin-top:0">Friends</h2><p class="small" style="margin-top:0">Add friends, and choose who can look through your library or your trade list.</p><button class="btn" onclick="go('friends')">${icon("people", "s")} Friends and sharing</button></div>
    <div class="panel"><h2 style="margin-top:0">Badges</h2><p class="small" style="margin-top:0">${!Sync.partial() && badgesReady() ? `${Badges.earned().length.toLocaleString()} earned for finishing sets.` : "Earned for finishing sets."}</p><button class="btn" onclick="go('badges')">See my badges</button></div>
    ${!PHONE && /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone ? `<div class="panel"><h2 style="margin-top:0">Install on this iPhone</h2><p class="small" style="margin:0">In Safari, tap Share ${icon("share", "s")} → <b>Add to Home Screen</b>. It opens like an app, full screen, and stays signed in. Camera scanning, offline card data and AI rule answers are only in the Android app.</p></div>` : ""}
    ${PHONE && NativeBridge.versionCode ? `<div class="panel" id="appupd"><h2 style="margin-top:0">App updates</h2><p class="muted small" style="margin-top:0">Screens and features update by themselves from schmidt-tcg.vercel.app. New phone features (camera, notifications…) come as an app update you install right here. This is build ${esc(NativeBridge.versionCode())}.</p>
      <button class="btn" onclick="checkAppUpdate(true)">${icon("sync", "s")} Check for an app update</button><div style="height:12px"></div>${updateCard()}</div>` : ""}
    ${gradedPanel()}
    <div class="panel"><h2 style="margin-top:0">Tokens</h2><label class="row" style="gap:10px;cursor:pointer"><input type="checkbox" ${tokensWithCards() ? "checked" : ""} onchange="try{localStorage.setItem('tokensInColl',this.checked?'1':'')}catch(e){};redraw()"> <span>Count tokens with my cards</span></label>
      <p class="muted small" style="margin-bottom:0">Off: scanned tokens live in Collection → Tokens and stay out of your collection's card count and value. On: they're mixed in with everything else. Either way, each deck's Info tab shows which of its tokens you have.</p></div>
    ${PHONE ? `<div class="panel"><h2 style="margin-top:0">Display size</h2><div class="chips">${[["0.72", "Compact"], ["0.78", "Default"], ["0.85", "Large"], ["0.95", "Extra large"]].map(([v, l]) => `<button class="chip ${Math.abs((window.UI_SCALE || 1) - +v) < 0.01 ? "on" : ""}" onclick="try{localStorage.setItem('uiScale','${v}')}catch(e){};location.reload()">${l}</button>`).join("")}</div>
      <p class="muted small" style="margin-bottom:0">How big everything looks in the app. Default matches apps like ManaBox.</p></div>` : ""}
    ${PHONE ? `<div class="panel"><h2 style="margin-top:0">Offline card data</h2>
      <p class="small">${cat.ready ? `✓ On the phone: ${esc(cat.cards || "")} printings, updated ${esc(cat.updated || "")} (${esc(cat.size || "")})` : cat.downloading ? `Downloading… ${esc(cat.progress || "")}` : "Not downloaded yet: search and prices use the internet."}</p>
      <div class="row wrap"><button class="btn primary" onclick="NativeBridge.catalogDownload();toast('Downloading in the background…');setTimeout(redraw,1500)">${cat.ready ? "↻ Update now" : "⇩ Download (about 60 MB)"}</button>
        <label class="small"><input type="checkbox" style="width:auto" ${cat.wifiOnly !== false ? "checked" : ""} onchange="NativeBridge.setWifiOnly(this.checked)"> Update on Wi-Fi only</label></div></div>
    <div class="panel"><h2 style="margin-top:0">Rules</h2><p class="small">${rules.ready ? `✓ Comprehensive Rules on the phone (effective ${esc(rules.date || "")})` : "Not downloaded yet."}</p>
      <button class="btn" onclick="NativeBridge.rulesDownload();toast('Downloading the rules…');setTimeout(redraw,3000)">${rules.ready ? "↻ Check for new rules" : "⇩ Download the rules"}</button>
      <p class="muted small">Downloaded straight from Wizards of the Coast (magic.wizards.com/rules).</p></div>` : ""}
    <div class="panel small muted">Schmidt TCG ${PHONE ? esc(NativeBridge.version?.() || "") : "web"} · Card data and images © Wizards of the Coast, via Scryfall. Not affiliated with Wizards of the Coast.</div>`;
};
async function signOutNow() { if (await confirmBox("Sign out?", "Your library stays safe online; this device's copy is cleared.", "Sign out")) { await Sync.signOut(); go("login", null, false); } }

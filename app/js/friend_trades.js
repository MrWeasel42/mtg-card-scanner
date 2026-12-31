/* Wishlist matches and trades with friends (#ftrades, one trade: #ftrade/<id>, making one: #ftnew).
   Matches: friend_matches in the cloud says which cards on someone's wishlist a friend has and shares. From those come the suggested trades,
   between two people and around a circle of three. Trades: you send one, everyone says yes, you swap the cards in person, and then each person's own
   app updates their own collection (ftrDone). Who may see and ask for what is decided in supabase/migrations/20261231171000_friend_trades.sql.
   Nothing of a friend's is kept on the device. */
"use strict";

let FM = { user: null, at: 0, tell: true, hits: [] };                     // matches: [{from, to, why, i}], i = a card as in a friend's library
let FTR = { user: null, at: 0, busy: null, err: "", list: null };          // my trades
let FB = null;                                                            // the one being made: {others, lines: [{from, to, i, qty}], cash: {who: $}, note, old}
const FTR_CARDS = new Map();                                               // friends' cards for picking, while the app is open: id -> {at, rows}
const FTR_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const ftrMe = () => Sync.user?.id;
const ftrSum = (xs, f) => xs.reduce((t, x) => t + f(x), 0);
const ftrAnd = xs => xs.length < 3 ? xs.join(" and ") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1);
const ftrCards = n => `${n.toLocaleString()} card${n === 1 ? "" : "s"}`;
const ftrVal = l => (l.i.price || 0) * l.qty;
/** One of my lines, the way a friend's looks. */
const ftrMine = i => { const c = flClean({ ...i, set_code: i.set_code || "", dk: Store.get("folders", i.folder_id)?.kind === "deckbox", tr: tradeN(i) > 0, tn: tradeN(i) }); return c && { ...c, ids: [c.id], qs: [c.qty] }; };
const ftrLine = (from, to, i, qty = 1) => ({ from, to, i, qty });

// ------------------------------------------------------------------------------------------------ loading
const ftrOn = () => ["ftrades", "ftrade", "friends", "home"].includes(route.v) || (route.v === "folder" && isWish({ folder_id: route.arg }));
const ftrShow = () => { if (ftrOn() && !$("#sheet") && !$(".peek") && !document.activeElement?.matches("input,textarea,select")) redraw(); };
/** The trades (every minute at most) and the matches (every 10, they're bigger). Someone else signed in: nothing of the last person's is left. */
async function ftrLoad(force = false) {
  const u = ftrMe() || null; if (FTR.user !== u) { FM = { user: u, at: 0, tell: true, hits: [] }; FTR = { user: u, at: 0, busy: null, err: "", list: null }; FB = null; FTR_CARDS.clear(); }
  if (!u) return; if (FTR.busy) { await FTR.busy; if (!force) return; }
  if (!force && Date.now() - FTR.at < 60e3) return; const me = FTR, fm = FM;
  await (me.busy = (async () => {
    try {
      await friendsLoad(); if (FTR !== me) return; if (!FR.d && FR.err) throw new Error(FR.err);
      const some = !FR.d || FR.d.friends.length, more = some && (force || Date.now() - fm.at > 6e5);
      const [ts, m] = await Promise.all([some || route.v.startsWith("ftrade") ? friendRpc("friend_trades_mine") : [], more ? friendRpc("friend_matches") : null]); if (FTR !== me) return;
      me.list = (Array.isArray(ts) ? ts : []).map(ftrClean).filter(Boolean); me.err = "";
      if (m) { fm.tell = m.tell !== false; fm.at = Date.now(); fm.hits = (Array.isArray(m.hits) ? m.hits : []).flatMap(h => { const i = flClean(h?.card); return i && FTR_ID.test(h.from) && FTR_ID.test(h.to) ? [{ from: h.from, to: h.to, why: h.why === "mark" ? "mark" : "wish", i: { ...i, ids: [i.id], qs: [i.qty] } }] : []; }); }
      else if (!some) { fm.hits = []; fm.at = 0; }
    } catch (e) { me.err = e.message; }
    me.at = Date.now();
  })());
  me.busy = null; if (FTR !== me) return; ftrNews();
  const now = JSON.stringify([me.err, me.list?.map(t => ({ ...t, gone: [...t.gone].length })), fm.hits, fm.tell]); if (now !== me.shown) { me.shown = now; ftrShow(); }
}
setInterval(() => { if (!document.hidden && ftrMe() && !Sync.partial() && !(FR.d && !FR.d.friends.length)) ftrLoad(); }, 120e3);
/** A trade as it came from the cloud, every field checked. */
function ftrClean(t) {
  if (!t || !FTR_ID.test(t.id) || !Array.isArray(t.people) || !Array.isArray(t.lines)) return null; const has = x => people.some(p => p.id === x);
  const people = t.people.filter(p => FTR_ID.test(p?.id)).map(p => ({ id: p.id, name: String(p.name || "Friend").slice(0, 40), yes: p.yes === true ? true : p.yes === false ? false : null, done: p.done === true }));
  const lines = t.lines.map(l => { const i = flClean(l?.card), qty = Math.max(1, Math.floor(+l?.qty) || 1); return i && has(l.from) && has(l.to) ? { from: l.from, to: l.to, qty, i: { ...i, qty, ids: [i.id], qs: [qty] } } : null; });
  const gone = new Set((Array.isArray(t.gone) ? t.gone : []).map(k => lines[k]).filter(Boolean)), cash = {}; for (const p of people) if (+t.cash?.[p.id] > 0) cash[p.id] = +t.cash[p.id];
  return { id: t.id, maker: t.maker, status: ["open", "agreed", "declined", "cancelled"].includes(t.status) ? t.status : "cancelled", at: Date.parse(t.at) || 0, note: String(t.note || "").slice(0, 500), cash, people, lines: lines.filter(Boolean), gone };
}
const ftrGet = id => FTR.user === ftrMe() ? FTR.list?.find(t => t.id === id) || null : null;
const ftrMyPart = t => t.people.find(p => p.id === ftrMe());
const ftrName = (id, t = null) => id === ftrMe() ? "You" : friendOf(id)?.name || t?.people.find(p => p.id === id)?.name || "Friend";
const ftrOthers = t => ftrAnd(t.people.filter(p => p.id !== ftrMe()).map(p => ftrName(p.id, t)));
const ftrWaits = t => t.status === "open" && ftrMyPart(t)?.yes === null;
const ftrSwap = t => t.status === "agreed" && !ftrMyPart(t)?.done;
/** How many trades wait for me (the number on the Friends button). */
function ftrTodo() { return FTR.user && FTR.user === ftrMe() ? (FTR.list || []).filter(t => ftrWaits(t) || ftrSwap(t)).length : 0; }
/** Matches with me on one side, grouped: name of the card -> its lines, best first. dir "from": what this friend has for me; "to": what I have for them. */
function ftrHits(from, to) { const m = new Map(); if (FM.user === ftrMe()) for (const h of FM.hits) if (h.from === from && h.to === to) (m.get(h.i.name) || m.set(h.i.name, []).get(h.i.name)).push(h.i); return m; }

// ------------------------------------------------------------------------------------------------ news
/** Says once what's new since this device last looked: a trade to answer, a trade that's on or off, a new match. */
function ftrNews() {
  const me = ftrMe(); if (!me || !FTR.list) return; const key = "ftrSeen", now = [], say = []; let old = null;
  try { const o = JSON.parse(localStorage.getItem(key)); if (o?.user === me) old = new Set(o.keys); } catch { /* first time */ }
  const add = (k, to, text) => { now.push(k); if (text && !old?.has(k)) say.push([to, text]); };
  for (const t of FTR.list) { const who = ftrOthers(t), my = ftrMyPart(t); if (!my) continue;
    add(`t ${t.id} ${t.status} ${my.yes}`, `ftrade/${t.id}`, ftrWaits(t) ? `${ftrName(t.maker, t)} sent you a trade` : t.status === "agreed" && !my.done && old ? `Your trade with ${who} is on` : ["declined", "cancelled"].includes(t.status) && my.yes !== false && old ? `The trade with ${who} is off` : ""); }
  if (FM.at) for (const h of FM.hits) { if (h.to === me) add(`m ${h.from} ${h.i.name} me`, "ftrades", `${ftrName(h.from)} has ${h.i.name}, which you want`); else if (h.from === me) add(`m ${h.to} ${h.i.name}`, "ftrades", `${ftrName(h.to)} wants ${h.i.name}, and you have it`); }
  else for (const k of old || []) if (k.startsWith("m ")) now.push(k);
  lsSet(key, JSON.stringify({ user: me, keys: [...new Set(now)] })); const xs = [...new Map(say.map(x => [x[1], x])).values()]; if (!xs.length || ["ftrades", "ftrade"].includes(route.v)) return;
  const ts = xs.filter(x => x[0] !== "ftrades"), n = xs.length - ts.length, text = xs.length === 1 ? xs[0][1] + "." : [...ts.slice(0, 2).map(x => x[1]), ...(ts.length > 2 ? [`${ts.length - 2} more trades`] : []), ...(n ? [`${n} new wishlist match${n === 1 ? "" : "es"} with friends`] : [])].join(". ") + ".";
  const [v, a] = (xs.length === 1 || (ts.length === 1 && !n) ? xs[0][0] : "ftrades").split("/");
  if (PHONE && NativeBridge.notify) NativeBridge.notify("Trades with friends", text); toastAct(text, "Look", () => go(v, a || null)); FTR.said = text;
}
/** Off to another page: the message would only cover its buttons. */
function ftrHush() { const e = $("#toast"); if (FTR.said && e?.textContent?.startsWith?.(FTR.said)) e.hidden = true; FTR.said = null; }
window.addEventListener("hashchange", ftrHush);
/** The lines on Home and on the Trade and Friends pages: only what's there. */
function ftrSummary() {
  if (FTR.user !== ftrMe()) return ""; const l = FTR.list || [], me = ftrMe(), n = k => new Set(FM.hits.filter(h => h[k] === me).map(h => h.i.name)).size;
  const ask = l.filter(ftrWaits), sw_ = l.filter(ftrSwap), get = n("to"), give = n("from");
  return [ask.length === 1 ? `<b>${esc(ftrName(ask[0].maker, ask[0]))} sent you a trade</b>` : ask.length ? `<b>${ask.length} trades wait for your answer</b>` : "", sw_.length ? `<b>${sw_.length === 1 ? `Your trade with ${esc(ftrOthers(sw_[0]))} is on` : `${sw_.length} trades are on`}</b>` : "",
    get ? `Friends have ${ftrCards(get)} you want` : "", give ? `You have ${ftrCards(give)} friends want` : ""].filter(Boolean).join("<br>");
}
function ftrDoor() {
  if (!Sync.user) return ""; ftrLoad(); const s = ftrSummary();
  return `<div class="card-s" onclick="go('ftrades')" style="cursor:pointer;display:flex;align-items:center;gap:14px">${icon("swap")}<div class="grow"><div style="font-weight:600;font-size:17px">Trades with friends</div><div class="${s ? "" : "muted small"}">${s || "Propose a trade, and see who has the cards on your wishlist"}</div></div>${icon("chev")}</div>`;
}
/** On top of a wishlist: who has these. */
function ftrWishNote(folder) {
  ftrLoad(); const names = new Set(Store.rows("items").filter(i => i.folder_id === folder).map(i => i.name)), by = new Map();
  if (FM.user === ftrMe()) for (const h of FM.hits) if (h.to === ftrMe() && names.has(h.i.name)) (by.get(h.from) || by.set(h.from, new Set()).get(h.from)).add(h.i.name);
  return by.size ? `<div class="card-s" onclick="go('ftrades')" style="cursor:pointer;display:flex;align-items:center;gap:14px">${icon("people")}<div class="grow">${[...by].map(([id, s]) => `${esc(ftrName(id))} has ${s.size > 2 ? `${s.size} of these` : esc(ftrAnd([...s]))}`).join("<br>")}</div>${icon("chev")}</div>` : "";
}
async function wishTell(on) { if (await friendSay(friendRpc("friend_wish_tell", { turn: on }).then(() => true))) { FM.tell = on; toast(on ? "Your friends hear when they have a card you want." : "Off. Friends won't hear what's on your wishlist."); } redraw(); }

// ------------------------------------------------------------------------------------------------ suggested trades
/** Part of what could change hands on each leg, so that every leg is worth about the same: at least one card each, priciest first. */
function ftrFair(legs) {
  const target = Math.min(...legs.map(l => ftrSum(l, i => i.price || 0)));
  return legs.map(l => {
    const xs = [...l].sort((a, b) => (b.price || 0) - (a.price || 0) || a.name.localeCompare(b.name)), out = []; let left = target * 1.05 + 0.5;
    for (const i of xs) if (i.price && i.price <= left && out.length < 12) { out.push(i); left -= i.price; }
    const far = ys => Math.abs(ftrSum(ys, i => i.price || 0) - target), one = [xs.reduce((a, b) => far([b]) < far([a]) ? b : a)]; return out.length && far(out) <= far(one) ? out : one;
  });
}
/** Trades where everyone gets something they want, and about as much as they give: with one friend, or around a circle of three (I give to B, B to C, C to me).
    One copy of each card, one that's up for trade if there is one. A card that's in a deck only when the person has nothing else to give. */
function ftrIdeas() {
  const me = ftrMe(), leg = (a, b) => { const xs = [...ftrHits(a, b).values()].map(l => l[0]), free = xs.filter(i => !i.dk); return free.length ? free : xs; }, busy = new Set((FTR.list || []).filter(t => t.status === "open" || ftrSwap(t)).map(t => t.people.map(p => p.id).sort().join()));
  const ids = (FR.d?.friends || []).map(f => f.id), rings = [];
  for (const b of ids) { if (ftrHits(me, b).size && ftrHits(b, me).size) rings.push([me, b]); for (const c of ids) if (b !== c && ftrHits(me, b).size && ftrHits(b, c).size && ftrHits(c, me).size) rings.push([me, b, c]); }
  return rings.filter(r => !busy.has([...r].sort().join())).map(r => {
    const legs = ftrFair(r.map((a, k) => leg(a, r[(k + 1) % r.length]))), sums = legs.map(l => ftrSum(l, i => i.price || 0));
    return { others: r.slice(1), lines: legs.flatMap((l, k) => l.map(i => ftrLine(r[k], r[(k + 1) % r.length], i))), worth: Math.min(...sums), off: Math.max(...sums) - Math.min(...sums) };
  }).filter(x => x.off <= Math.max(5, x.worth)).sort((a, b) => (b.worth - b.off) - (a.worth - a.off)).slice(0, 12);
}

// ------------------------------------------------------------------------------------------------ the page
const ftrWhoTo = (l, t = null) => `${esc(ftrName(l.from, t))} give${l.from === ftrMe() ? "" : "s"} ${esc(l.to === ftrMe() ? "you" : ftrName(l.to, t))}`;
/** "You give Cooper: Sol Ring, Opt + 2 more $12" for each direction in a trade. */
function ftrLegs(lines, t = null) {
  const m = new Map(); for (const l of lines) (m.get(l.from + l.to) || m.set(l.from + l.to, []).get(l.from + l.to)).push(l);
  return [...m.values()].sort((a, b) => (b[0].from === ftrMe()) - (a[0].from === ftrMe())).map(ls => `<div class="ftleg"><div class="thumbs">${ls.slice(0, 3).map(l => `<div class="thumb" style="background-image:url('${cardImg(l.i.card_id)}')"></div>`).join("")}</div>
    <div class="grow" style="min-width:0"><div class="muted small">${ftrWhoTo(ls[0], t)}</div><div>${esc(ls.slice(0, 3).map(l => (l.qty > 1 ? l.qty + "× " : "") + l.i.name).join(", "))}${ls.length > 3 ? ` + ${ls.length - 3} more` : ""}</div></div><b>${money(ftrSum(ls, ftrVal))}</b></div>`).join("");
}
const FTR_WORD = { open: "Waiting", agreed: "Agreed", declined: "Declined", cancelled: "Called off" };
const ftrState = t => ftrWaits(t) ? "Waiting for your answer" : t.status === "open" ? `Waiting for ${ftrAnd(t.people.filter(p => p.yes === null).map(p => ftrName(p.id, t)))}` : ftrSwap(t) ? "It's on: swap the cards" : t.status === "agreed" ? "Done" : FTR_WORD[t.status];
const ftrRow = t => `<div class="card-s" onclick="go('ftrade','${esc(t.id)}')" style="cursor:pointer"><div class="fthd"><b>${esc(ftrOthers(t))}</b><span class="${ftrWaits(t) || ftrSwap(t) ? "warn" : "muted"} small">${esc(ftrState(t))}</span></div>${ftrLegs(t.lines, t)}</div>`;
let FTR_IDEAS = [], FTR_TILES = [];
V.ftrades = () => {
  ftrLoad(); const d = FR.user === ftrMe() ? FR.d : null, l = FTR.list;
  if (!d || !l) return FTR.err ? `<div class="empty">${icon("sync")}${esc(FTR.err)}<div style="margin-top:14px"><button class="btn primary" onclick="ftrLoad(true);redraw()">Try again</button></div></div>` : `<div class="empty"><span class="spinner"></span></div>`;
  if (!d.friends.length && !l.length) return `<div class="empty">${icon("people")}Add a friend first. Then you can trade with each other, and you both hear when one has a card the other wants.<div style="margin-top:14px"><button class="btn primary" onclick="go('friends')">Friends</button></div></div>`;
  const me = ftrMe(), part = (h, xs, f = ftrRow) => xs.length ? `<div class="hd">${h}</div>${xs.map(f).join("")}` : ""; FTR_IDEAS = ftrIdeas(); FTR_TILES = [];
  const tiles = (f, mine) => { const m = mine ? ftrHits(me, f.id) : ftrHits(f.id, me); if (!m.size) return "";
    return `<div class="muted" style="margin:10px 2px 6px">${mine ? `${esc(friendName(f))} wants, and you have` : `${esc(friendName(f))} has`} <b>${ftrCards(m.size)}</b></div><div class="hscroll">${[...m.values()].map(ls => { const i = ls[0], k = FTR_TILES.push([f.id, i, mine]) - 1;
      return `<div class="gc" onclick="ftrTile(${k})" title="Add it to a trade with ${esc(friendName(f))}"><div class="img" style="background-image:url('${cardImg(i.card_id)}')">${i.price != null ? `<span class="badge p">${finBadge(i.finish)}${moneyK(i.price)}</span>` : ""}</div><div class="nm">${esc(i.name)}</div><div class="muted small" style="text-align:center">${flCopy(i)}${i.tr ? " · for trade" : i.dk ? " · in a deck" : ""}</div></div>`; }).join("")}</div>`; };
  const get = d.friends.map(f => tiles(f, false)).join(""), give = d.friends.map(f => tiles(f, true)).join("");
  const closed = d.friends.filter(f => !f.open), shut = !d.library || (d.library === "off" && d.trades === "off");
  return `<button class="btn primary" style="width:100%;margin-bottom:12px" onclick="ftrStart()">${icon("add")} Propose a trade</button>
    ${part("Waiting for you", l.filter(t => ftrWaits(t) || ftrSwap(t)))}${part("Sent", l.filter(t => t.status === "open" && !ftrWaits(t)))}
    ${part("Suggested trades", FTR_IDEAS, (x, k) => `<div class="card-s"><div class="fthd"><b>${x.others.length > 1 ? "3-way with " : ""}${esc(ftrAnd(x.others.map(o => ftrName(o))))}</b><span class="muted small">${x.off < 1 ? "about even" : `${money(x.off)} apart`}</span></div>${ftrLegs(x.lines)}<div class="row" style="justify-content:flex-end;margin-top:6px"><button class="btn tonal small" onclick="ftrIdea(${k})">Look it over</button></div></div>`)}
    ${get ? `<div class="hd">Friends have cards you want</div>${get}` : ""}${give ? `<div class="hd">You have cards friends want</div>${give}` : ""}
    ${get || give ? "" : `<div class="empty" style="padding:24px 10px">${icon("wish")}No matches right now. A card on your wishlist shows up here once a friend who shares their cards with you has it, and the other way around.</div>`}
    ${shut ? `<p class="muted small">You aren't sharing any cards, so friends can't see what you have for them. <button class="btn text small" onclick="go('friends')">Change that</button></p>` : ""}${closed.length ? `<p class="muted small">${esc(ftrAnd(closed.map(friendName)))} ${closed.length === 1 ? "isn't" : "aren't"} sharing any cards with you.</p>` : ""}
    ${part("Finished in the last 30 days", l.filter(t => t.status !== "open" && !ftrSwap(t)))}<div style="height:60px"></div>`;
};
V.ftrades.title = () => "Trades with friends";
V.ftrades.actions = () => `<button class="ib" onclick="ftrLoad(true)" title="Look again">${icon("sync")}</button><button class="ib" onclick="go('trades')" title="Trade history">${icon("history")}</button>`;
function ftrIdea(k) { const x = FTR_IDEAS[k]; if (x) ftrStart(x.others, x.lines); }
function ftrTile(k) { const [id, i, mine] = FTR_TILES[k] || []; if (i) mine ? ftrAdd(id, ftrLine(ftrMe(), id, i)) : ftrAsk(id, i); }
/** Ask a friend for one of their cards: into the trade with them that's being made, or a new one. */
const ftrAsk = (id, i) => ftrAdd(id, ftrLine(id, ftrMe(), i));
function ftrAdd(id, line) { if (!FB || FB.old || FB.others.length !== 1 || FB.others[0] !== id) return ftrStart([id], [line]); ftrPut(line); go("ftnew"); }

// ------------------------------------------------------------------------------------------------ one trade
/** What each person gives, as cards side by side. edit: the buttons of the trade being made. */
function ftrSides(people, lines, cash, t = null, edit = false) {
  const three = people.length > 2, me = ftrMe();
  return `<div class="ftcols">${people.map(p => { const xs = lines.map((l, k) => [l, k]).filter(([l]) => l.from === p), $$ = +cash[p] || 0;
    return `<div class="card-s"><div class="fthd"><b>${esc(ftrName(p, t))} give${p === me ? "" : "s"}</b><span>${money(ftrSum(xs, ([l]) => ftrVal(l)) + $$)}</span></div>
      ${xs.map(([l, k]) => `<div class="ftl ${t?.gone.has(l) ? "gone" : ""}"><div class="thumb" style="background-image:url('${cardImg(l.i.card_id)}')"></div><div class="grow" style="min-width:0"><div class="t1">${l.qty > 1 && !edit ? `${l.qty}× ` : ""}${esc(l.i.name)}</div><div class="t2">${setIcon(l.i.set_code)} ${esc(l.i.set_code.toUpperCase())} #${esc(l.i.number)} · ${flCopy(l.i)}${l.i.dk ? " · in a deck" : ""}</div>
        ${three ? edit ? `<button class="chip" style="padding:1px 10px;min-height:0;margin-top:4px" onclick="ftrTo(${k})" title="Who gets it. Click to change">to ${esc(l.to === me ? "you" : ftrName(l.to))} ${icon("swap", "s")}</button>` : `<div class="t2">to ${esc(l.to === me ? "you" : ftrName(l.to, t))}</div>` : ""}
        ${t?.gone.has(l) ? `<div class="warn small">${l.from === me ? "You don't" : esc(ftrName(l.from, t)) + " doesn't"} have ${l.qty > 1 ? "that many" : "this one"} anymore</div>` : ""}</div>
        <div style="text-align:right;flex:none">${money(l.i.price == null ? null : ftrVal(l))}${edit ? `<div class="row" style="gap:2px;justify-content:flex-end"><button class="ib" onclick="ftrQty(${k},-1)" title="${l.qty > 1 ? "One less" : "Take it out"}">${icon(l.qty > 1 ? "remove" : "close")}</button><span>${l.qty}</span><button class="ib" ${l.qty >= l.i.qty ? "disabled style=\"opacity:.3\"" : ""} onclick="ftrQty(${k},1)" title="One more">${icon("add")}</button></div>` : ""}</div></div>`).join("") || ($$ ? "" : `<p class="muted small" style="margin:4px 0">No cards${edit ? " yet" : ""}.</p>`)}
      ${!edit && $$ ? `<div class="ftl"><div class="grow">Cash</div><b>${money($$)}</b></div>` : ""}
      ${edit ? `<div class="row wrap" style="margin-top:8px;gap:10px"><button class="btn tonal small" onclick="ftrPick('${esc(p)}')">${icon("add", "s")} Add cards</button>${three ? "" : `<label class="row grow" style="gap:8px;justify-content:flex-end"><span class="muted small">Cash $</span><input id="ftc_${esc(p)}" inputmode="decimal" style="width:90px" placeholder="0" value="${$$ || ""}" onchange="ftrCash('${esc(p)}',this.value)" title="Cash ${esc(p === me ? "you add" : ftrName(p) + " adds")}"></label>`}</div>` : ""}</div>`; }).join("")}</div>`;
}
/** How it works out for each person: what they get minus what they give. */
function ftrEven(people, lines, cash, t = null) {
  const net = p => ftrSum(lines, l => l.to === p ? ftrVal(l) : l.from === p ? -ftrVal(l) : 0) + ftrSum(people, q => q === p ? -(+cash[q] || 0) : people.length === 2 ? +cash[q] || 0 : 0), n = people.map(net), blank = lines.filter(l => l.i.price == null).length;
  return `<div class="card-s" style="text-align:center">${n.every(x => Math.abs(x) < 1) ? `<div class="good" style="font-size:18px;font-weight:600">An even trade</div>` : people.map((p, k) => `<div class="${p === ftrMe() ? "" : "muted"}">${Math.abs(n[k]) < 1 ? `${esc(ftrName(p, t))} come${p === ftrMe() ? "" : "s"} out even` : `${esc(ftrName(p, t))} come${p === ftrMe() ? "" : "s"} out <b class="${n[k] > 0 ? "good" : "warn"}">${money(Math.abs(n[k]))} ${n[k] > 0 ? "ahead" : "behind"}</b>`}</div>`).join("")}
    ${blank ? `<div class="warn small" style="margin-top:6px">${ftrCards(blank)} ${blank === 1 ? "has" : "have"} no price and count${blank === 1 ? "s" : ""} as $0.</div>` : ""}<div class="muted small" style="margin-top:6px">${t ? `Market prices from ${new Date(t.at).toLocaleDateString([], { month: "short", day: "numeric" })}, when it was sent` : "Market prices as saved in each person's library"}</div></div>`;
}
V.ftrade = id => {
  ftrLoad(); const t = ftrGet(id); if (!t) return FTR.list || FTR.err ? `<div class="empty">${icon("swap")}${esc(FTR.err || "This trade isn't there anymore. It may have been replaced by a changed one.")}<div style="margin-top:14px"><button class="btn tonal" onclick="go('ftrades')">All my trades</button></div></div>` : `<div class="empty"><span class="spinner"></span></div>`;
  const my = ftrMyPart(t), any = t.people.some(p => p.done), a = (fn, ic, l, cls = "tonal") => `<button class="btn ${cls} grow" onclick="${fn}('${esc(id)}')">${ic ? icon(ic) + " " : ""}${l}</button>`;
  const acts = ftrWaits(t) ? a("ftrNo", "", "No thanks", "outline") + a("ftrChange", "edit", "Change it") + a("ftrYes", "check", "Accept", "primary") : t.status === "open" ? a("ftrNo", "", "Call it off", "outline") + a("ftrChange", "edit", "Change it") : ftrSwap(t) ? (any ? "" : a("ftrNo", "", "Call it off", "outline")) + a("ftrDone", "check", "We swapped the cards", "primary") : "";
  return `<div class="card-s"><div class="fthd"><b>${esc(ftrState(t))}</b><span class="muted small">${new Date(t.at).toLocaleDateString([], { month: "short", day: "numeric" })}</span></div>
      <div class="ftsum">${t.people.map(p => `<span class="ftwho ${p.yes ? "yes" : ""}">${p.yes ? icon("check") : p.yes === false ? icon("close") : icon("history")}${esc(ftrName(p.id, t))}${p.done ? ": swapped" : p.yes ? p.id === t.maker ? " sent it" : ": yes" : p.yes === false ? t.status === "declined" ? ": no" : " called it off" : ""}</span>`).join("")}</div>
      ${t.note ? `<p style="margin:12px 0 0;white-space:pre-wrap;overflow-wrap:anywhere">“${esc(t.note)}” <span class="muted small">${esc(ftrName(t.maker, t))}</span></p>` : ""}
      ${ftrSwap(t) ? `<p class="muted small" style="margin:12px 0 0">Everyone said yes. Once the cards have changed hands, press the button and your collection is updated. The others do the same on theirs.</p>` : ""}</div>
    ${ftrSides(t.people.map(p => p.id).sort((x, y) => (y === ftrMe()) - (x === ftrMe())), t.lines, t.cash, t)}${ftrEven(t.people.map(p => p.id), t.lines, t.cash, t)}
    ${acts ? `<div class="ftacts">${acts}</div>` : ""}<div style="height:60px"></div>`;
};
V.ftrade.title = id => { const t = ftrGet(id); return t ? `Trade<span class="sub">with ${esc(ftrOthers(t))}</span>` : "Trade"; };
async function ftrAnswer(id, say) { const r = await friendSay(friendRpc("friend_trade_answer", { trade: id, say })); if (r === undefined) return; await ftrLoad(true); redraw(); return r; }
async function ftrYes(id) {
  await Sync.settled(); const r = await ftrAnswer(id, true); if (r === undefined) return;
  if (r !== "agreed") toast(r === "open" ? "You said yes. Waiting for the others." : r === "gone" ? "One of the cards isn't there anymore. Press Change it to send another version." : "This trade was already changed or called off.");
}
async function ftrNo(id) {
  const t = ftrGet(id); if (!t) return; const no = ftrWaits(t); if (!await confirmBox(no ? "Say no to this trade?" : "Call this trade off?", no ? `${ftrOthers(t)} will see that you said no. To ask for something else, use Change it.` : `It ends for ${ftrOthers(t)} too.`, no ? "Say no" : "Call it off")) return;
  const r = await ftrAnswer(id, false); if (r === null) toast("Too late: it was already changed, or someone swapped their cards."); else if (r) toast(no ? "You said no." : "Called off.");
}
/** Sending another version of a trade that's still open: the same people, this one ends. */
function ftrChange(id) { const t = ftrGet(id); if (!t) return; FB = { others: t.people.map(p => p.id).filter(p => p !== ftrMe()), lines: t.lines.filter(l => !t.gone.has(l)).map(l => ({ ...l, i: { ...l.i } })), cash: { ...t.cash }, note: "", old: id }; go("ftnew"); }
/** The cards changed hands: what I gave leaves my collection and what I got goes in. Only my own library; the cloud lets it happen once. */
async function ftrDone(id) {
  const t = ftrGet(id), me = ftrMe(); if (!t || !ftrSwap(t)) return;
  if (Sync.partial()) return toast("Your library is still loading. Try again in a moment.");
  const give = t.lines.filter(l => l.from === me), get = t.lines.filter(l => l.to === me);
  const v = await pick("Did you all swap the cards?", [["update", "Yes, update my collection (remove what I gave, add what I got)"], ["log", "Yes, but leave my collection as it is"]], ""); if (!v) return;
  const cards = v === "update" ? await Cards.getMany(get.map(l => l.i.card_id).filter(Boolean)).catch(() => new Map()) : new Map();
  if (v === "update" && get.some(l => !cards.get(l.i.card_id))) return toast("Couldn't look up the cards you got. Try again in a moment.");
  const ok = await friendSay(friendRpc("friend_trade_done", { trade: id })); if (ok === undefined) return; if (!ok) { await ftrLoad(true); redraw(); return toast("This was already done, or the trade was called off."); }
  const lots = v === "update" ? give.map(l => tradeTake({ c: { id: l.i.card_id, name: l.i.name }, qty: l.qty, finish: l.i.finish, condition: l.i.condition, id: l.i.id, grade: l.i.grade, exact: true })) : [];
  const rec = (l, k, took) => ({ ...(took && lots[k]?.length ? { lots: lots[k] } : {}), card_id: l.i.card_id, name: l.i.name, set: l.i.set_code.toUpperCase(), number: l.i.number, finish: l.i.finish, condition: l.i.condition, qty: l.qty, price: l.i.price });
  const cash = [+t.cash[me] || 0, ftrSum(t.people.filter(p => p.id !== me), p => +t.cash[p.id] || 0)];
  const log = Store.save("logs", { kind: "trade", day: localDay(), data: { at: nowIso(), names: ["You give", ftrOthers(t)], give: give.map((l, k) => rec(l, k, true)), get: get.map((l, k) => rec(l, k)), cash, src: "tcg", give_total: ftrSum(give, ftrVal) + cash[0], get_total: ftrSum(get, ftrVal) + cash[1] } });
  for (const l of get) {
    if (v === "update") { const c = cards.get(l.i.card_id), worth = l.i.price ?? copyPrice(c, l.i.finish, l.i.condition); addCopies(c, { qty: l.qty, finish: l.i.finish, condition: l.i.condition, lang: l.i.lang, tags: ["traded"], acquired_at: localDay(), marks: { signed: l.i.signed, altered: l.i.altered, misprint: l.i.misprint, ...(l.i.grade ? { grade: { ...l.i.grade, cert: "", my: null } } : {}) }, got: { acquired_how: "traded", acquired_ref: log.id, ...(worth != null ? { purchase_price: worth } : {}) } }); }
    if (friendOf(l.from)) friendRpc("friend_want", { friend: l.from, item: l.i.id, want: false }).catch(() => {});      // no longer wanted
  }
  if (v === "update") snapValue(); const short = v === "update" ? give.filter((l, k) => ftrSum(lots[k], o => o.qty) < l.qty) : [];
  FM.at = 0; await Sync.settled(); await ftrLoad(true); redraw();
  const wished = Store.rows("items").filter(i => isWish(i) && get.some(l => l.i.name === i.name));
  if (wished.length && await confirmBox("Off your wishlist?", `You got ${ftrAnd([...new Set(wished.map(i => i.name))])}. Take ${wished.length === 1 ? "it" : "them"} off your wishlist?`, "Take off")) {
    const left = new Map(); for (const l of get) left.set(l.i.name, (left.get(l.i.name) || 0) + l.qty);
    for (const i of wished) { const n = Math.min(i.qty, left.get(i.name)); if (!n) continue; left.set(i.name, left.get(i.name) - n); n < i.qty ? Store.save("items", { ...i, qty: i.qty - n }) : Store.remove("items", i.id); } redraw();
  }
  toast(short.length ? `Done, but you didn't have ${ftrAnd(short.map(l => l.i.name))} anymore, so nothing was removed for ${short.length === 1 ? "it" : "them"}.` : v === "update" ? "Your collection is up to date." : "Saved to your trade history.");
}

// ------------------------------------------------------------------------------------------------ making one
/** Start a trade with these friends (asked when there are none given), with these cards in it already. */
async function ftrStart(others = null, lines = []) {
  await friendsLoad(); if (!FR.d) return toast(FR.err || "Try again in a moment."); if (!FR.d.friends.length) { go("friends"); return toast("Add a friend first."); }
  if (!others) { others = FR.d.friends.length === 1 ? [FR.d.friends[0].id] : await ftrWho(); if (!others) return; }
  if (FB?.lines.length && !await confirmBox("Start a new trade?", "The one you were putting together is cleared.", "Start new")) return go("ftnew");
  FB = { others, lines: [], cash: {}, note: "", old: null }; for (const l of lines) ftrPut(l); go("ftnew");
}
/** Pick one friend, or two for a 3-way trade. */
function ftrWho() {
  return new Promise(ok => { const on = new Set(), body = () => `<div class="shead" style="margin:-14px -18px 8px">Trade with</div><p class="muted small" style="margin-top:0">Pick one friend, or two for a 3-way trade (they need to be friends with each other too).</p>
      <div class="chips">${FR.d.friends.map(f => `<button class="chip ${on.has(f.id) ? "on" : ""}" data-f="${esc(f.id)}">${on.has(f.id) ? icon("check", "s") + " " : ""}${esc(friendName(f))}</button>`).join("")}</div><div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn primary" data-ok="1" ${on.size ? "" : "disabled"}>Next</button></div>`;
    const d = sheet(body(), e => { const f = e.target.closest("[data-f]")?.dataset.f; if (f) { if (!on.delete(f)) { if (on.size === 2) return toast("Three people at most."); on.add(f); } d.querySelector(".box").innerHTML = body(); } else if (e.target.closest("[data-ok]") && on.size) { closeSheet(); ok([...on]); } }); });
}
/** One more of a card on its line, or a new line. False when that person has no more of it. */
function ftrPut(l) {
  const same = FB.lines.find(x => x.i.id === l.i.id && x.from === l.from); if (!same) { FB.lines.push({ ...l, qty: Math.min(l.qty, l.i.qty) }); return true; }
  if (same.qty >= same.i.qty) return false; same.qty = Math.min(same.i.qty, same.qty + l.qty); return true;
}
function ftrQty(k, by) { const l = FB?.lines[k]; if (!l) return; l.qty = Math.min(l.i.qty, l.qty + by); if (l.qty < 1) FB.lines.splice(k, 1); redraw(); }
function ftrTo(k) { const l = FB?.lines[k]; if (!l) return; l.to = [ftrMe(), ...FB.others].find(p => p !== l.from && p !== l.to); redraw(); }
function ftrCash(p, v) { const n = dollars(v); if (n > 0) FB.cash[p] = Math.min(100000, Math.round(n * 100) / 100); else delete FB.cash[p]; redraw(); }
V.ftnew = () => {
  if (!FB) return `<div class="empty">${icon("swap")}No trade started.<div style="margin-top:14px"><button class="btn primary" onclick="ftrStart()">Propose a trade</button></div></div>`;
  const people = [ftrMe(), ...FB.others], off = FB.others.filter(o => friendOf(o) && !friendOf(o).open);
  return `${off.length ? `<p class="muted small" style="margin-top:0">${esc(ftrAnd(off.map(o => ftrName(o))))} ${off.length === 1 ? "isn't" : "aren't"} sharing any cards with you, so you can only offer yours and say in the note what you'd like.</p>` : ""}
    ${ftrSides(people, FB.lines, FB.cash, null, true)}${FB.lines.length ? ftrEven(people, FB.lines, FB.cash) : ""}
    <label class="f"><span>Note (optional)</span><textarea id="ftnote" maxlength="500" rows="2" placeholder="e.g. Can swap on Friday" oninput="FB.note=this.value">${esc(FB.note)}</textarea></label>
    <div class="row" style="gap:10px;margin-top:12px"><button class="btn outline grow" onclick="ftrDrop()">${FB.old ? "Don't change it" : "Clear"}</button><button class="btn primary grow" id="ftsend" onclick="ftrSend()">${icon("check")} ${FB.old ? "Send change" : "Send it"}</button></div><div style="height:60px"></div>`;
};
V.ftnew.title = () => FB ? `${FB.old ? "Change the trade" : "Propose a trade"}<span class="sub">with ${esc(ftrAnd(FB.others.map(o => ftrName(o))))}</span>` : "Propose a trade";
function ftrDrop() { const old = FB?.old; FB = null; history_ = history_.filter(r => r.v !== "ftnew"); old ? go("ftrade", old, false) : go("ftrades", null, false); }
/** Lines that looked the same are one line on screen; the cloud wants to know which ones: fill them up in order. */
const ftrSpread = l => { let left = l.qty; return l.i.ids.flatMap((id, k) => { const n = Math.min(left, l.i.qs[k]); left -= n; return n > 0 ? [{ from: l.from, to: l.to, id, qty: n }] : []; }); };
const FTR_BAD = { friends: "All of you need to be friends with each other for that.", old: "That trade was answered or changed in the meantime.", many: "You have 50 open trades. Call some off first." };
async function ftrSend() {
  if (!FB || FB.sending) return; const me = ftrMe(), three = FB.others.length > 1;
  if (!FB.lines.length) return toast("Add some cards first.");
  const none = [me, ...FB.others].filter(p => !FB.lines.some(l => l.from === p || l.to === p)); if (none.length) return toast(`${ftrName(none[0])} ${none[0] === me ? "have" : "has"} no part in it yet. Add a card for ${none[0] === me ? "you" : "them"}, or leave them out.`);
  if (three) { const lone = FB.others.concat(me).find(p => !FB.lines.some(l => l.to === p)); if (lone && !await confirmBox(`${ftrName(lone)} get${lone === me ? "" : "s"} nothing`, "Send it like this?", "Send it")) return; }
  const b = FB; b.sending = true; const btn = $("#ftsend"); if (btn) btn.disabled = true;
  try {
    await Sync.settled();                                                // the cloud checks against what it knows of my cards
    const r = await friendRpc("friend_trade_send", { others: b.others, items: b.lines.flatMap(ftrSpread), cash: three ? {} : b.cash, note: b.note, old: b.old });
    if (r?.id) { FB = null; history_ = history_.filter(x => x.v !== "ftnew" && x.v !== "ftrade"); await ftrLoad(true); go("ftrade", r.id, false); return toast(`Sent to ${ftrAnd(b.others.map(o => ftrName(o)))}.`); }
    if (r?.bad === "gone") { const gone = b.lines.filter(l => l.i.ids.some(x => r.ids?.includes(x))); for (const o of b.others) FTR_CARDS.delete(o); toast(`${ftrAnd([...new Set(gone.map(l => l.i.name))]) || "A card"} can't be in this trade: it isn't there anymore${three ? ", or its owner doesn't share it with both of you" : " or isn't shared"}. Take it out and send again.`, 9000); }
    else { toast(FTR_BAD[r?.bad] || "Couldn't send it. Try again."); if (r?.bad === "old") { b.old = null; ftrLoad(true); } }
  } catch (e) { toast(e.message); } finally { b.sending = false; const x = $("#ftsend"); if (x) x.disabled = false; }
}
/** Pick what someone gives, out of my collection or what a friend shares. What the others want comes first. Stays open for several. */
async function ftrPick(from) {
  const me = ftrMe(), b = FB, people = [me, ...b.others], next = people[(people.indexOf(from) + 1) % people.length]; let rows = null, err = "", q = "", shown = 60, list = [];
  const wants = new Map(); for (const p of people) if (p !== from) for (const n of ftrHits(from, p).keys()) if (!wants.has(n)) wants.set(n, p);
  const rank = i => wants.has(i.name) ? 0 : i.tr ? 1 : i.dk ? 3 : 2, inIt = i => b.lines.find(l => l.i.id === i.id && l.from === from)?.qty || 0;
  const draw = () => { const o = d.querySelector("#fpl"); if (!o) return; if (!rows) { o.innerHTML = err ? `<div class="empty">${esc(err)}</div>` : `<div class="empty"><span class="spinner"></span> Loading the cards…</div>`; return; }
    const f = flFind(q, rows); list = f.close ? [...f.rows].sort((x, y) => closeAt(f.close, x) - closeAt(f.close, y)) : rankByName(q, f.rows);
    o.innerHTML = (f.close ? closeNote(q) : "") + (list.slice(0, shown).map((i, k) => { const n = inIt(i), w = wants.get(i.name); return `<div class="li" data-k="${k}"><div class="thumb" style="background-image:url('${cardImg(i.card_id)}')"></div><div class="grow" style="min-width:0"><div class="t1">${esc(i.name)}</div><div class="t2">${setIcon(i.set_code)} ${esc(i.set_code.toUpperCase())} #${esc(i.number)} · ${flCopy(i)}${i.tr ? " · for trade" : i.dk ? " · in a deck" : ""}</div>${w ? `<div class="small good">${esc(w === me ? "You want" : ftrName(w) + " wants")} this</div>` : ""}</div><div class="end">${money(i.price)}<div class="small ${n ? "good" : "muted"}">${n ? `${n} of ${i.qty} in` : i.qty > 1 ? `has ${i.qty}`.replace("has", from === me ? "have" : "has") : ""}</div></div></div>`; }).join("") || `<div class="empty">${rows.length ? "No cards match." : "No cards here."}</div>`)
      + (list.length > shown ? `<div class="row center" style="margin:12px 0"><button class="btn tonal small" data-more="1">Show more</button></div>` : ""); };
  const d = sheet(`<div class="pphead"><div class="shead">${backBtn()}${esc(from === me ? "Your cards" : `${ftrName(from)}'s cards`)}</div><div class="searchbar">${icon("search")}<input id="fpq" placeholder="Search by name, set or type" autocomplete="off" enterkeyhint="search"></div></div><div id="fpl"></div>`, e => {
    if (e.target.closest("[data-more]")) { shown += 120; return draw(); } const i = list[e.target.closest("[data-k]")?.dataset.k]; if (!i || FB !== b) return;
    if (!ftrPut(ftrLine(from, wants.get(i.name) || next, i))) toast(from === me ? "That's all you have of it." : `That's all ${ftrName(from)} has of it.`); draw(); redrawBehind();
  }, { back: () => { closeSheet(); redraw(); } });
  d.querySelector(".box").classList.add("list0", "prints"); let w; d.querySelector("#fpq").oninput = e => { clearTimeout(w); w = setTimeout(() => { q = e.target.value; shown = 60; draw(); }, 180); }; draw();
  try {
    if (from === me) rows = flGroup(Store.rows("items").filter(i => !isWant(i) && i.qty > 0 && !isToken(i)).map(ftrMine).filter(Boolean));
    else { const got = FTR_CARDS.get(from); if (got && Date.now() - got.at < 6e5) rows = got.rows; else { const r = await flFetch(from, () => !d.isConnected ? false : undefined); if (!r) return; rows = r.rows; if (rows) FTR_CARDS.set(from, { at: Date.now(), rows }); else { rows = null; err = `${ftrName(from)} isn't sharing any cards with you right now.`; } } }
    if (rows) rows = [...rows].sort((x, y) => rank(x) - rank(y) || (y.price ?? -1) - (x.price ?? -1) || x.name.localeCompare(y.name));
  } catch (e) { err = e.message; } draw();
}

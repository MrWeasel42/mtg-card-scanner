/* Friends and sharing. You add a friend with a link (#friend/<code>) that they open and accept. Then two things can be shared, each off,
   on for all friends, or on for the ones you choose: your full library, and your Up for trade list. A friend looks through it on a page
   of their own (V.flib) and marks what they want, which shows up on your Friends page. Who may see what is decided in the cloud
   (supabase/migrations/20261231050000_friends.sql), so off is off however someone asks. Nothing of a friend's is kept on the device. */
"use strict";

const friendUrl = code => `${SITE}/#friend/${code}`;
/** The code in a friend link of ours, or null. */
const friendCode = s => /^\s*(?:https?:\/\/)?schmidt-tcg\.vercel\.app\/?(?:\?[^#\s]*)?#friend\/([0-9a-f]{32})\s*$/i.exec(s || "")?.[1].toLowerCase() || null;
async function friendRpc(fn, args) {
  const { data, error } = await Sync.sb.rpc(fn, args).then(r => r, e => ({ error: e }));
  if (error) { console.warn(fn, error); throw new Error(navigator.onLine === false ? "This needs signal." : "Couldn't reach the cloud. Try again."); }
  return data;
}
const friendSay = p => p.catch(e => { toast(e.message); return undefined; });

// ------------------------------------------------------------------------------------------------ up for trade: the list
const upTradeRows = () => Store.rows("items").filter(isUpTrade);
const tradeButton = () => { const n = upTradeRows().reduce((t, i) => t + i.qty, 0);
  return `<button class="allbtn" onclick="go('folder','uptrade')">${icon("swap")} Up for trade <span class="muted" style="margin-left:6px">${n.toLocaleString()}</span></button><button class="allbtn" onclick="go('friends')">${icon("people")} Friends</button>`; };
/** Pick them right in the collection, with its search and filters. */
function tradePickCards() { go("folder", "all"); IB.sel = new Set(); redraw(); toast(`Tap the cards you'd trade, then the ⇄ button at the top.`, 8000); }
/** The selected cards go on the list, or off it when they're all on it. They stay where they are. */
async function ibSelTrade() {
  const xs = [...(IB.sel || [])].map(id => Store.get("items", id)).filter(i => i && !isWant(i)); if (!xs.length) return toast("Nothing selected.");
  const todo = xs.filter(i => !isUpTrade(i)), off = !todo.length, rows = off ? xs.filter(i => i.for_trade) : todo;
  if (!rows.length) return toast("Those are in a trade binder, so they're up for trade already.");
  const one = await ibSelOne(rows.map(i => i.id), off ? "Take off" : "Put up"); if (one === null) return;
  let n = 0; for (const { id } of rows) { const i = Store.get("items", id); if (!i) continue; const q = one ? 1 : i.qty; itemSet(i, { for_trade: !off }, q); n += q; }
  IB.sel = null; redraw(); const s = `${n.toLocaleString()} card${n === 1 ? "" : "s"}`; off ? toast(`Took ${s} off your trade list.`) : toastAct(`Put ${s} up for trade.`, "See the list", () => go("folder", "uptrade"));
}

// ------------------------------------------------------------------------------------------------ friends page
let FR = { user: null, d: null, err: "", busy: false, at: 0 };
const friendOf = id => FR.d?.friends.find(f => f.id === id) || null;
const friendName = f => f?.name || "Friend";
/** Loads the friends and switches. Someone else signed in: nothing of the last person's is left. */
async function friendsLoad(force = false) {
  const u = Sync.user?.id || null; if (FR.user !== u) { FR = { user: u, d: null, err: "", busy: false, at: 0 }; FL = { id: null }; }
  if (!u || FR.busy || (!force && Date.now() - FR.at < 20e3)) return; const me = FR; me.busy = true;
  try { const d = await friendRpc("friend_list"); me.d = { ...d, friends: Array.isArray(d?.friends) ? d.friends : [] }; me.err = ""; } catch (e) { me.err = e.message; }
  me.busy = false; me.at = Date.now(); if (FR === me && ["friends", "home"].includes(route.v) && !$("#sheet")) redraw();
}
const SHARES = [["library", "Full library", "Every card you own. Not your wishlist or lists."], ["trades", "Up for trade", "Only the cards on your trade list and in your trade binders."]];
const WHO = [["off", "Off"], ["all", "All friends"], ["some", "Chosen friends"]];
V.friends = () => {
  friendsLoad(); const d = FR.user === Sync.user?.id ? FR.d : null;
  if (!d) return FR.err ? `<div class="empty">${icon("sync")}${esc(FR.err)}<div style="margin-top:14px"><button class="btn primary" onclick="friendsLoad(true);redraw()">Try again</button></div></div>` : `<div class="empty"><span class="spinner"></span></div>`;
  const n = upTradeRows().reduce((t, i) => t + i.qty, 0);
  const share = ([k, l, tip]) => { const now = d[k] || "off";
    return `<div class="card-s"><div style="font-size:18px;font-weight:600">${l}</div><p class="muted small" style="margin:4px 0 12px">${tip}${k === "trades" ? ` <a href="#folder/uptrade">${n ? `${n.toLocaleString()} card${n === 1 ? "" : "s"} now` : "Nothing on it yet: pick some cards"}</a>.` : ""}</p>
      <div class="seg">${WHO.map(([v, t]) => `<button class="${now === v ? "on" : ""}" onclick="friendShare('${k}','${v}')">${t}</button>`).join("")}</div>
      ${now === "some" ? `<div class="chips" style="margin-top:12px">${d.friends.map(f => `<button class="chip ${f[k] ? "on" : ""}" onclick="friendChoose('${k}','${esc(f.id)}')" title="${f[k] ? "Can see it. Click to stop" : "Can't see it. Click to share it"}">${f[k] ? icon("check", "s") + " " : ""}${esc(friendName(f))}</button>`).join("")}</div>${d.friends.some(f => f[k]) ? "" : `<p class="warn small" style="margin:10px 0 0">Nobody chosen, so nobody sees it.</p>`}` : ""}</div>`; };
  const row = f => { const id = esc(f.id), what = f.open === "trades" ? "their trade list" : "their library";
    return `<div class="li" style="cursor:default;flex-wrap:wrap"><div class="grow" style="min-width:150px"><div class="t1">${esc(friendName(f))}</div><div class="t2" style="white-space:normal">${f.open ? `Sharing ${what} with you` : "Not sharing anything with you right now"}</div></div>
      ${f.wants ? `<button class="btn tonal small" onclick="friendWants('${id}')">${icon("heart", "s")} Wants ${f.wants}</button>` : ""}${f.open ? `<button class="btn primary small" onclick="go('flib','${id}')">Look through</button>` : ""}<button class="ib" onclick="friendMenu('${id}')" title="More for ${esc(friendName(f))}">${icon("more")}</button></div>`; };
  return `<div class="row" style="margin-bottom:12px"><button class="btn primary grow" onclick="friendAdd()">${icon("add")} Add a friend</button><button class="btn tonal grow" onclick="friendPaste()">Open a friend's link</button></div>
    ${d.friends.length ? `<div class="list">${d.friends.map(row).join("")}</div>` : `<div class="empty" style="padding:30px 10px">${icon("people")}No friends yet. Send someone a link. Once they accept, you can share cards with each other.</div>`}
    <div class="hd">What my friends can see</div>${SHARES.map(share).join("")}
    <p class="muted small">Friends see each card's printing, finish, condition, count and market price, and whether it's in a deck. They never see what you paid, how or when you got it, notes, tags, binder names or your email. They can only look, not change anything.</p>
    ${d.name ? `<p class="muted small">Friends know you as <b>${esc(d.name)}</b>. <button class="btn text small" onclick="friendRename()">Change</button></p>` : ""}<div style="height:60px"></div>`;
};
V.friends.title = () => "Friends";
/** Your name for friends, asked once. False when cancelled. */
async function friendNamed() {
  await friendsLoad(true); if (!FR.d) { toast(FR.err); return false; }
  return FR.d.name ? true : friendRename();
}
async function friendRename() {
  const n = (await ask("What should your friends see as your name?", FR.d?.name || "", "e.g. Alex"))?.slice(0, 40); if (!n) return false;
  try { await friendRpc("friend_name_set", { new_name: n }); } catch (e) { toast(e.message); return false; }
  if (FR.d) FR.d.name = n; redraw(); return true;
}
async function friendShare(what, who) {
  if (!await friendNamed()) return; const was = FR.d[what]; FR.d[what] = who; redraw();
  try { await friendRpc("friend_share", { what, who }); } catch (e) { FR.d[what] = was; redraw(); return toast(`${e.message} Nothing changed.`); }
  const l = what === "library" ? "Your library" : "Your trade list"; if (who !== "some") toast(who === "all" ? `${l} is open to all your friends.` : `${l} is closed to everyone.`);
}
async function friendChoose(what, id) {
  const f = friendOf(id); if (!f) return; const on = f[what] = !f[what]; redraw();
  try { await friendRpc("friend_share_with", { what, friend: id, chosen: on }); } catch (e) { f[what] = !on; redraw(); toast(`${e.message} Nothing changed.`); }
}
async function friendMenu(id) {
  const f = friendOf(id); if (!f) return; const k = await menu(friendName(f), [["del", "trash", "Remove this friend", "bad"]]);
  if (k !== "del" || !await confirmBox(`Remove ${friendName(f)}?`, "Neither of you will be able to see the other's cards. To be friends again, one of you sends a new link.", "Remove")) return;
  if (await friendSay(friendRpc("friend_remove", { friend: id }).then(() => true))) { FL = { id: null }; toast(`Removed ${friendName(f)}.`); friendsLoad(true); }
}
/** On Home, only when there's something to look at. */
function friendHome() {
  friendsLoad(); const xs = FR.user === Sync.user?.id ? (FR.d?.friends || []).filter(f => f.wants) : []; if (!xs.length) return "";
  return `<div class="card-s" onclick="go('friends')" style="cursor:pointer;display:flex;align-items:center;gap:14px">${icon("people")}<div class="grow">${xs.map(f => `${esc(friendName(f))} wants ${f.wants} of your cards`).join("<br>")}</div>${icon("chev")}</div>`;
}

// ------------------------------------------------------------------------------------------------ adding a friend
async function friendAdd() {
  if (!await friendNamed()) return;
  const code = await friendSay(friendRpc("friend_invite")); if (!code) return; const url = friendUrl(code), open = SHARES.filter(([k]) => FR.d[k] === "all").map(([, l]) => l.toLowerCase());
  sheet(`<div class="shead" style="margin:-14px -18px 14px">Add a friend</div><p style="margin-top:0">Send this link to one friend. When they open it and accept, you're friends. It works once, for 7 days.</p>
    <div style="width:190px;margin:0 auto 14px;background:#fff;border-radius:12px;padding:6px">${qrSvg(url)}</div>
    <input id="sh_u" readonly value="${esc(url)}" onclick="this.select()" title="The friend link">
    <p class="muted small">${open.length ? `They'll be able to see your ${open.join(" and your ")} right away, because that's on for all friends.` : "They won't see any of your cards until you turn sharing on."}</p>
    <div class="row wrap">${navigator.share ? `<button class="btn primary grow" data-a="send">${icon("share")} Send link</button>` : ""}<button class="btn ${navigator.share ? "" : "primary"} grow" data-a="copy">${icon("copy")} Copy link</button></div>`,
  e => { const a = e.target.closest("[data-a]")?.dataset.a; if (a === "send") navigator.share({ title: "Add me on Schmidt TCG", url }).catch(() => {}); else if (a === "copy") shareCopy(url, "Link copied."); });
}
async function friendPaste() { const s = await ask("Paste the friend link you got", "", `${SITE}/#friend/…`); if (!s) return; const c = friendCode(s); c ? go("friend", c) : toast("That isn't a friend link."); }
let FI = { id: null, d: null, err: "", busy: false };
async function friendInviteLoad(code) {
  FI = { id: code, user: Sync.user?.id, d: null, err: "", busy: true }; const me = FI;
  try { me.d = await friendRpc("friend_invite_from", { code }); } catch (e) { me.err = e.message; }
  me.busy = false; if (FI === me && route.v === "friend") redrawBehind();
}
V.friend = code => {
  if (FI.id !== code || FI.user !== Sync.user?.id) friendInviteLoad(code);
  if (FI.busy) return `<div class="empty"><span class="spinner"></span></div>`;
  const home = `<div style="margin-top:14px"><button class="btn tonal" onclick="go('${Sync.user ? "friends" : "home"}')">${Sync.user ? "My friends" : "Sign in"}</button></div>`;
  if (FI.err) return `<div class="empty">${icon("sync")}${esc(FI.err)}<div style="margin-top:14px"><button class="btn primary" onclick="FI.id=null;redraw()">Try again</button></div></div>`;
  if (!FI.d) return `<div class="empty">${icon("people")}This friend link was already used or is too old. Ask for a new one.${home}</div>`;
  if (FI.d.mine) return `<div class="empty">${icon("people")}This is your own link. Send it to a friend, and they accept it here.${home}</div>`;
  const n = esc(String(FI.d.name).slice(0, 40)); if (FI.d.already) return `<div class="empty">${icon("people")}You and ${n} are friends already.${home}</div>`;
  return `<div class="card-s" style="text-align:center;max-width:460px;margin:30px auto">${icon("people")}<div style="font-size:22px;font-weight:700;margin:8px 0;overflow-wrap:anywhere">${n} wants to add you as a friend</div>
    <p class="muted">Friends can let each other look through their cards. Nothing of yours is shared unless you turn it on.</p>
    ${Sync.user ? `<button class="btn primary" style="width:100%" onclick="friendAccept()">${icon("check")} Accept</button>` : `<button class="btn primary" style="width:100%" onclick="friendSignIn()">Sign in to accept</button><p class="muted small" style="margin:10px 0 0">New here? You can make a free account on the next screen, then you come right back.</p>`}</div>`;
};
V.friend.title = () => "Friend request";
async function friendAccept() {
  const code = FI.id, who = FI.d?.name; if (!code || !await friendNamed()) return;
  const id = await friendSay(friendRpc("friend_accept", { code })); if (id === undefined) return;
  FI = { id: null }; if (!id) return redraw(); await friendsLoad(true); go("friends", null, false); toast(`You and ${who} are friends now.`);
}
const FRIEND_WAIT = "friendLink";
function friendSignIn() { try { localStorage.setItem(FRIEND_WAIT, JSON.stringify({ id: FI.id, at: Date.now() })); } catch { /* private window */ } go("login", null, false); }
/** The friend link someone was on when they went to sign in (within a day), once. */
function friendWaiting() {
  try { const w = JSON.parse(localStorage.getItem(FRIEND_WAIT)); localStorage.removeItem(FRIEND_WAIT); return w && /^[0-9a-f]{32}$/.test(w.id) && Date.now() - w.at < 864e5 ? w.id : null; } catch { return null; }
}

// ------------------------------------------------------------------------------------------------ what a friend wants of yours
async function friendWants(id) {
  const f = friendOf(id), ids = await friendSay(friendRpc("friend_wants_of", { friend: id })); if (!f || !ids) return;
  const xs = ids.map(x => Store.get("items", x)).filter(i => i && !isWant(i)); if (!xs.length) return toast("Those cards aren't in your library anymore.");
  const row = i => `<div class="li" data-i="${i.id}"><div class="thumb" style="background-image:url('${cardImg(i.card_id)}')"></div><div class="grow" style="min-width:0"><div class="t1">${esc(i.name)}</div><div class="t2">${setIcon(i.set_code)} ${esc((i.set_code || "").toUpperCase())} #${esc(i.number)} · ${flCopy(i)}${i.folder_id ? " · " + esc(folderName(i.folder_id)) : ""}</div></div><div class="end">${money(i.price)}</div><button class="ib" data-off="${i.id}" title="Take it off this list">${icon("close")}</button></div>`;
  sheet(`<div class="shead" style="margin:-14px -18px 8px">${esc(friendName(f))} wants</div><div class="list">${xs.map(row).join("")}</div>
    <div class="row wrap" style="margin-top:14px"><button class="btn text" data-a="clear">Clear the list</button><span class="grow"></span><button class="btn primary" data-a="trade">${icon("swap")} Start a trade with these</button></div>`, async e => {
    const off = e.target.closest("[data-off]")?.dataset.off, a = e.target.closest("[data-a]")?.dataset.a, i = e.target.closest("[data-i]")?.dataset.i;
    if (off || a === "clear") { if (await friendSay(friendRpc("friend_wants_clear", { friend: id, item: off || null }).then(() => true))) { closeSheet(); await friendsLoad(true); if (off && friendOf(id)?.wants) friendWants(id); } }
    else if (a === "trade") { closeSheet(); const m = await Cards.getMany(xs.map(x => x.card_id)).catch(() => new Map()); let n = 0;
      for (const x of xs) { const c = m.get(x.card_id); if (c && !TR.sides[0].some(t => t.c.id === c.id && t.finish === x.finish && trCond(t) === (x.condition || "Near Mint"))) { tradePush(0, c, x.finish || "nonfoil", false, x.condition || "Near Mint"); n++; } }
      go("trade"); toast(m.size ? `Added ${n} card${n === 1 ? "" : "s"} to ${TR.names[0]}.` : "Couldn't look the cards up. Try again in a moment."); }
    else if (i) editItem(i, xs.map(x => x.id));
  });
}

// ------------------------------------------------------------------------------------------------ looking through a friend's cards
let FL = { id: null };
const FL_FILTER = () => ({ q: "", sort: "price", color: "", type: "", rarity: "", min: "", wish: false, need: false, trade: false, want: false, limit: 120 });
let FF = FL_FILTER();
/** A line as it came from someone else's library: every field checked. */
function flClean(j) {
  const str = (x, n) => typeof x === "string" ? x.slice(0, n) : "", num = x => typeof x === "number" && isFinite(x) ? x : null, uid = x => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x) ? x : null;
  if (!j || !uid(j.id) || !str(j.name, 300)) return null; const g = j.grade && typeof j.grade === "object" ? { co: str(j.grade.co, 20), g: str(j.grade.g, 20), tier: str(j.grade.tier, 20) } : null;
  return { id: j.id, card_id: uid(j.card_id), name: str(j.name, 300), set_code: str(j.set_code, 12).replace(/[^\w-]/g, ""), set_name: str(j.set_name, 200), number: str(j.number, 20), rarity: str(j.rarity, 20), type_line: str(j.type_line, 200), mana_value: num(j.mana_value),
    colors: str(j.colors, 20).replace(/[^WUBRG]/g, ""), finish: FINISHES.some(f => f[0] === j.finish) ? j.finish : "nonfoil", condition: COND_SHORT[j.condition] ? j.condition : "Near Mint", lang: str(j.lang, 5) || "en", qty: Math.max(1, Math.floor(num(j.qty) || 1)), price: num(j.price),
    signed: j.signed === true, altered: j.altered === true, misprint: j.misprint === true, grade: g?.co ? g : null, tr: j.tr === true, dk: j.dk === true };
}
/** Lines that look the same to a friend are one tile; ids = the lines behind it. */
function flGroup(items) {
  const m = new Map();
  for (const i of items) { const k = [i.card_id || i.name, i.finish, i.condition, i.lang, i.signed, i.altered, i.misprint, i.tr, i.dk, i.price, gradeKey(i.grade)].join("|"), e = m.get(k); if (e) { e.qty += i.qty; e.ids.push(i.id); } else m.set(k, { ...i, ids: [i.id] }); }
  return [...m.values()];
}
const flCopy = i => `${i.grade ? esc(gradeText(i.grade)) : COND_SHORT[i.condition] || "NM"}${i.finish && i.finish !== "nonfoil" ? ` · ${ownFinName(i.finish)}` : ""}${i.lang && i.lang !== "en" ? ` · ${esc(i.lang.toUpperCase())}` : ""}${MARKS.filter(([k]) => i[k]).map(([, l]) => ` · ${l}`).join("")}`;
async function flLoad(id) {
  FL = { id, user: Sync.user?.id, busy: true, rows: null, got: 0, open: null, wanted: new Set(), err: "", at: Date.now() }; const me = FL, show = () => { if (FL === me && route.v === "flib" && !$("#sheet") && !$(".peek")) redraw(); };
  try {
    const all = []; let after = null;
    for (;;) {
      const p = await friendRpc("friend_library", { friend: id, after }); if (FL !== me) return;
      if (!p) { me.open = null; me.rows = null; me.busy = false; return show(); }
      if (after && p.open !== me.open) return flLoad(id);                          // the sharing changed on the way
      me.open = p.open; for (const w of p.wanted || []) me.wanted.add(w);
      const xs = Array.isArray(p.items) ? p.items : []; for (const j of xs) { const i = flClean(j); if (i && (i.tr || !isToken(i))) all.push(i); }
      me.got = all.length; const e = $("#fl_got"); if (e) e.textContent = `${me.got.toLocaleString()} so far`;
      if (xs.length < 2000) break; after = xs.at(-1).id;
    }
    me.rows = flGroup(all);
  } catch (e) { me.err = e.message; }
  me.busy = false; show();
}
/** While the page is open: is it still shared? Off on their side clears it here too. */
async function flCheck() {
  const me = FL; if (route.v !== "flib" || !me.id || me.busy || !Sync.user || document.hidden) return;
  await friendsLoad(true); if (FL !== me || route.v !== "flib" || !FR.d || FR.err) return;
  const now = friendOf(me.id)?.open || null; if (now === me.open) return;
  cardPopClose(true); if (!now) { FL = { ...me, rows: null, open: null }; redraw(); } else flLoad(me.id);
}
setInterval(flCheck, 30e3);
document.addEventListener("visibilitychange", flCheck);
function flRows() {
  const f = FF, q = f.q.trim().toLowerCase(), min = f.min === "" ? null : Number(f.min), wishes = f.wish ? new Set(Store.rows("items").filter(isWant).map(i => i.name)) : null; let rows = FL.rows || [], close = null;
  const typed = i => i.name.toLowerCase().includes(q) || nameHas(i.name, q) || nameHas(altOf(i), q) || i.set_code.toLowerCase() === q || i.set_name.toLowerCase().includes(q) || i.type_line.toLowerCase().includes(q);
  if (q) { const hit = rows.filter(typed); if (hit.length) rows = hit; else { const at = closeNames(f.q, [...new Set(rows.map(i => i.name))]); close = at.length ? at : null; rows = rows.filter(i => at.includes(i.name)); } }
  rows = rows.filter(i => (!f.color || colorKey(i) === f.color) && (!f.type || typeOf(i.type_line) === f.type) && (!f.rarity || i.rarity === f.rarity) && (min == null || isNaN(min) || (i.price ?? -1) >= min)
    && (!wishes || wishes.has(i.name)) && (!f.trade || i.tr) && (!f.want || flWanted(i)) && (!f.need || !Store.byName(i.name).some(x => !isWant(x))));
  const by = { price: (a, b) => (b.price ?? -1) - (a.price ?? -1), low: (a, b) => (a.price ?? 1e9) - (b.price ?? 1e9), name: () => 0, set: (a, b) => a.set_code.localeCompare(b.set_code) || (parseInt(a.number) || 0) - (parseInt(b.number) || 0) }[f.sort];
  rows = [...rows].sort((a, b) => by(a, b) || a.name.localeCompare(b.name));
  return { rows: close ? rows.sort((a, b) => closeAt(close, a) - closeAt(close, b)) : rankByName(f.q, rows), close: !!close };
}
const flWanted = i => i.ids.some(id => FL.wanted.has(id));
const flTile = (i, k) => `<div class="gc icard" onclick="flPop(${k})"><div class="img" style="background-image:url('${cardImg(i.card_id)}')"><span class="badge q">${i.qty}</span>${i.price != null ? `<span class="badge p">${finBadge(i.finish)}${moneyK(i.price)}</span>` : i.finish !== "nonfoil" ? `<span class="badge p">${finBadge(i.finish)}</span>` : ""}${flWanted(i) ? `<span class="badge sg" title="You want this one">${icon("heart", "s")}</span>` : ""}</div>
  <div class="nm">${esc(i.name)}</div><div class="sl">${setIcon(i.set_code)} <span>${esc(i.set_code.toUpperCase())}</span><span class="n">#${esc(i.number)}</span></div><div class="muted small" style="text-align:center;margin-top:2px">${flCopy(i)}${i.dk ? " · in a deck" : ""}</div>
  ${i.tr && FL.open === "both" ? `<div class="bnd"><span>${icon("swap", "s")}For trade</span></div>` : ""}<div class="omrow" style="justify-content:center;display:flex">${ownMark(itemAsCard(i), i.finish)}</div></div>`;
V.flib = id => {
  if (FL.id !== id || FL.user !== Sync.user?.id || Date.now() - FL.at > 6e5) { if (FL.id !== id) FF = FL_FILTER(); flLoad(id); }
  const who = esc(friendName(friendOf(id)));
  if (FL.busy) return `<div class="empty"><span class="spinner"></span> Loading the cards…<div class="small" id="fl_got"></div></div>`;
  if (FL.err) return `<div class="empty">${icon("sync")}${esc(FL.err)}<div style="margin-top:14px"><button class="btn primary" onclick="FL={id:null};redraw()">Try again</button></div></div>`;
  if (!FL.rows) return `<div class="empty">${icon("lock")}${friendOf(id) ? `${who} isn't sharing any cards with you right now.` : "This isn't shared with you."}<div style="margin-top:14px"><button class="btn tonal" onclick="go('friends')">My friends</button></div></div>`;
  const { rows, close } = flRows(), n = rows.reduce((t, i) => t + i.qty, 0), v = rows.reduce((t, i) => t + (i.price || 0) * i.qty, 0), f = FF;
  const chip = (k, l, tip) => `<button class="chip ${f[k] ? "on" : ""}" onclick="FF.${k}=!FF.${k};FF.limit=120;redraw()" title="${tip}">${l}</button>`;
  const sel = (k, l, xs) => `<select id="ff_${k}" title="${l}" onchange="FF.${k}=this.value;FF.limit=120;redraw()">${xs.map(([x, t]) => `<option value="${x}" ${f[k] === x ? "selected" : ""}>${t}</option>`).join("")}</select>`;
  return `<div class="searchbar">${icon("search")}<input id="flq" placeholder="Search by name, set or type" value="${esc(f.q)}" autocomplete="off">${f.q ? `<button class="ib" onclick="FF.q='';redraw()" title="Clear the search">${icon("close")}</button>` : ""}</div>
    <div class="chips" style="margin:10px 0">${chip("wish", "On my wishlist", "Only cards on your wishlist or lists")}${chip("need", "I don't own", "Only cards you have no copy of")}${FL.open === "both" ? chip("trade", "Up for trade", "Only cards they put up for trade") : ""}${chip("want", `${icon("heart", "s")} Marked`, "Only the ones you marked")}</div>
    <div class="flsel">${sel("color", "Color", [["", "Any color"], ...Object.entries(COLOR_NAMES).map(([k, x]) => [k, x[0]])])}${sel("type", "Type", [["", "Any type"], ...TYPE_ORDER.map(t => [t, t])])}${sel("rarity", "Rarity", [["", "Any rarity"], ...["mythic", "rare", "uncommon", "common"].map(r => [r, cap(r)])])}${sel("sort", "Sort", [["price", "Price: high to low"], ["low", "Price: low to high"], ["name", "Name"], ["set", "Set and number"]])}<input id="ff_min" inputmode="decimal" placeholder="Min $" title="Lowest price" value="${esc(f.min)}"></div>
    <div class="count">${n.toLocaleString()} card${n === 1 ? "" : "s"} · ${moneyK(v)}</div>${close ? closeNote(f.q) : ""}
    ${rows.length ? `<div class="grid">${rows.slice(0, f.limit).map(flTile).join("")}</div>` : `<div class="empty">${icon("inbox")}${FL.rows.length ? "No cards match." : "Nothing here yet."}</div>`}
    ${rows.length > f.limit ? `<div class="row center" style="margin:16px 0"><button class="btn tonal" onclick="FF.limit+=240;redraw()">Show more (${(rows.length - f.limit).toLocaleString()} more)</button></div>` : ""}<div style="height:60px"></div>`;
};
V.flib.title = id => { const f = friendOf(id); return f ? `${esc(friendName(f))}<span class="sub">${FL.open === "trades" ? "Up for trade" : "Library"}</span>` : "Friend's cards"; };
V.flib.actions = () => `<button class="ib" onclick="FL={id:null};redraw()" title="Load it again">${icon("sync")}</button>`;
V.flib.after = () => {
  if (!FR.d || Date.now() - FR.at > 25e3) { const had = !!FR.d; friendsLoad(true).then(() => { if (!had && FR.d && route.v === "flib" && !$("#sheet") && !$(".peek")) redraw(); }); }
  for (const [id, k] of [["#flq", "q"], ["#ff_min", "min"]]) { const i = $(id); let t; if (i) i.oninput = () => { clearTimeout(t); t = setTimeout(() => { FF[k] = i.value; FF.limit = 120; redraw(); }, 220); }; }
};
/** One of a friend's cards, big: mark it, or put it on your own wishlist. */
function flPop(k) {
  const rows = flRows().rows.slice(0, FF.limit), byId = new Map(rows.map(i => [i.id, i])); let changed = false;
  cardPop({ list: rows.map(i => ({ key: i.id, img: cardImg(i.card_id) })), index: k, onClose: () => { if (changed) redraw(); },
    panel: id => { const i = byId.get(id), on = flWanted(i);
      return `<div class="pk-n">${esc(i.name)}</div><div class="pk-set">${setIcon(i.set_code)} ${esc(i.set_name || i.set_code)} <span class="muted">#${esc(i.number)}</span></div>
        <div class="pk-chips">${popChip(`They have ${i.qty} · ${flCopy(i)}`)}${i.dk ? popChip("In a deck") : ""}${ownPop(itemAsCard(i), i.finish)}</div><div class="pk-s">${popMoney(i.price, null)}</div>
        <div class="row center" style="justify-content:center;gap:10px;margin-top:10px"><button class="btn ${on ? "tonal" : "primary"}" data-a="want">${icon(on ? "check" : "heart")} ${on ? "You want this" : "I want this"}</button><button class="ib" data-a="wish" title="Add to my wishlist">${icon("wish")}</button><button class="ib" data-a="card" title="Card page: every version, rulings and prices">${icon("info")}</button></div>`; },
    act: async (a, _v, id) => {
      const i = byId.get(id), me = FL; if (!i) return;
      if (a === "want") {
        const on = !flWanted(i), ids = on ? [i.id] : i.ids.filter(x => me.wanted.has(x));
        try { for (const x of ids) { const r = await friendRpc("friend_want", { friend: me.id, item: x, want: on }); if (r === null) { cardPopClose(true); FL = { id: null }; redraw(); return toast("That card isn't shared anymore."); } r ? me.wanted.add(x) : me.wanted.delete(x); } } catch (e) { return toast(e.message); }
        changed = true; cardPopPanel(); if (on) toast(`Marked. ${friendName(friendOf(me.id))} will see that you want it.`);
      } else if (i.card_id) { const c = await Cards.get(i.card_id).catch(() => null); c ? cardAct(a, c, i.finish) : toast("Couldn't look it up. Try again in a moment."); }
    } });
}

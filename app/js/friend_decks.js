/* Decks between friends. On the Friends page: who sees my decks (off, all friends, chosen friends, like the library), and which ones, apart
   for built decks and ideas (none, all of them, or the ones I choose). A friend looks through them on #fdecks/<friend> and opens one on
   #fdeck/<friend>~<deck>: the deck as it is now, which they can copy into their own decks. The cloud decides who sees what
   (supabase/migrations/20270101200000_friend_decks.sql). What comes from a friend is checked by fdClean and shareClean. */
"use strict";

// ------------------------------------------------------------------------------------------------ what I share
const FD_KINDS = [["decks_built", "Built decks", "built decks", d => !!d.built], ["decks_ideas", "Ideas", "ideas", d => !d.built]];
const FD_WHICH = [["off", "None"], ["all", "All"], ["some", "Chosen"]];
const fdKind = d => d.built ? "decks_built" : "decks_ideas";
/** My decks that someone who may see my decks sees, with these switches. */
const fdSeen = (w = FR.d) => Store.rows("decks").filter(d => { const k = w?.[fdKind(d)]; return k === "all" || (k === "some" && (w.deck_ids || []).includes(d.id)); });
/** The part under the Decks switch: which built decks and which ideas. */
function fdWhich(d) {
  const part = ([k, l, , is]) => { const now = d[k] || "off", ds = Store.rows("decks").filter(is), n = fdSeen(d).filter(is).length;
    return `<div class="fdk"><div class="grow"><div>${l}</div><div class="muted small">${now === "all" ? `All ${ds.length}, and ones you add later` : now === "some" ? `${n} of ${ds.length} chosen` : "Not shared"}</div></div>
      <div class="seg">${FD_WHICH.map(([v, t]) => `<button class="${now === v ? "on" : ""}" onclick="fdShare('${k}','${v}')">${t}</button>`).join("")}</div>${now === "some" ? `<button class="btn tonal small" onclick="fdPick('${k}')">Choose decks</button>` : ""}</div>`; };
  return FD_KINDS.map(part).join("") + (fdSeen(d).length ? "" : `<p class="warn small" style="margin:10px 0 0">No decks picked yet, so nobody sees any.</p>`);
}
/** After a change: what friends see now, in a few words. */
function fdSay() {
  const n = fdSeen().length, who = FR.d.decks; if (who === "off") return toast("Your decks are closed to everyone.");
  toast(!n ? "Now pick which decks to share." : `${who === "all" ? "All your friends" : "The friends you choose"} can see ${n} of your decks.`);
}
async function fdShare(k, v) {
  const was = FR.d[k]; FR.d[k] = v; redraw();
  try { await friendRpc("friend_share", { what: k, who: v }); } catch (e) { FR.d[k] = was; redraw(); return toast(`${e.message} Nothing changed.`); }
  if (v === "some" && !fdSeen().some(d => fdKind(d) === k)) fdPick(k); else fdSay();
}
/** Choose decks for sharing, or not. A deck that hasn't reached the cloud yet goes up first. */
async function fdChoose(ids, on) {
  const go_ = () => friendRpc("friend_decks_choose", { ids, chosen: on });
  if (await go_() < ids.length && on) { await Sync.settled(); if (await go_() < ids.length) throw new Error("That deck hasn't synced yet. Try again in a moment."); }
  const s = new Set(FR.d.deck_ids || []); for (const i of ids) on ? s.add(i) : s.delete(i); FR.d.deck_ids = [...s];
}
function fdPick(k) {
  const [, , l, is] = FD_KINDS.find(x => x[0] === k), ds = Store.rows("decks").filter(is).sort((a, b) => a.name.localeCompare(b.name));
  if (!ds.length) return toast(`You don't have any ${l} yet.`);
  const has = id => (FR.d.deck_ids || []).includes(id);
  const row = d => { const i = deckInfo(d); return `<div class="li" data-d="${d.id}"><div class="thumb" style="background-image:url('${cardImg(i.art)}')"></div><div class="grow" style="min-width:0"><div class="t1">${esc(d.name)}</div><div class="t2">${fmtLabel(d.format)} · ${i.n} cards</div></div><button class="cb ${has(d.id) ? "on" : ""}" aria-pressed="${has(d.id)}" title="${has(d.id) ? "Shared. Click to stop" : "Not shared. Click to share"}"></button></div>`; };
  const s = sheet(`<div class="shead" style="margin:-14px -18px 8px">Choose ${l}</div><div class="row" style="margin-bottom:8px"><button class="btn text small" data-a="all">Choose all</button><button class="btn text small" data-a="none">Choose none</button></div><div class="list" id="fd_l">${ds.map(row).join("")}</div>
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn primary" data-a="ok">Done</button></div>`, async e => {
    const a = e.target.closest("[data-a]")?.dataset.a, id = e.target.closest("[data-d]")?.dataset.d; if (a === "ok") { closeSheet(); return fdSay(); }
    const on = id ? !has(id) : a === "all", ids = id ? [id] : a ? ds.map(d => d.id).filter(x => has(x) !== on) : []; if (!ids.length) return;
    try { await fdChoose(ids, on); } catch (x) { return toast(x.message); }
    const box = s.querySelector("#fd_l"); if (s.isConnected) box.innerHTML = ds.map(row).join(""); redrawBehind();
  });
}
/** From a deck's own menu: share just this one, whatever the switches are now. Says when that would open more than this deck. */
async function fdDeckSheet(id) {
  const d = Store.get("decks", id); if (!d) return; await friendsLoad(true); if (!FR.d || FR.err) return toast(FR.err || "Couldn't reach the cloud. Try again.");
  const settings = `<button class="btn text" data-a="set">Sharing settings</button>`, f = FR.d, kind = fdKind(d), word = d.built ? "built decks" : "ideas", names = f.friends.filter(x => f.decks === "all" || x.decks).map(friendName);
  const on = f.decks && f.decks !== "off" && fdSeen().some(x => x.id === id), who = f.decks === "some" ? (names.length ? esc(names.join(", ")) : "") : "all your friends";
  const next = { ...f, [kind]: f[kind] === "all" ? "all" : "some", deck_ids: [...(f.deck_ids || []), id] }, more = on || (f.decks && f.decks !== "off") ? [] : fdSeen(next).filter(x => x.id !== id);
  const also = more.length ? `<p class="warn small">This also opens what you had picked before: ${esc(more.slice(0, 4).map(x => x.name).join(", "))}${more.length > 4 ? ` and ${more.length - 4} more` : ""}.</p>` : "";
  const html = !f.friends.length ? [`<p>You don't have any friends here yet. Add one first, then you can share decks with them.</p>`, `<button class="btn primary" data-a="set">${icon("people")} Add a friend</button>`]
    : on && f[kind] === "all" ? [`<p>All your ${word} are shared${who ? ` with ${who}` : ", but you haven't chosen which friends see them"}. To leave this one out, switch ${d.built ? "Built decks" : "Ideas"} to Chosen in the settings.</p>`, settings]
    : on ? [`<p>${who ? `This deck is shared with ${who}` : "This deck is picked, but you haven't chosen any friends yet, so nobody sees it"}. They always see it as it is now.</p>`, settings + `<button class="btn tonal" data-a="off">Stop sharing it</button>`]
    : [`<p>${who ? `Let ${who} see this deck?` : "Share this deck? You still have to choose which friends see it, in the settings."} They see the list with printings, foils and tags, always as it is now, and can copy it. Not your notes, proxies or stand-ins.</p>${also}`, settings + `<button class="btn primary" data-a="on">${icon("share")} Share it</button>`];
  sheet(`<div class="shead" style="margin:-14px -18px 14px">Share ${esc(d.name)} with friends</div>${html[0]}<div class="row wrap" style="justify-content:flex-end">${html[1]}</div>`, async e => {
    const b = e.target.closest("[data-a]"), a = b?.dataset.a; if (!a) return; if (a === "set") { closeSheet(); return go("friends"); }
    if (a === "on" && !await friendNamed()) return; b.disabled = true;
    try {
      await fdChoose([id], a === "on");
      if (a === "on") for (const [k, v] of [[kind, next[kind]], ["decks", f.decks && f.decks !== "off" ? f.decks : "all"]]) if (FR.d[k] !== v) { await friendRpc("friend_share", { what: k, who: v }); FR.d[k] = v; }
    } catch (x) { b.disabled = false; return toast(x.message); }
    closeSheet(); toast(a === "off" ? "Friends don't see this deck anymore." : who ? `Shared with ${f.decks === "some" ? names.join(", ") : "all your friends"}.` : "Picked. Now choose which friends see your decks."); if (a === "on" && !who) go("friends");
  });
}

// ------------------------------------------------------------------------------------------------ a friend's decks
let FDL = { id: null }, FDD = { key: null }, FDT = { tab: "", q: "" };
const FD_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** A line of a friend's deck list as it came from the cloud, every field checked. */
function fdClean(j) {
  const str = (x, n) => typeof x === "string" ? x.slice(0, n) : ""; if (!j || !FD_ID.test(j.id)) return null;
  return { id: j.id, name: str(j.name, 300).trim() || "Deck", format: FORMATS.includes(j.format) ? j.format : "casual", built: j.built === true, n: Math.max(0, Math.floor(+j.n) || 0), cmd: str(j.cmd, 300), art: FD_ID.test(j.art) ? j.art : "", colors: str(j.ci, 200).replace(/[^WUBRG]/g, ""), at: str(j.at, 40) };
}
const fdFetch = async id => { const r = await friendRpc("friend_decks_list", { friend: id }); return (Array.isArray(r) ? r : []).map(fdClean).filter(Boolean); };
async function fdLoad(id) {
  const me = FDL = { id, user: Sync.user?.id, busy: true, rows: null, err: "", at: Date.now() };
  try { me.rows = await fdFetch(id); } catch (e) { me.err = e.message; }
  me.busy = false; if (FDL === me && route.v === "fdecks") redrawBehind();
}
async function fdOpen(key) {
  const [friend, deck] = key.split("~"), me = FDD = { key, user: Sync.user?.id, busy: true, s: null, err: "", cards: new Map(), at: Date.now() }, show = () => { if (FDD === me && route.v === "fdeck") redrawBehind(); };
  try { const j = FD_ID.test(friend) && FD_ID.test(deck) ? await friendRpc("friend_deck", { friend, deck }) : null; if (j) me.s = { ...shareClean(j), built: j.built === true }; } catch (e) { me.err = e.message; }
  me.busy = false; show(); if (!me.s) return;
  me.cards = await Cards.getMany(me.s.cards.map(c => c.card_id)).catch(() => new Map()); show();
}
/** While one of these pages is open: a deck that was closed goes away, and a change in one shows up. */
async function fdCheck() {
  const v = route.v, arg = route.arg, me = v === "fdecks" ? FDL : FDD; if (!["fdecks", "fdeck"].includes(v) || me.busy || !Sync.user || document.hidden || !arg) return;
  let rows; try { rows = await fdFetch(arg.split("~")[0]); } catch { return; }      // no signal: what's there stays
  if (route.v !== v || route.arg !== arg || me !== (v === "fdecks" ? FDL : FDD)) return; me.at = Date.now();
  if (v === "fdecks") { if (JSON.stringify(rows) !== JSON.stringify(me.rows)) { me.rows = rows; me.err = ""; if (!document.activeElement?.matches("input")) redrawBehind(); } return; }
  const r = rows.find(x => x.id === arg.split("~")[1]), seen = me.seen; me.seen = r?.at;
  if (!r) { if (me.s) { cardPopClose(true); me.s = null; redrawBehind(); } } else if (!me.s || (seen && seen !== r.at)) fdOpen(arg);
}
setInterval(fdCheck, 30e3);
document.addEventListener("visibilitychange", fdCheck);

const fdEmpty = (ic, text, btn) => `<div class="empty">${icon(ic)}${text}<div style="margin-top:14px">${btn}</div></div>`;
V.fdecks = id => {
  friendsLoad(); if (FDL.id !== id || FDL.user !== Sync.user?.id || (!FDL.busy && Date.now() - FDL.at > 12e4)) { if (FDL.id !== id) FDT = { tab: "", q: "" }; fdLoad(id); }
  if (FDL.busy) return `<div class="empty"><span class="spinner"></span> Loading the decks…</div>`;
  if (FDL.err) return fdEmpty("sync", esc(FDL.err), `<button class="btn primary" onclick="FDL={id:null};redraw()">Try again</button>`);
  const all = FDL.rows, who = esc(friendName(friendOf(id))); if (!all.length) return fdEmpty("lock", `${who} isn't sharing any decks with you right now.`, `<button class="btn tonal" onclick="go('friends')">My friends</button>`);
  const nB = all.filter(d => d.built).length, nI = all.length - nB, tab = FDT.tab || (nB && nI ? "all" : nB ? "built" : "ideas"), q = FDT.q.trim().toLowerCase();
  const rows = all.filter(d => (tab === "all" || d.built === (tab === "built")) && (!q || `${d.name} ${d.cmd}`.toLowerCase().includes(q) || nameHas(d.name, q) || nameHas(d.cmd, q)));
  const tile = d => `<div class="dtile" style="background-image:url('${d.art ? cardImg(d.art, "art_crop") : ""}')" onclick="go('fdeck','${esc(id)}~${d.id}')"><div class="hdr"><div class="n">${esc(d.name)}</div><div class="m">${d.n} cards${d.built ? " · built" : ""}</div></div><div class="ci">${colorPips(d.colors)}</div></div>`;
  return `<div class="tabbar" style="margin-top:0">${[["built", "Built", nB], ["ideas", "Ideas", nI], ["all", "All", all.length]].map(([k, l, n]) => `<button class="${tab === k ? "on" : ""}" onclick="FDT.tab='${k}';redraw()">${l} <span class="muted" style="font-weight:400">${n}</span></button>`).join("")}</div>
    ${all.length > 5 ? `<div class="sbar" style="margin-top:12px"><div class="searchbar">${icon("search")}<input id="fdq" placeholder="Search decks and commanders" value="${esc(FDT.q)}" autocomplete="off">${FDT.q ? `<button class="ib" onclick="FDT.q='';redraw()" title="Clear the search">${icon("close")}</button>` : ""}</div></div>` : ""}
    <div class="decks" style="margin-top:12px">${rows.map(tile).join("")}</div>${rows.length ? "" : `<div class="empty">${icon("decks")}${q ? "No decks match." : tab === "built" ? "No built decks shared with you." : "No ideas shared with you."}</div>`}<div style="height:60px"></div>`;
};
V.fdecks.title = id => { const f = friendOf(id); return f ? `${esc(friendName(f))}<span class="sub">Decks</span>` : "Friend's decks"; };
V.fdecks.actions = () => `<button class="ib" onclick="FDL={id:null};redraw()" title="Load them again">${icon("sync")}</button>`;
V.fdecks.after = () => { const i = $("#fdq"); let t; if (i) i.oninput = () => { clearTimeout(t); t = setTimeout(() => { FDT.q = i.value; redraw(); }, 200); }; };
V.fdeck = key => {
  friendsLoad(); if (FDD.key !== key || FDD.user !== Sync.user?.id || (!FDD.busy && Date.now() - FDD.at > 12e4)) fdOpen(key); const id = (key || "").split("~")[0], who = esc(friendName(friendOf(id)));
  if (FDD.busy) return `<div class="empty"><span class="spinner"></span> Opening the deck…</div>`;
  if (FDD.err) return fdEmpty("sync", esc(FDD.err), `<button class="btn primary" onclick="FDD={key:null};redraw()">Try again</button>`);
  if (!FDD.s) return fdEmpty("lock", "This deck isn't shared with you anymore.", `<button class="btn tonal" onclick="go('friends')">My friends</button>`);
  return shareDeckHtml(FDD, `${who}'s ${FDD.s.built ? "built deck" : "deck idea"}`, `<button class="btn primary" style="width:100%" onclick="shareSave(FDD.s)">${icon("libadd")} Save a copy to my decks</button><p class="muted small" style="margin:10px 0 0">Your copy is yours to change, and doesn't follow theirs. It doesn't add any cards to your collection.</p>`, "fdCard");
};
V.fdeck.title = key => { const f = friendOf((key || "").split("~")[0]); return f ? `${esc(friendName(f))}<span class="sub">Deck</span>` : "Friend's deck"; };
V.fdeck.actions = () => `<button class="ib" onclick="FDD={key:null};redraw()" title="Load it again">${icon("sync")}</button>`;
const fdCard = i => shareCard(i, FDD);

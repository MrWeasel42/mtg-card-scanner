/* Deck links: Share on a deck makes a link (schmidt-tcg.vercel.app/#shared/<id>). Whoever opens it sees that deck list, signed in or
   not, and can save their own copy with the same printings, foils, commander and tags. The link holds a copy of the list from when
   Share was tapped (table deck_shares): never the collection, prices paid, places, notes or email. Sharing the deck again puts the
   current list behind the same link. What comes out of a link was written by someone else: shareClean checks every field. */
"use strict";

const SITE = "https://schmidt-tcg.vercel.app";
const shareUrl = id => `${SITE}/#shared/${id}`;
/** The id in a deck link of ours, or null. */
const shareId = s => /^\s*(?:https?:\/\/)?schmidt-tcg\.vercel\.app\/?(?:\?[^#\s]*)?#shared\/([0-9a-f]{32})\s*$/i.exec(s || "")?.[1].toLowerCase() || null;

/** What a link holds of a deck. Nothing else about it leaves the account. */
const sharePack = d => ({ deck_id: d.id, name: (d.name || "Deck").slice(0, 300), format: d.format || "commander", cover_card_id: d.cover_card_id || null,
  cards: deckCards(d.id).map(c => ({ id: c.card_id, n: c.name, q: c.qty, b: c.board, f: c.finish || null, c: c.category || "", mv: c.mana_value ?? null, t: c.type_line || "", ci: c.colors || "" })) });
/** A shared deck as it came from the cloud -> { name, format, cover, mine, cards: deck_cards rows without a deck }. */
function shareClean(j) {
  const str = (x, n) => typeof x === "string" ? x.slice(0, n) : "", id = x => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x) ? x : null;
  return { name: str(j.name, 300).trim() || "Shared deck", format: FORMATS.includes(j.format) ? j.format : "casual", cover: id(j.cover), mine: id(j.mine), at: str(j.at, 40),
    cards: (Array.isArray(j.cards) ? j.cards : []).slice(0, 2000).filter(c => c && id(c.id) && str(c.n, 300)).map(c => ({ card_id: c.id, name: str(c.n, 300),
      qty: Math.min(999, Math.max(1, Math.floor(+c.q) || 1)), board: BOARDS.some(b => b[0] === c.b) ? c.b : "main", finish: FINISHES.some(f => f[0] === c.f) ? c.f : null,
      category: str(c.c, 300), mana_value: typeof c.mv === "number" ? c.mv : null, type_line: str(c.t, 200), colors: str(c.ci, 20).replace(/[^WUBRG]/g, "") })) };
}
async function shareRead(id) {
  const { data, error } = await Sync.sb.rpc("shared_deck", { share_id: id });
  if (error) throw new Error(navigator.onLine === false ? "Opening a deck link needs signal." : "Couldn't open that deck link. Try again.");
  return data ? shareClean(data) : null;
}
/** Puts a shared deck's cards in one of your decks, line by line, exactly as they were. */
function shareInto(deckId, s) {
  for (const c of s.cards) {
    const same = deckCards(deckId).find(x => x.card_id === c.card_id && x.board === c.board && (x.finish || null) === c.finish);
    if (same) Store.save("deck_cards", { ...same, qty: same.qty + c.qty });
    else { const { finish, ...rest } = c; Store.save("deck_cards", { ...rest, ...(finish ? { finish } : {}), deck_id: deckId }); }
  }
}

// ------------------------------------------------------------------------------------------------ sending
async function deckShare(id) {
  const d = Store.get("decks", id); if (!d) return;
  if (!deckCards(id).length) return toast("This deck has no cards yet.");
  let url = "";
  const s = sheet(`<div class="shead" style="margin:-14px -18px 14px">Share ${esc(d.name)}</div>
    <div id="sh_b"><div class="empty"><span class="spinner"></span> Making the link…</div></div>`, async e => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    if (a === "send") navigator.share({ title: d.name, url }).catch(() => {});
    else if (a === "copy") shareCopy(url, "Link copied.");
    else if (a === "text") shareCopy(deckText(d, false), "Deck list copied.");
    else if (a === "again") { closeSheet(); deckShare(id); }
    else if (a === "stop") {
      if (!await confirmBox("Turn off this link?", "Anyone who opens it will see that it's no longer shared. Copies people already saved stay theirs.", "Turn off")) return;
      const { error } = await Sync.sb.from("deck_shares").delete().eq("deck_id", id);
      toast(error ? "Couldn't turn the link off. Check your connection and try again." : "Link turned off.");
    }
  });
  const text = `<button class="btn text" data-a="text">${icon("copy")} Copy as text</button>`;
  // the texts need the printings' set and number, which the deck page may not have loaded yet
  if (DV.id !== id || !DV.cards) DV = { ...DV, id, cards: new Map(), asked: null };
  Cards.getMany(deckCards(id).map(c => c.card_id)).then(m => { for (const [k, v] of m) DV.cards?.set(k, v); }).catch(() => {});
  const { data, error } = await Sync.sb.from("deck_shares").upsert(sharePack(d), { onConflict: "user_id,deck_id" }).select("id").single().then(r => r, x => ({ error: x }));
  const box = s.querySelector("#sh_b"); if (!s.isConnected) return;
  if (error) { console.warn("share", error); box.innerHTML = `<p class="warn">Couldn't make the link. ${navigator.onLine === false ? "It needs signal." : "Check your connection and try again."}</p><div class="row wrap" style="justify-content:flex-end">${text}<button class="btn primary" data-a="again">Try again</button></div>`; return; }
  Sync.soon(); url = shareUrl(data.id);
  box.innerHTML = `<p style="margin-top:0">Anyone with this link can see this deck list and save their own copy, with your printings, foils and tags. They never see your collection, prices paid or notes.</p>
    <input id="sh_u" readonly value="${esc(url)}" onclick="this.select()" title="The deck's link">
    <p class="muted small">Your later changes don't show up in the link until you tap Share again. Copies people saved never change.</p>
    <div class="row wrap">${navigator.share ? `<button class="btn primary grow" data-a="send">${icon("share")} Send link</button>` : ""}<button class="btn ${navigator.share ? "" : "primary"} grow" data-a="copy">${icon("copy")} Copy link</button></div>
    <div class="row wrap" style="margin-top:8px">${text}<button class="btn text" data-a="stop">${icon("close")} Turn off link</button></div>`;
}
async function shareCopy(t, said) {
  try { await navigator.clipboard.writeText(t); toast(said); }
  catch { const i = $("#sh_u"); if (i && t === i.value) { i.focus(); i.select(); } toast("Couldn't copy by itself. Select the text and copy it."); }
}

// ------------------------------------------------------------------------------------------------ opening
let SH = { id: null, s: null, err: "", busy: false, cards: new Map() };
async function shareLoad(id) {
  SH = { id, s: null, err: "", busy: true, cards: new Map() }; const me = SH;
  try { me.s = await shareRead(id); if (!me.s) me.err = "gone"; } catch (e) { me.err = e.message; }
  me.busy = false; const show = () => { if (SH === me && route.v === "shared") redrawBehind(); };
  show(); if (!me.s) return;
  me.cards = await Cards.getMany(me.s.cards.map(c => c.card_id)).catch(() => new Map()); show();
}
/** Someone else's deck on a page. S: { s: from shareClean, cards: the looked-up cards }; label above the name; act: what can be done (html); tap: the function (by name) a card's number goes to. */
function shareDeckHtml(S, label, act, tap) {
  const { s, cards } = S, n = xs => xs.reduce((t, c) => t + c.qty, 0), fin = c => rowFin(c, cards.get(c.card_id)), price = c => (Cards.price(cards.get(c.card_id), fin(c)) || 0) * c.qty;
  const main = s.cards.filter(c => c.board === "main"), at = b => s.cards.filter(c => c.board === b), full = [...at("commander"), ...main], worth = full.reduce((t, c) => t + price(c), 0);
  const line = c => { const cd = cards.get(c.card_id), f = fin(c);
    return `<div class="dline" onclick="${tap}(${s.cards.indexOf(c)})"><div class="art" style="background-image:url('${cardImg(c.card_id, "art_crop")}')">${price(c) ? `<span class="badge p">${moneyK(price(c))}</span>` : ""}</div>
      <div class="info"><div class="n">${c.qty > 1 ? `<b class="qx">${c.qty}×</b>` : ""}${cd ? setIcon(cd.setCode) : ""}<span style="overflow:hidden;text-overflow:ellipsis">${esc(c.name)}</span>${finBadge(f)}</div><div style="margin-top:4px">${mana(cd?.manaCost)}${cd ? ` <span class="muted small">${esc((cd.setCode || "").toUpperCase())} #${esc(cd.number)}</span>` : ""}</div>${Sync.user && !s.mine ? `<div class="omrow">${ownMark(cd || { id: c.card_id, name: c.name }, f)}</div>` : ""}</div></div>`; };
  const group = (t, xs) => xs.length ? `<div class="grp"><i class="ms ms-${GROUP_ICON[t] || "multiple"}"></i><div class="t">${esc(t)}</div><div class="r">${n(xs)} card${n(xs) === 1 ? "" : "s"}</div></div>${[...xs].sort((a, b) => a.name.localeCompare(b.name)).map(line).join("")}` : "";
  return `<div class="card-s"><div class="muted small">${label}</div><div style="font-size:24px;font-weight:700;overflow-wrap:anywhere">${esc(s.name)}</div>
      <div class="muted" style="margin:4px 0 14px">${fmtLabel(s.format)} · ${n(full)} cards${worth ? ` · ${moneyK(worth)}` : ""}</div>${act}</div>
    ${group("Commander", at("commander"))}${[...TYPE_ORDER, "Other"].map(t => group(TYPE_PLURAL[t], main.filter(c => typeOf(c.type_line) === t))).join("")}${group("Sideboard", at("side"))}${group("Considering", at("maybe"))}<div style="height:60px"></div>`;
}
V.shared = id => {
  if (SH.id !== id) shareLoad(id);
  if (SH.busy) return `<div class="empty"><span class="spinner"></span> Opening the deck…</div>`;
  const home = `<div style="margin-top:14px"><button class="btn tonal" onclick="go('home')">${Sync.user ? "Home" : "Sign in"}</button></div>`;
  if (SH.err === "gone") return `<div class="empty">${icon("decks")}This deck isn't shared anymore. Ask whoever sent it for a new link.${home}</div>`;
  if (SH.err) return `<div class="empty">${icon("sync")}${esc(SH.err)}<div style="margin-top:14px"><button class="btn primary" onclick="SH.id=null;redraw()">Try again</button></div></div>`;
  const s = SH.s;
  const act = s.mine ? `<p style="margin:0 0 12px">This is your deck, as other people see it from your link.</p><button class="btn primary" style="width:100%" onclick="go('deck','${s.mine}')">Open my deck</button>`
    : Sync.user ? `<button class="btn primary" style="width:100%" onclick="shareSave()">${icon("libadd")} Save to my decks</button><p class="muted small" style="margin:10px 0 0">You get your own copy to change however you like. It doesn't add any cards to your collection.</p>`
    : `<button class="btn primary" style="width:100%" onclick="shareSignIn()">${icon("libadd")} Sign in to save this deck</button><p class="muted small" style="margin:10px 0 0">New here? You can make a free account on the next screen, then you come right back to this deck.</p>`;
  return shareDeckHtml(SH, "Shared deck", act, "shareCard");
};
V.shared.title = () => "Shared deck";
/** Tapping a card: the usual popup, or just its picture for someone who isn't signed in (the popup's buttons need an account). */
function shareCard(i, S = SH) {
  const c = S.s?.cards[i], cd = c && S.cards.get(c.card_id); if (!c) return;
  if (Sync.user && cd) return viewCard(cd, rowFin(c, cd));
  sheet(`<img src="${cardImg(c.card_id)}" alt="${esc(c.name)}" style="display:block;width:min(100%,340px);margin:0 auto;border-radius:4.5%">`, () => closeSheet());
}
function shareSave(s = SH.s) {
  if (!s || !Sync.user) return;
  const d = Store.save("decks", { name: s.name, format: s.format, folder_id: null, ...(s.cover ? { cover_card_id: s.cover } : {}) });
  shareInto(d.id, s); DL.tab = "ideas"; go("deck", d.id, false); toast(`${s.name} is in your decks.`);
}
/** Signing in (or making an account, which can mean a trip to the email app) comes back to the deck. */
const SHARE_WAIT = "sharedDeck";
function shareSignIn() { try { localStorage.setItem(SHARE_WAIT, JSON.stringify({ id: SH.id, at: Date.now() })); } catch { /* private window */ } go("login", null, false); }
/** The deck link someone was on when they went to sign in (within a day), once. */
function shareWaiting() {
  try { const w = JSON.parse(localStorage.getItem(SHARE_WAIT)); localStorage.removeItem(SHARE_WAIT); return w && /^[0-9a-f]{32}$/.test(w.id) && Date.now() - w.at < 864e5 ? w.id : null; } catch { return null; }
}

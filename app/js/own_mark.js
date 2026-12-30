/* Do I own it? One marker, the same everywhere a card is shown, about the exact printing on screen:
     ✓ green  Same printing    you own this very printing (set + number; any language or finish)
     ⧉ gold   Other printing   you own the card, but only in other printings
     ✕ gray   Don't own        no copy in any printing
   Wishlist and list copies never count as owned (isWant). The words name the finish when yours isn't the one shown. */
"use strict";

/** An item line as a card, so the marker can be asked about it. */
const itemAsCard = i => ({ id: i.card_id, name: i.name, setCode: i.set_code, number: i.number });
/** Is this item line the very printing c? key: printKey of c, worked out once by the caller. */
const isPrint = (i, c, key) => i.card_id === c.id || !!(key && printKey(i.set_code, i.number) === key);
const cardKey = c => c.setCode && c.number ? printKey(c.setCode, c.number) : null;
/** What you own of a card { id, name, setCode, number }: copies of this printing, copies of others, and which. */
function ownPrint(c) {
  const o = { here: 0, other: 0, fins: new Map(), prints: new Map() }, key = cardKey(c);
  for (const i of Store.byName(c.name)) {
    if (isWant(i)) continue;
    if (isPrint(i, c, key)) { o.here += i.qty; const f = i.finish || "nonfoil"; o.fins.set(f, (o.fins.get(f) || 0) + i.qty); }
    else { o.other += i.qty; const k = `${(i.set_code || "?").toUpperCase()} #${i.number || "?"}`; o.prints.set(k, (o.prints.get(k) || 0) + i.qty); }
  }
  // the library is still coming down: what's here is right, but "don't own" could be wrong
  o.state = o.here ? "same" : o.other ? "other" : Sync.partial() ? "wait" : "none";
  return o;
}
const OWN_ICON = { same: "checkc", other: "copy", none: "close", wait: "sync" };
const ownFinName = f => (FINISHES.find(x => x[0] === f)?.[1] || f).toLowerCase();
/** Marker text. fin: the finish shown; when you only have the printing in another finish, it says which. */
function ownWords(o, fin = null) {
  if (o.state === "same") return `Same printing ×${o.here}${fin && !o.fins.has(fin) ? `, ${[...o.fins.keys()].map(ownFinName).join(" + ")}` : ""}`;
  if (o.state === "other") { const [first] = o.prints.keys(); return `Other printing ×${o.other} (${first.split(" ")[0]}${o.prints.size > 1 ? ` +${o.prints.size - 1}` : ""})`; }
  return o.state === "wait" ? "Loading your cards" : "Don't own";
}
/** The whole story, for the hover label. */
function ownTip(o) {
  const ps = [...o.prints].map(([k, n]) => `${n}× ${k}`), others = ps.slice(0, 6).join(", ") + (ps.length > 6 ? ` and ${ps.length - 6} more` : "");
  if (o.state === "same") return `You own this printing: ${[...o.fins].map(([f, n]) => `${n} ${ownFinName(f)}`).join(", ")}${o.other ? `. Other printings: ${others}` : ""}`;
  if (o.state === "other") return `You own this card, but not this printing. Yours: ${others}`;
  return o.state === "wait" ? "Your library is still loading" : "You don't own this card in any printing";
}
/** The marker in words, for rows. */
function ownMark(c, fin = null) { const o = ownPrint(c); return `<span class="ownchip om ${o.state}" title="${esc(ownTip(o))}">${icon(OWN_ICON[o.state], "s")} ${esc(ownWords(o, fin))}</span>`; }
/** The same marker for the card popup, with your copies in other printings counted too. */
function ownPop(c, fin = null) { const o = ownPrint(c);
  return `<button class="pchip om ${o.state}" title="${esc(ownTip(o))}" disabled>${icon(OWN_ICON[o.state], "s")} ${esc(ownWords(o, fin))}${o.state === "same" && o.other ? ` <span class="muted">+${o.other} other</span>` : ""}</button>`; }
/** Where your copies of this very printing are: [{ fid, label, icon, deck, qty, fins }], free copies before ones in decks. */
function ownPlaces(c) {
  const m = new Map(), key = cardKey(c), here = route.v === "deck" ? route.arg : null;
  for (const i of Store.byName(c.name)) {
    if (isWant(i) || !isPrint(i, c, key)) continue;
    const f = i.folder_id && Store.get("folders", i.folder_id), fid = f ? f.id : ""; let e = m.get(fid);
    if (!e) { const deck = boxDeck(fid) || null; m.set(fid, e = { fid, deck, qty: 0, fins: new Map(), icon: deck ? "decks" : f ? KIND_ICON[f.kind] || "inbox" : "inbox", label: !f ? "Not in a binder" : !deck ? f.name : deck.id === here ? "This deck's box" : `${deck.name} (deck)` }); }
    const fin = i.finish || "nonfoil"; e.qty += i.qty; e.fins.set(fin, (e.fins.get(fin) || 0) + i.qty);
  }
  return [...m.values()].sort((a, b) => (!!a.deck - !!b.deck) || b.qty - a.qty);
}
/** One marker per place, "Black box ×12", for lists where every row is a printing. Foil copies are pointed out. */
const ownPlaceMarks = c => ownPlaces(c).map(e => { const sp = [...e.fins].filter(([f]) => f !== "nonfoil").map(([f, n]) => n === e.qty ? ownFinName(f) : `${n} ${ownFinName(f)}`).join(", ");
  return `<span class="ownchip om same" title="${esc(`${e.label}: ${[...e.fins].map(([f, n]) => `${n} ${ownFinName(f)}`).join(", ")}`)}">${icon(e.icon, "s")} <span class="opl">${esc(e.label)}</span> <span class="opn">×${e.qty}${sp ? `, ${esc(sp)}` : ""}</span></span>`; }).join("");
/** Printings you own first, otherwise in the order given. */
const ownFirst = ps => { const mine = ps.filter(p => ownPrint(p).here); return mine.length ? [...mine, ...ps.filter(p => !mine.includes(p))] : ps; };
/** On a card picture: just the symbol and how many. ownKey() explains the symbols above a grid. */
function ownBadge(c) { const o = ownPrint(c); if (o.state === "wait") return ""; return `<span class="badge q om ${o.state}" title="${esc(ownTip(o))}">${icon(OWN_ICON[o.state], "s")}${o.here || o.other || ""}</span>`; }
const ownKey = () => `<div class="ownkey">${[["same", "This printing"], ["other", "Other printing"], ["none", "Don't own"]].map(([k, l]) => `<span class="om ${k}">${icon(OWN_ICON[k], "s")} ${l}</span>`).join("")}</div>`;

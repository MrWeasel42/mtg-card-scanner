/* Do I own it? One marker, the same everywhere a card is shown, about the exact printing on screen:
     green    Black box ×12    you own this very printing (set + number; any language or finish), and where it is
     blue     Sauron ×1        the same, but that copy is in another deck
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
/** Marker text when you don't have this printing (when you do, the markers name the places: ownPlaceMarks). */
function ownWords(o) {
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
/** Where your copies of this very printing are: [{ fid, label, icon, deck, qty, fins }]. On a deck's page its own box
    comes first; then free copies, then ones in other decks. skip: an item id to leave out, or a Set of them. only(item): count
    just these copies. */
function ownPlaces(c, skip = null, only = null) {
  const m = new Map(), key = cardKey(c), here = route.v === "deck" ? route.arg : null;
  for (const i of Store.byName(c.name)) {
    if (i.id === skip || skip?.has?.(i.id) || isWant(i) || !isPrint(i, c, key) || (only && !only(i))) continue;
    const f = i.folder_id && Store.get("folders", i.folder_id), fid = f ? f.id : ""; let e = m.get(fid);
    if (!e) { const deck = boxDeck(fid) || null; m.set(fid, e = { fid, deck, at: !deck ? 1 : deck.id === here ? 0 : 2, qty: 0, fins: new Map(), icon: deck ? "decks" : f ? KIND_ICON[f.kind] || "inbox" : "checkc", label: !f ? "" : !deck ? f.name : deck.id === here ? "This deck's box" : `${deck.name} (deck)` }); }
    const fin = i.finish || "nonfoil"; e.qty += i.qty; e.fins.set(fin, (e.fins.get(fin) || 0) + i.qty);
  }
  return [...m.values()].sort((a, b) => a.at - b.at || b.qty - a.qty);
}
/** One marker per place: "Black box ×12", or "2 copies in collection" for copies with no place given. Foils are pointed
    out, and so is the finish when none there is the one shown (fin). max: places named before "+2 more". */
function ownPlaceMarks(c, { fin = null, max = 99, cls = "ownchip", skip = null, only = null } = {}) {
  const ps = ownPlaces(c, skip, only), also = skip ? "Also " : "", tag = (inner, tip, away) => `<span class="${cls} om ${away ? "away" : "same"}" title="${esc(tip)}">${inner}</span>`;
  const tip = e => `${e.label || "In your collection, no place given"}: ${[...e.fins].map(([f, n]) => `${n} ${ownFinName(f)}`).join(", ")}`;
  const one = e => { const sp = [...e.fins].filter(([f]) => f !== "nonfoil" || (fin && !e.fins.has(fin))).map(([f, n]) => n === e.qty ? ownFinName(f) : `${n} ${ownFinName(f)}`).join(", "), end = sp ? `, ${esc(sp)}` : "";
    return tag(`${icon(e.icon, "s")} <span class="opl">${also}${e.label ? esc(e.label) : `${e.qty} cop${e.qty === 1 ? "y" : "ies"} in collection${end}`}</span>${e.label ? ` <span class="opn">×${e.qty}${end}</span>` : ""}`, tip(e), e.at === 2); };
  const rest = ps.slice(max);
  return ps.slice(0, max).map(one).join("") + (rest.length ? tag(`+${rest.length} more`, rest.map(tip).join("; "), rest.every(e => e.at === 2)) : "");
}
/** The marker in words, for rows: where your copies are, or that you have other printings, or none.
    swap: what tapping "Other printing" does (deck lines), or "" for a marker that's only read. */
const OWN_ROW_MAX = 2;
function ownMark(c, fin = null, swap = "") { const o = ownPrint(c);
  if (swap && o.state === "other") return `<span class="oms"><button class="ownchip om other tap" title="${esc(ownTip(o))}. Click to use one of yours in this deck" onclick="event.stopPropagation();${swap}">${icon(OWN_ICON.other, "s")} ${esc(ownWords(o))}</button></span>`;
  return `<span class="oms">${o.state === "same" ? ownPlaceMarks(c, { fin, max: OWN_ROW_MAX }) : `<span class="ownchip om ${o.state}" title="${esc(ownTip(o))}">${icon(OWN_ICON[o.state], "s")} ${esc(ownWords(o))}</span>`}${swap ? "" : window.proxMark?.(c.name) || ""}</span>`; }
/** The same markers for the card popup, with your copies in other printings counted too. skip: the item the popup is
    about, whose own place is already shown there. */
function ownPop(c, fin = null, skip = null) { const o = ownPrint(c), chip = (st, words) => `<span class="pchip om ${st}" title="${esc(ownTip(o))}">${icon(OWN_ICON[st], "s")} ${esc(words)}</span>`;
  return (o.state === "same" ? ownPlaceMarks(c, { fin, max: 3, cls: "pchip", skip }) + (o.other ? chip("other", `Other printings ×${o.other}`) : "") : chip(o.state, ownWords(o))) + (window.proxMark?.(c.name, "pchip") || ""); }
/** Do the row markers already name this place (a folder id), with enough copies of the printing for the deck line? */
const ownSays = (c, qty, fid) => ownPrint(c).here >= qty && ownPlaces(c).slice(0, OWN_ROW_MAX).some(e => e.fid === fid);
/** Printings you own first, otherwise in the order given. */
const ownFirst = ps => { const mine = ps.filter(p => ownPrint(p).here); return mine.length ? [...mine, ...ps.filter(p => !mine.includes(p))] : ps; };
/** On a card picture: just the symbol and how many. ownKey() explains the symbols above a grid. */
function ownBadge(c) { const o = ownPrint(c); if (o.state === "wait") return ""; return `<span class="badge q om ${o.state}" title="${esc(ownTip(o))}">${icon(OWN_ICON[o.state], "s")}${o.here || o.other || ""}</span>`; }
const ownKey = () => `<div class="ownkey">${[["same", "This printing"], ["other", "Other printing"], ["none", "Don't own"]].map(([k, l]) => `<span class="om ${k}">${icon(OWN_ICON[k], "s")} ${l}</span>`).join("")}</div>`;

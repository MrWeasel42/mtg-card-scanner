/* Your proxies: which stand-in cards you have, in a deck or spare. They are not part of the collection: nothing here touches
   items, so they never count as owned, in totals, in value or for friends.
   The list is rows of the synced "logs" table (kind "proxy", data { name, card_id, qty }), one for each card: qty is every proxy you
   have of it, also the ones in decks. Which deck has them is on the deck's lines (deck_cards.proxies, see proxOf). What's left is
   spare. A proxy marked in a deck counts as had without being on the list; when it leaves the deck it goes on it (proxKeep). */
"use strict";

const PX = { ver: -1, list: null, decks: null, hold: false, q: "" };
/** Both sides by card name, worked out again only after a change. */
function proxLook() {
  if (PX.ver === Store.ver) return PX;
  PX.list = new Map(); PX.decks = new Map();
  for (const l of Store.rows("logs")) if (l.kind === "proxy" && l.data?.name) { const was = PX.list.get(l.data.name); if (!was || l.data.qty > was.data.qty) PX.list.set(l.data.name, l); }      // two devices can both have made one
  for (const c of Store.rows("deck_cards")) { const n = proxOf(c); if (n && Store.get("decks", c.deck_id)) (PX.decks.get(c.name) || PX.decks.set(c.name, []).get(c.name)).push({ c, n }); }
  PX.ver = Store.ver; return PX;
}
/** The deck lines with proxies of a card: [{ c, n }], and how many that is. */
function proxLines(name) { return proxLook().decks.get(name) || []; }
function proxIn(name) { return proxLines(name).reduce((t, x) => t + x.n, 0); }
/** Every proxy you have of a card. */
function proxHave(name) { return Math.max(proxLook().list.get(name)?.data.qty || 0, proxIn(name)); }
/** The ones that aren't in a deck. */
function proxFree(name) { return proxHave(name) - proxIn(name); }
/** You have n proxies of a card (never fewer than are in decks). */
function proxSet(name, n, card_id) {
  n = Math.max(n, proxIn(name)); const rows = Store.rows("logs").filter(l => l.kind === "proxy" && l.data?.name === name), [row, ...more] = rows;
  for (const l of n ? more : rows) Store.remove("logs", l.id);
  if (n && !(row && row.data.qty === n && !more.length)) Store.save("logs", { ...(row || {}), kind: "proxy", day: row?.day || localDay(), data: { ...(row?.data || {}), name, card_id: row?.data.card_id || card_id || proxLines(name)[0]?.c.card_id, qty: n } });
}
/** Called before a deck line loses proxies: you still have them, so they go on the list. Not for an undo. */
function proxKeep(c) { if (!PX.hold && proxOf(c) && Store.get("decks", c.deck_id)) proxSet(c.name, proxHave(c.name), c.card_id); }
/** Run an undo: what it takes out of decks was never there. */
function proxHold(fn) { const was = PX.hold; PX.hold = true; try { return fn(); } finally { PX.hold = was; } }

/** Put spare proxies in a deck line, as many as it still needs. Returns how many went in. */
function proxUse(id, n = Infinity) {
  const c = Store.get("deck_cards", id), k = c ? Math.min(n, proxFree(c.name), proxNeed(c)) : 0;
  if (k > 0) Store.save("deck_cards", { ...c, proxies: proxOf(c) + k });
  return Math.max(0, k);
}
/** Copies of a line you neither own nor have a proxy in place of. */
function proxNeed(c) { const d = c.board !== "maybe" && Store.get("decks", c.deck_id); return d ? lineMiss(d, c) : 0; }
/** Spare proxies a deck line could use. */
function proxFits(c) { const free = proxFree(c.name); return free ? Math.min(free, proxNeed(c)) : 0; }
function proxDeckFits(id) { const left = new Map(); return deckCards(id).reduce((t, c) => { const free = left.get(c.name) ?? proxFree(c.name), k = free ? Math.min(free, proxNeed(c)) : 0; left.set(c.name, free - k); return t + k; }, 0); }
const proxN = n => `${n} ${n === 1 ? "proxy" : "proxies"}`;
function proxUseTap(id) { const c = Store.get("deck_cards", id), k = proxUse(id); if (!k) return; redraw(); toastAct(`${k > 1 ? proxN(k) : "Your proxy"} of ${c.name} is in the deck.`, "Undo", () => { proxBack([c]); }); }
function proxUseAll(id) {
  const was = deckCards(id), k = was.reduce((t, c) => t + proxUse(c.id), 0); if (!k) return;
  redraw(); toastAct(`${proxN(k)} put in the deck.`, "Undo", () => proxBack(was));
}
function proxBack(was) { proxHold(() => { for (const c of was) { const now = Store.get("deck_cards", c.id); if (now && proxOf(now) !== proxOf(c)) Store.save("deck_cards", { ...now, proxies: c.proxies || 0 }); } }); redraw(); }

/** The marker for spare proxies, beside "do I own it". */
function proxMark(name, cls = "ownchip") { const n = proxFree(name); return n ? `<span class="${cls} prox" title="${n === 1 ? "You have a proxy of this card that isn't" : `You have ${n} proxies of this card that aren't`} in a deck">${icon("copy", "s")} Spare ${n === 1 ? "proxy" : `proxies ×${n}`}</span>` : ""; }
/** On a deck line that needs one: tap to use it. */
function proxTap(c) { const n = proxFits(c); return n ? `<button class="ownchip prox tap" title="You have a proxy of this card that isn't in a deck. Click to put it in this one" onclick="event.stopPropagation();proxUseTap('${c.id}')">${icon("copy", "s")} Use my ${n === 1 ? "proxy" : `${n} proxies`}</button>` : ""; }

// ------------------------------------------------------------------------------------------------ adding
function proxAdd(c, n = 1) { proxSet(c.name, proxHave(c.name) + n, c.id); }
/** One more, from a card popup. */
function proxAddTap(c) { proxAdd(c); toastAct(`${c.name}: ${proxN(proxHave(c.name))}. Not in your collection.`, "Undo", () => { proxSet(c.name, proxHave(c.name) - 1); redrawBehind(); }); redrawBehind(); }
function proxFind() { cardFind({ title: "Which proxy do you have?", keepOpen: true, onPick: c => { proxAdd(c); redrawBehind(); } }); }
/** A pasted list -> [{ name, set, num, qty }]. Headings and comments are skipped. */
function proxRead(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const s = raw.trim().replace(/^SB:\s*/i, "").replace(/\s#.*$/, "").replace(/\*[A-Z]+\*/gi, "").trim(), head = s.replace(/[\[\]:()]/g, " ").replace(/\s\d+\s*$/, "").trim().toLowerCase();
    if (!s || /^(\/\/|#)/.test(s) || (!/^\d/.test(s) && (DECK_HEADS[head] || TYPE_HEADS.test(head)))) continue;
    const m = s.match(/^(?:(\d+)x?\s+)?(.+?)(?:\s+[(\[]([A-Za-z0-9]{2,6})[)\]]\s*([\w★\-]+)?)?$/); if (m) out.push({ qty: Math.max(1, +m[1] || 1), name: m[2].trim(), set: m[3], num: m[4] });
  }
  return out;
}
async function proxPaste() {
  const t = await askLong("Paste your proxies, one card per line (4 Badlands), or a deck link"); if (!t?.trim()) return;
  const lines = proxRead((await listFromBox(t)).text || ""); if (!lines.length) return;
  toast("Reading the list…"); const missed = await importResolve(lines), was = new Map(), found = lines.filter(l => l.c);
  for (const l of found) { if (!was.has(l.c.name)) was.set(l.c.name, proxHave(l.c.name)); proxAdd(l.c, l.qty); }
  redraw(); const n = found.reduce((s, l) => s + l.qty, 0), lost = missed.length ? ` Couldn't find: ${missed.slice(0, 5).join(", ")}${missed.length > 5 ? "…" : ""}.` : "";
  if (!n) return toast(lost.trim(), 7000);
  toastAct(`Added ${proxN(n)}.${lost}`, "Undo", () => { for (const [name, k] of was) proxSet(name, k); redraw(); });
}
function proxStep(el, by) { const name = el.closest("[data-prox]").dataset.prox; proxSet(name, proxHave(name) + by); redraw(); }
function proxShow(el) { const n = el.closest("[data-prox]").dataset; Cards.get(n.card).then(c => c ? viewCard(c) : toast("Couldn't look it up. Try again in a moment.")).catch(() => toast("Couldn't look it up. Try again in a moment.")); }

// ------------------------------------------------------------------------------------------------ the page
function proxNames() { const { list, decks } = proxLook(); return [...new Set([...list.keys(), ...decks.keys()])].sort((a, b) => a.localeCompare(b)); }
function proxCard(name) { return proxLook().list.get(name)?.data.card_id || proxLines(name)[0]?.c.card_id || ""; }
V.proxies = () => {
  if (Sync.partial()) return `<div class="empty">${partialNote().replace('class="row"', 'class="row center"')}</div>`;
  const names = proxNames(), sum = f => names.reduce((t, n) => t + f(n), 0), have = sum(proxHave), free = sum(proxFree), q = PX.q.trim().toLowerCase(), xs = names.filter(n => !q || n.toLowerCase().includes(q) || nameHas(n, q));
  const row = name => { const n = proxHave(name), spare = proxFree(name), by = new Map(); for (const { c, n: k } of proxLines(name)) by.set(c.deck_id, (by.get(c.deck_id) || 0) + k);
    return `<div class="li" data-prox="${esc(name)}" data-card="${esc(proxCard(name))}"><div class="thumb" style="background-image:url('${esc(cardImg(proxCard(name)))}')" onclick="proxShow(this)"></div><div class="grow" style="min-width:0"><div class="t1" onclick="proxShow(this)">${esc(name)}</div>
      <div class="omrow">${spare ? `<span class="ownchip prox">${icon("copy", "s")} ${n > 1 ? `${spare} spare` : "Spare"}</span>` : ""}${[...by].map(([id, k]) => `<button class="ownchip om away tap" title="Open this deck" onclick="go('deck','${id}')">${icon("decks", "s")} <span class="opl">${esc(Store.get("decks", id).name)}</span>${n > 1 ? ` <span class="opn">×${k}</span>` : ""}</button>`).join("")}</div></div>
      <div class="q"><button class="ib" onclick="proxStep(this,-1)" title="${spare ? "One less" : "All in decks: take one out of its deck first"}" ${spare ? "" : "disabled"}>${icon("remove")}</button><b>${n}</b><button class="ib" onclick="proxStep(this,1)" title="One more">${icon("add")}</button></div></div>`; };
  return `${names.length ? `<div class="card-s" style="text-align:center"><div style="font-size:26px;font-weight:700">${proxN(have)}</div><div class="muted">${have - free} in decks · ${free} spare · not in your collection</div></div>` : ""}
    <div class="row wrap" style="gap:10px;margin:14px 0"><button class="btn tonal grow" onclick="proxFind()">${icon("add")} Add a proxy</button><button class="btn outline grow" onclick="proxPaste()">${icon("upload")} Paste a list</button></div>
    ${names.length > 10 ? `<div class="searchbar" style="margin-bottom:12px">${icon("search")}<input id="pxq" placeholder="Search proxies" value="${esc(PX.q)}" autocomplete="off"></div>` : ""}
    ${xs.length ? `<div class="list">${xs.map(row).join("")}</div>` : `<div class="empty">${icon("copy")}${names.length ? "No proxies match." : "No proxies yet. Add the ones you have, and your decks will offer them for cards you don't own. They never count toward your collection."}</div>`}<div style="height:40px"></div>`;
};
V.proxies.title = () => "My proxies";
V.proxies.after = () => { const i = $("#pxq"); if (i) { let t; i.oninput = () => { clearTimeout(t); t = setTimeout(() => { PX.q = i.value; redraw(); }, 200); }; } };
function proxOpen() { go("proxies"); }

// ------------------------------------------------------------------------------------------------ scanned cards marked as proxies (x.proxy on the scan list)
const scanProxChip = `<span class="ownchip prox" title="It goes to My proxies, not your collection">${icon("copy", "s")} Proxy</span>`;
const scanProxN = () => SC.list.reduce((t, x) => t + (x.proxy ? x.qty : 0), 0);
const scanProxSay = (n, dest) => dest === "trade" ? `The ${n > 1 ? `${n} proxies stay` : "proxy stays"} on the scan list.` : dest === "wishlist" ? `That includes the real ${n > 1 ? `cards for your ${n} proxies` : "card for your proxy"}.` : n === 1 ? "1 is a proxy. It goes to My proxies, not your collection." : `${n} are proxies. They go to My proxies, not your collection.`;
function scanProxAdd() { for (const x of SC.list) if (x.proxy) proxAdd(x.c, x.qty); }
/** A card in the collection turns out to be a proxy: one copy goes off it and on this list. In a deck's box, it stays in that deck as a proxy. */
function proxFromItem(i, n = 1) {
  const d = boxDeck(i.folder_id), was = proxHave(i.name); n = Math.min(n, i.qty);
  n < i.qty ? Store.save("items", { ...i, qty: i.qty - n }) : Store.remove("items", i.id); proxSet(i.name, was + n, i.card_id);
  const rows = d ? deckCards(d.id).filter(c => c.name === i.name).sort((a, b) => (b.card_id === i.card_id) - (a.card_id === i.card_id)) : []; let left = n; for (const c of rows) if (left) left -= proxUse(c.id, left);
  snapValue(); redraw();
  toastAct(`${n > 1 ? `${n} copies` : "1 copy"} of ${i.name} moved to My proxies${d && left < n ? `, still in ${d.name}` : ""}.`, "Undo", () => { proxBack(rows); proxSet(i.name, was); const now = Store.get("items", i.id);
    Store.save("items", now ? { ...now, qty: now.qty + n } : { ...i, qty: n, deleted: false }); snapValue(); redraw(); });
}

/* A card you wanted comes in: it goes off the wishlist by itself.
   wishGot is called for every copy that's really added (addCopies in ui.js, + on the edit screen in views_library.js), never for moving, editing or
   syncing a card. The same printing (set, number, finish and language) comes off right away, one for each copy added. The same card in another printing
   is asked about: those questions are rows of the synced "logs" table (kind "wishask", data.cards = [{ name, set_code…, qty, w: [wishlist line ids] }]), so
   a session of 1,000 cards is one list, on any device, until it's answered. Cards added on the PC or the sorter go through wish_added in
   supabase/migrations/20261231230000_wish_added.sql, which has the same rules: change them together.  node --test tools/app-check/wish_got.test.js */
"use strict";
const WL = { log: [], asks: [], took: [], timer: 0 };
const wlFin = i => i.finish || "nonfoil";
const wlKey = i => [i.name, (i.set_code || "").toUpperCase(), i.number || "", wlFin(i), i.lang || "en"].join("|");
const wlLess = (x, n) => n < x.qty ? Store.save("items", { ...x, qty: x.qty - n }) : Store.remove("items", x.id);

/** qty copies like line i were added. only: Map(wishlist line id -> copies that may come off), for an import that brings wishlist cards of its own. */
function wishGot(i, qty, only = null) {
  if (!(qty > 0) || isWant(i)) return;
  const lines = Store.byName(i.name).filter(x => isWish(x) && x.qty > 0 && (!only || only.get(x.id) > 0)), key = wlKey(i); if (!lines.length) return;
  let left = qty;
  for (const x of lines) if (wlKey(x) === key) {
    const n = Math.min(left, x.qty, only ? only.get(x.id) : Infinity); if (n <= 0) break;
    left -= n; only?.set(x.id, only.get(x.id) - n); wlLess(x, n); WL.took.push([x, n]); WL.log.push({ row: x, n });
  }
  const w = lines.filter(x => wlKey(x) !== key).map(x => x.id);
  if (left > 0 && w.length) { const a = { name: i.name, card_id: i.card_id, set_code: i.set_code, set_name: i.set_name || "", number: i.number, finish: wlFin(i), lang: i.lang || "en", qty: left, w }; WL.asks.push(a); WL.log.push({ ask: a }); }
  clearTimeout(WL.timer); WL.timer = setTimeout(wlFlush, 0);
}
/** Everything added in one go is said once and asked once. */
function wlFlush() {
  clearTimeout(WL.timer); const took = WL.took, m = new Map(); WL.took = [];
  for (const a of WL.asks) { const w = a.w.filter(id => Store.get("items", id)); if (!w.length) continue; const k = wlKey(a), at = m.get(k); if (at) { at.qty += a.qty; at.w = [...new Set([...at.w, ...w])]; } else m.set(k, { ...a, w }); }
  WL.asks = [];
  if (m.size) Store.save("logs", { kind: "wishask", day: localDay(), data: { cards: [...m.values()] } });
  if (took.length) { const names = new Set(took.map(([x]) => x.name)), n = took.reduce((t, [, k]) => t + k, 0), x = Store.get("items", took.at(-1)[0].id);
    wlSay(names.size > 1 ? `Took ${n} cards off your wishlist.` : `Took ${n > 1 ? `${n}× ` : ""}${took[0][0].name} off your wishlist${x ? ` (${x.qty} still on it)` : ""}.`); }
  if (took.length || m.size) { if (route.v === "wishcheck" || (route.v === "folder" && isWish({ folder_id: route.arg }))) redrawBehind(); wlBar(); }
}
/** Goes behind the message that says what was added, when there is one. */
function wlSay(t) { const el = $("#toast"); if (!el || el.hidden || el.classList.contains("out") || !el.textContent) return toast(t); const b = el.querySelector(".tact"), s = document.createTextNode((/[.!?]$/.test(b ? "" : el.textContent) ? " " : ". ") + t); b ? el.insertBefore(s, b) : el.append(s); }

// ---- undo: const at = wishMark(); …add…; undo.wish = wishSince(at); and later wishBack(undo.wish)
function wishMark() { return WL.log.length; }
function wishSince(at) { return WL.log.slice(at); }
/** The added cards were taken back out: the wishlist gets its copies back, and nothing is asked anymore. asked: only that (the wishlist is back already). */
function wishBack(log, asked = false) {
  const gone = new Map();
  for (const { row, n, ask } of log || []) {
    if (ask) { const j = WL.asks.indexOf(ask); if (j >= 0) WL.asks.splice(j, 1); else gone.set(wlKey(ask), (gone.get(wlKey(ask)) || 0) + ask.qty); }
    else { WL.took = WL.took.filter(t => t[0] !== row); if (!asked) { const now = Store.get("items", row.id); Store.save("items", now ? { ...now, qty: now.qty + n } : { ...row, qty: n, deleted: false }); } }
  }
  if (gone.size) for (const l of wlRows().sort((a, b) => a.updated_at < b.updated_at ? 1 : -1)) wlKeep(l, l.data.cards.map(c => { const k = wlKey(c), n = Math.min(c.qty, gone.get(k) || 0); if (n) gone.set(k, gone.get(k) - n); return { ...c, qty: c.qty - n }; }).filter(c => c.qty > 0));
  wlBar();
}

// ------------------------------------------------------------------------------------------------ the questions
const wlRows = () => Store.rows("logs").filter(l => l.kind === "wishask" && Array.isArray(l.data?.cards));
function wlKeep(l, cards) { if (JSON.stringify(cards) === JSON.stringify(l.data.cards)) return; cards.length ? Store.save("logs", { ...l, data: { ...l.data, cards } }) : Store.remove("logs", l.id); }
/** What's still to answer: { k, a: what you added, x: the wishlist line, n: how many would come off }. */
function wishAsks() {
  const m = new Map();
  for (const l of wlRows()) for (const a of l.data.cards) for (const id of a.w || []) {
    const x = Store.get("items", id); if (!x || !isWish(x) || !(x.qty > 0)) continue;
    const k = `${wlKey(a)}|${id}`, at = m.get(k); if (at) at.got += a.qty; else m.set(k, { k, a, x, got: a.qty });
  }
  return [...m.values()].map(r => ({ ...r, n: Math.min(r.got, r.x.qty) })).sort((a, b) => a.a.name.localeCompare(b.a.name));
}
/** Answers these questions: take = off the wishlist, else it stays. */
function wishAnswer(ks, take) {
  const all = wishAsks(), rs = all.filter(r => !ks || ks.includes(r.k)); if (!rs.length) return wlBar();
  const done = new Set(rs.map(r => r.k)), was = { items: [], logs: wlRows() }; let n = 0;
  if (take) for (const r of rs) { const x = Store.get("items", r.x.id); if (!x) continue; const k = Math.min(r.n, x.qty); was.items.push([x, k]); wlLess(x, k); n += k; }
  for (const l of was.logs) wlKeep(l, l.data.cards.map(c => ({ ...c, w: (c.w || []).filter(id => !done.has(`${wlKey(c)}|${id}`)) })).filter(c => c.w.length));
  if (["wishcheck", "folder", "card", "collection"].includes(route.v)) redrawBehind(); wlBar();
  const one = rs.length === 1 && rs[0].x.name;
  toastAct(take ? `Took ${one ? `${n > 1 ? `${n}× ` : ""}${one}` : `${n} cards`} off your wishlist.` : `${one || `${rs.length} cards`} ${one ? "stays" : "stay"} on your wishlist.`, "Undo", () => {
    for (const [x, k] of was.items) { const now = Store.get("items", x.id); Store.save("items", now ? { ...now, qty: now.qty + k } : { ...x, qty: k, deleted: false }); }
    for (const l of was.logs) if (Store.data.logs.get(l.id) !== l) Store.save("logs", { ...l, deleted: false });
    redrawBehind(); wlBar(); });
}
const wlPrint = i => `${setIcon(i.set_code)} ${esc((i.set_code || "").toUpperCase())} #${esc(i.number || "")}`;
/** The words that tell the two apart: the finish and language too, when that's what differs. */
const wlWhich = (i, o) => `${wlPrint(i)}${wlFin(i) !== wlFin(o) ? ` ${ownFinName(wlFin(i))}` : wlFin(i) === "nonfoil" ? "" : ` ${ownFinName(wlFin(i))}`}${(i.lang || "en") === (o.lang || "en") ? "" : ` (${esc((i.lang || "en").toUpperCase())})`}`;
const wlTake = r => r.x.qty > r.n ? `Take ${r.n} off` : r.n > 1 ? `Take all ${r.n} off` : "Take it off";
const wlLater = () => { try { return new Set(JSON.parse(lsGet("wishLater", "[]"))); } catch { return new Set(); } };

/** The message on top of any page. It stays until it's answered or put off; put off, it's still on the wishlist page. */
function wlBar() {
  const old = $("#wishbar"), off = !Sync.user || Sync.partial() || ["life", "login", "shared", "friend", "wishcheck"].includes(route.v), rs = off ? [] : wishAsks(), later = rs.length && wlLater();
  if (!rs.length || rs.every(r => later.has(r.k))) return old?.remove();
  const d = old || document.createElement("div"), r = rs[0], many = rs.length > 1; d.id = "wishbar"; d.setAttribute("role", "status");
  d.innerHTML = `${many ? icon("wish") : `<span class="thumb" style="background-image:url('${esc(cardImg(r.x.card_id))}')"></span>`}<div class="grow"><b>${many ? `${rs.length} cards you added are on your wishlist in another printing` : `${esc(r.a.name)} is on your wishlist in another printing`}</b>
    <div class="small">${many ? "Choose which ones to take off." : `You added ${wlWhich(r.a, r.x)}. You want ${r.x.qty > 1 ? `${r.x.qty}× ` : ""}${wlWhich(r.x, r.a)}.`}</div>
    <div class="row">${many ? `<button class="btn primary" data-w="see">Go through them</button><button class="btn text" data-w="later" title="They stay on your wishlist page until you answer">Later</button>` : `<button class="btn primary" data-w="take">${wlTake(r)}</button><button class="btn tonal" data-w="keep">Keep it</button>`}</div></div>
    ${many ? "" : `<button class="ib" data-w="later" title="Later. It stays on your wishlist page until you answer">${icon("close")}</button>`}`;
  d.onclick = e => { const a = e.target.closest("[data-w]")?.dataset.w; if (!a) return;
    if (a === "take" || a === "keep") return wishAnswer([r.k], a === "take");
    if (a === "later") { lsSet("wishLater", JSON.stringify(rs.map(x => x.k))); return wlBar(); }
    closeSheet(); go("wishcheck"); };
  if (!old) document.body.appendChild(d);
}
Sync.on(() => { if (Sync.busy) return; if (route.v === "wishcheck") { const n = wishAsks().length; if (n !== WL.shown || !n) redrawBehind(); } wlBar(); });
/** On top of a wishlist, for the ones put off. */
function wlNote() { const n = wishAsks().length; return n ? `<div class="card-s" onclick="go('wishcheck')" style="cursor:pointer;display:flex;align-items:center;gap:14px">${icon("wish")}<div class="grow">You added ${n === 1 ? "a card" : `${n} cards`} from your wishlist in another printing. Take ${n === 1 ? "it" : "them"} off?</div>${icon("chev")}</div>` : ""; }

V.wishcheck = () => { if (Sync.partial()) return partialNote(); const rs = wishAsks(); WL.shown = rs.length; const pic = i => `<span class="thumb" style="background-image:url('${esc(cardImg(i.card_id))}')"></span>`;
  if (!rs.length && Sync.busy) return `<div class="empty"><span class="spinner"></span><br>Checking…</div>`;      // cards added on the PC a moment ago
  if (!rs.length) return `<div class="empty">${icon("check")}Nothing to check. Cards you add in another printing than the one on your wishlist show up here.<div style="margin-top:14px"><button class="btn tonal" onclick="go('folder','${esc(folders("wishlist")[0]?.id || "all")}')">Open my wishlist</button></div></div>`;
  return `<p class="muted">You added these cards, but not in the printing you wanted. Cards added in the same printing came off your wishlist already.</p>
    ${rs.length > 1 ? `<div class="chips" style="margin-bottom:10px"><button class="btn tonal" onclick="wishAnswer(null,true)">Take all ${rs.length} off</button><button class="btn outline" onclick="wishAnswer(null,false)">Keep them all</button></div>` : ""}
    <div class="divs">${rs.map((r, j) => `<div class="wlrow"><div class="wlpair"><div>${pic(r.a)}<div><span class="muted small">Added${r.got > 1 ? ` ${r.got}×` : ""}</span><br>${wlWhich(r.a, r.x)}</div></div><div>${pic(r.x)}<div><span class="muted small">On your wishlist${r.x.qty > 1 ? ` ${r.x.qty}×` : ""}</span><br>${wlWhich(r.x, r.a)}</div></div></div>
      <div class="grow"><b>${esc(r.a.name)}</b><div class="row"><button class="btn primary" data-k="${esc(r.k)}" onclick="wishAnswer([this.dataset.k],true)">${wlTake(r)}</button><button class="btn tonal" data-k="${esc(r.k)}" onclick="wishAnswer([this.dataset.k],false)">Keep it</button></div></div></div>`).join("")}</div>`; };
V.wishcheck.title = () => "Other printings";

/* Extras: binder pages, collection value history, wishlist price alerts, QR labels, extras to sell or trade,
   trade history and game records (life counter decks + win rates). History lives in the synced "logs" table. */
"use strict";

const APP_URL = "https://schmidt-tcg.vercel.app/";
const logs = kind => Store.rows("logs").filter(l => l.kind === kind);
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* full */ } };

// ------------------------------------------------------------------------------------------------ value history
/** Once a day (and whenever it changes): the collection's total value, so the history chart has a point per day. */
function snapValue() {
  if (Sync.partial()) return;                                       // a half-downloaded library would put a dip in the chart
  const coll = Store.rows("items").filter(i => !isWant(i));
  const cards = coll.reduce((t, i) => t + i.qty, 0); if (!cards) return;
  const value = Math.round(coll.reduce((t, i) => t + (i.price || 0) * i.qty, 0) * 100) / 100;
  const day = localDay(), ex = logs("value").find(l => l.day === day);
  if (ex && Math.abs((ex.data?.value || 0) - value) < 0.01 && ex.data?.cards === cards) return;
  Store.save("logs", { ...(ex || {}), kind: "value", day, data: { value, cards } });
}
function valueSeries() {
  const m = new Map();
  for (const l of logs("value").sort((a, b) => (a.updated_at || "").localeCompare(b.updated_at || ""))) m.set(l.day, l.data || {});
  const s = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, d]) => ({ day, v: d.value || 0, n: d.cards || 0 }));
  return valueBackfill(s);
}
const dayNum = d => Date.parse(d + "T00:00Z") / 864e5, dayOf = n => new Date(n * 864e5).toISOString().slice(0, 10);
/** Cards count from the day you got them (acquired_at), not the day they were typed in. The saved points don't have them yet
    on those days, so they're added here, and the chart starts at the oldest such day. Nobody stores what a card was worth on
    a day in the past, so it's an estimate: a straight line from what it was worth when you got it (gotWorth) to today's price. Those points have est: true. */
function valueBackfill(s) {
  const today = localDay(), first = s.length ? s[0].day : today;
  const own = Store.rows("items").filter(i => i.acquired_at && !isWant(i)).map(i => { const at = i.added_at || i.created_at, added = at ? localDay(new Date(at)) : today, now = i.price ?? i.purchase_price ?? 0;
    return { got: i.acquired_at, added, a: dayNum(i.acquired_at), b: dayNum(added), qty: i.qty, now, paid: gotWorth(i) }; });
  for (const t of logs("trade")) for (const x of t.data?.give || []) for (const o of x.lots || []) if (o.got)      // traded away since: you still had them back then
    own.push({ got: o.got, added: o.added, a: dayNum(o.got), b: dayNum(o.added), qty: o.qty, now: o.price ?? o.start ?? 0, paid: o.start ?? 0 });
  own.splice(0, own.length, ...own.filter(o => o.got < o.added));
  if (!own.length) return s;
  const plus = (day, all) => { const n = dayNum(day); let v = 0, c = 0;
    for (const o of own) if (o.got <= day && (all || day < o.added)) { v += (o.paid + (o.now - o.paid) * Math.min(1, (n - o.a) / (o.b - o.a))) * o.qty; c += o.qty; }
    return { v, c }; };
  const old = own.filter(o => o.got < first), days = new Set(old.map(o => o.got));
  if (old.length) { const from = Math.min(...old.map(o => o.a)), to = dayNum(first), step = Math.max(7, Math.ceil((to - from) / 100)); for (let n = from; n < to; n += step) days.add(dayOf(n)); }
  const before = [...days].sort().map(day => { const p = plus(day, true); return { day, v: p.v, n: p.c, est: true }; });
  return [...before, ...s.map(x => { const p = plus(x.day, false); return p.c ? { day: x.day, v: x.v + p.v, n: x.n + p.c, est: true } : x; })];
}
let VH = { range: lsGet("vhRange", "3m"), pts: [] };
function vhRange(r) { VH.range = r; lsSet("vhRange", r); redraw(); }
const vhDate = (d, o) => new Date(d + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", ...o });
const vhSign = (v, f) => (v >= 0 ? "+" : "−") + f(Math.abs(v)), vhMoney = v => "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Round dollar lines for the left axis. Starts at $0 when the value moved a lot, and zooms in when it barely moved. */
function vhYTicks(lo, hi) {
  if (lo < hi * 0.6) lo = 0; else if (hi - lo < hi * 0.002) { const m = Math.max(hi * 0.001, 0.05); lo = Math.max(0, lo - m); hi += m; }
  const raw = (hi - lo) / 4 || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find(k => k * p >= raw * 0.999) * p;
  const a = Math.floor(lo / step + 1e-9), b = Math.max(a + 1, Math.ceil(hi / step - 1e-9));
  const label = v => step >= 100 && v >= 1000 ? "$" + +(v / 1000).toFixed(2) + "K" : "$" + v.toLocaleString("en-US", step % 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
  return Array.from({ length: b - a + 1 }, (_, i) => ({ v: (a + i) * step, label: label((a + i) * step) }));
}
/** Dates for the bottom axis: days or weeks counted back from the newest point, or the first of the month on a long range. */
function vhXTicks(t0, t1) {
  const span = t1 - t0, out = [];
  if (span <= 98) { const step = span <= 7 ? 1 : span <= 14 ? 2 : span <= 49 ? 7 : 14; for (let n = t1; n >= t0; n -= step) out.unshift({ n, label: vhDate(dayOf(n)) }); return out; }
  const mo = span / 30.4, step = mo <= 7 ? 1 : mo <= 14 ? 2 : mo <= 21 ? 3 : mo <= 42 ? 6 : 12 * Math.ceil(mo / 84), [y, m] = dayOf(t0).split("-").map(Number);
  let last = 0;
  for (let k = Math.ceil((y * 12 + m - 1) / step) * step; ; k += step) {
    const yy = Math.floor(k / 12), day = `${yy}-${String(k % 12 + 1).padStart(2, "0")}-01`, n = dayNum(day); if (n > t1) break; if (n < t0) continue;
    out.push({ n, label: vhDate(day, { day: undefined, ...(yy !== last ? { year: "numeric" } : {}) }) }); last = yy;
  }
  return out;
}
function valueChart() {
  const all = valueSeries(), days = { "1m": 30, "3m": 91, "1y": 365 }[VH.range], cut = days ? localDay(new Date(Date.now() - days * 864e5)) : "", s = all.filter(p => p.day >= cut);
  VH.pts = [];
  const chips = all.length < 2 ? "" : `<div class="chips" style="margin:0">${[["1m", "1M"], ["3m", "3M"], ["1y", "1Y"], ["all", "All"]].map(([k, l]) => `<button class="chip ${VH.range === k ? "on" : ""}" onclick="vhRange('${k}')" title="${{ "1m": "Last month", "3m": "Last 3 months", "1y": "Last year", all: "Everything so far" }[k]}">${l}</button>`).join("")}</div>`;
  if (s.length < 2) return `<div class="card-s"><div class="vhhead"><div class="t grow" style="margin:0">Value history</div>${chips}</div><div class="muted" style="margin-top:6px">${chips ? "Not enough saved days in this range yet. Pick a longer one." : "The chart starts today: there's a point every day the app updates prices, so check back tomorrow."}</div></div>`;
  const vs = s.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), first = s[0], end = s.at(-1), t0 = dayNum(first.day), t1 = dayNum(end.day);
  const yt = vhYTicks(lo, hi), y0 = yt[0].v, y1 = yt.at(-1).v, xt = vhXTicks(t0, t1);
  const px = n => (n - t0) / (t1 - t0) * 100, py = v => (y1 - v) / (y1 - y0) * 100;                      // percent of the plot, so it fits any width
  VH.pts = s.map((p, i) => ({ ...p, x: px(dayNum(p.day)), y: py(p.v), prev: s[i - 1] }));
  const at = p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`, path = (a, b) => "M" + VH.pts.slice(a, b + 1).map(at).join("L"), est = s.findLastIndex(p => p.est), saved = VH.pts.filter(p => !p.est);
  const yr = first.day.slice(0, 4) !== end.day.slice(0, 4), md = d => vhDate(d, yr ? { year: "numeric" } : {});
  const ch = end.v - first.v, dn = end.n - first.n, line = `fill="none" stroke="var(--teal)" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"`;
  const when = v => md(s.find(p => p.v === v).day);
  return `<div class="card-s"><div class="vhhead"><div class="grow"><div class="t" style="margin:0">Value history</div>
      <div class="vhnow">${vhMoney(end.v)}</div>
      <div class="small"><b class="${ch >= 0 ? "good" : "bad"}">${vhSign(ch, vhMoney)}${first.v ? ` (${vhSign(ch / first.v * 100, v => v.toFixed(1))}%)` : ""}</b> <span class="muted">since ${md(first.day)}${dn ? `, with ${Math.abs(dn).toLocaleString()} ${dn > 0 ? "more" : "fewer"} card${Math.abs(dn) === 1 ? "" : "s"}` : ""}</span></div></div>${chips}</div>
    <div class="vh"><div class="vhplot" id="vhplot" data-noswipe tabindex="0" role="group" aria-labelledby="vhlab"
        onpointermove="vhAim(event)" onpointerdown="vhAim(event)" onpointerleave="if(event.pointerType==='mouse')vhShow(-1)" onblur="vhShow(-1)" onfocus="if(this.matches(':focus-visible'))vhShow(VH.pts.length-1)" onkeydown="vhKey(event)">
      <span id="vhlab" hidden>Value history chart, ${md(first.day)} to ${md(end.day)}. Use the left and right arrow keys to read each day.</span>
      ${yt.map(t => `<i class="vhy" style="top:${py(t.v).toFixed(2)}%"><span>${t.label}</span></i>`).join("")}
      ${xt.map((t, i) => `<i class="vhx${xt.length > 4 && (xt.length - 1 - i) % 2 ? " odd" : ""}" style="left:${px(t.n).toFixed(2)}%"><span>${t.label}</span></i>`).join("")}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        ${y0 === 0 ? `<path d="${path(0, s.length - 1)}L100,100L0,100Z" fill="var(--teal)" opacity=".12"/>` : ""}
        ${est > 0 ? `<path d="${path(0, est)}" ${line} stroke-dasharray="5 4"/>` : ""}
        ${est < s.length - 1 ? `<path d="${path(Math.max(0, est), s.length - 1)}" ${line}/>` : ""}
        ${saved.length <= 45 ? `<path d="${saved.map(p => `M${at(p)}h0`).join("")}" ${line} style="stroke-width:7;stroke-linecap:round"/>` : ""}</svg>
      <div class="vhline" hidden></div><div class="vhdot" hidden></div><div class="vhtip" role="status" hidden></div></div></div>
    <div class="vhfoot muted small"><span>High <b>${vhMoney(hi)}</b> on ${when(hi)}</span><span>Low <b>${vhMoney(lo)}</b> on ${when(lo)}</span></div>
    ${est >= 0 ? `<div class="muted small" style="margin-top:4px">Dashed: estimated for cards you had before adding them here, from what you paid to today's price.</div>` : ""}</div>`;
}
/** Point at the chart (or drag a finger along it): the nearest day's date, value and card count. */
function vhAim(e) {
  const r = $("#vhplot").getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 100; let k = 0;
  VH.pts.forEach((p, i) => { if (Math.abs(p.x - x) < Math.abs(VH.pts[k].x - x)) k = i; });
  vhShow(k);
}
function vhKey(e) {
  const n = VH.pts.length - 1, at = VH.at >= 0 ? VH.at : n, k = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: n, Escape: -1 }[e.key]; if (k === undefined) return;
  e.preventDefault(); vhShow(e.key === "Escape" ? -1 : Math.max(0, Math.min(n, k)));
}
function vhTip(p) {
  const q = p.prev, dn = q ? p.n - q.n : 0, dv = q ? p.v - q.v : 0;
  return `<b>${p.est ? "About " : ""}${vhMoney(p.v)}</b><div>${vhDate(p.day, { weekday: "short", year: "numeric" })}</div><div class="muted">${p.n.toLocaleString()} card${p.n === 1 ? "" : "s"}</div>
    ${q ? `<div class="muted"><span class="${dv >= 0 ? "good" : "bad"}">${vhSign(dv, vhMoney)}</span>${dn ? ` and ${vhSign(dn, v => v.toLocaleString())} card${Math.abs(dn) === 1 ? "" : "s"}` : ""} since ${vhDate(q.day)}</div>` : ""}${p.est ? `<div class="vhest">Estimate</div>` : ""}`;
}
function vhShow(k) {
  const box = $("#vhplot"); if (!box) return;
  const p = VH.pts[k], [line, dot, tip] = [".vhline", ".vhdot", ".vhtip"].map(c => box.querySelector(c));
  VH.at = p ? k : -1; line.hidden = dot.hidden = tip.hidden = !p; if (!p) return;
  line.style.left = dot.style.left = p.x + "%"; dot.style.top = p.y + "%"; tip.innerHTML = vhTip(p);
  const w = box.clientWidth, x = p.x / 100 * w, y = p.y / 100 * box.clientHeight, tw = tip.offsetWidth, th = tip.offsetHeight;
  const side = x + 14 + tw <= w + 14 ? x + 14 : x - 14 - tw >= -44 ? x - 14 - tw : null;                  // beside the line, or above/below the point when neither side has room
  tip.style.left = (side ?? Math.max(-44, Math.min(w + 14 - tw, x - tw / 2))) + "px";
  tip.style.top = (side != null ? Math.max(0, Math.min(box.clientHeight - th, y - th / 2)) : y - 14 - th >= -60 ? y - 14 - th : y + 14) + "px";
}

// ------------------------------------------------------------------------------------------------ price alerts
const priceAlerts = () => Store.rows("items").filter(i => isWish(i) && i.alert_price != null && i.price != null && i.price <= i.alert_price);
/** After prices update: tell the user (phone notification, or a toast on the web) about wishlist cards that just hit their target. */
function checkAlerts() {
  const hits = priceAlerts(); let seen = {};
  try { seen = JSON.parse(localStorage.getItem("alertSeen") || "{}"); } catch { /* fresh */ }
  const fresh = hits.filter(i => seen[i.id] !== i.price), now = {};
  for (const i of hits) now[i.id] = i.price;
  lsSet("alertSeen", JSON.stringify(now));
  if (!fresh.length) return;
  const title = fresh.length === 1 ? `Price alert: ${fresh[0].name}` : `${fresh.length} wishlist price alerts`;
  const body = fresh.slice(0, 5).map(i => `${i.name}: ${money(i.price)} (your target ${money(i.alert_price)})`).join("\n") + (fresh.length > 5 ? `\n+${fresh.length - 5} more` : "");
  if (PHONE && NativeBridge.notify) NativeBridge.notify(title, body); else toast(`🔔 ${title}`, 5000);
}
function alertsCard() {
  const hits = priceAlerts(); if (!hits.length) return "";
  return `<div class="card-s" onclick="go('folder','${hits[0].folder_id}')" style="cursor:pointer"><div class="row"><div class="t grow" style="margin:0">🔔 Price alerts</div>${icon("chev")}</div>
    <div class="divs">${hits.slice(0, 4).map(i => `<div class="row" style="padding:5px 0"><div class="grow">${esc(i.name)}</div><b class="good">${money(i.price)}</b><span class="muted small" style="margin-left:6px">≤ ${money(i.alert_price)}</span></div>`).join("")}</div>
    ${hits.length > 4 ? `<div class="muted small">+${hits.length - 4} more</div>` : ""}</div>`;
}

// ------------------------------------------------------------------------------------------------ binder pages
const POCKETS = [["0", "Not a page binder (a box or a list)"], ["4", "2 × 2 (4 pocket)"], ["9", "3 × 3 (9 pocket)"], ["12", "4 × 3 (12 pocket)"], ["16", "4 × 4 (16 pocket)"]];
const POCKET_COLS = { 4: 2, 9: 3, 12: 4, 16: 4 };
const pocketLabel = n => (POCKETS.find(p => +p[0] === +(n || 0)) || POCKETS[0])[1];
async function pickPockets(id) {
  const f = Store.get("folders", id);
  const v = await pick("Binder pages", POCKETS, String(f.pockets || 0)); if (v == null) return;
  Store.save("folders", { ...f, pockets: +v || null });
  if (+v) IB.mode = "pages"; else if (IB.mode === "pages") IB.mode = "grid";
  redraw();
}
/** The binder as its real pages: every copy takes a pocket, in the binder's sort order. A search or filter lights up the
    pockets that match instead of hiding the rest, so you can see which page to flip to. */
function pagesView(key, f, matches) {
  const save = [IB.q, IB.f, IB.fs]; IB.q = ""; IB.f = IF_DEFAULT(); IB.fs = null;
  const full = ibRows(key); [IB.q, IB.f, IB.fs] = save;
  const filtering = matches.length !== full.length || IB.q;
  const hit = new Set(matches.map(i => i.id));
  const slots = full.flatMap(i => Array(Math.min(i.qty, 200)).fill(i));
  const per = f.pockets, cols = POCKET_COLS[per] || 3, pages = Math.max(1, Math.ceil(slots.length / per));
  if (IB.page == null || IB.page >= pages) IB.page = 0;
  const found = filtering ? [...new Set(slots.map((s, k) => hit.has(s.id) ? Math.floor(k / per) : -1).filter(p => p >= 0))] : [];
  if (filtering && found.length && IB.pageJump) { IB.page = found[0] - (found[0] % 2); IB.pageJump = false; }
  const spread = innerWidth > 720 ? 2 : 1, first = spread === 2 ? IB.page - (IB.page % 2) : IB.page;
  const page = p => { const xs = slots.slice(p * per, p * per + per);
    return `<div class="bpage" style="grid-template-columns:repeat(${cols},1fr)">${Array.from({ length: per }, (_, k) => { const i = xs[k];
      return i ? `<div class="pk f ${IB.sel?.has(i.id) ? "picked" : ""} ${filtering ? hit.has(i.id) ? "hit" : "dim" : ""}" style="background-image:url('${cardImg(i.card_id)}')" data-item="${i.id}" onclick="itemTap(this)" oncontextmenu="return itemHold(this,event)" title="${esc(i.name)}">${i.finish !== "nonfoil" ? `<span class="fl">${i.finish === "etched" ? "E" : "F"}</span>` : ""}</div>` : `<div class="pk"></div>`; }).join("")}
      <div class="pno">Page ${p + 1}</div></div>`; };
  const shown = [first, first + 1].slice(0, spread).filter(p => p < pages);
  return `${filtering ? `<div class="chips" style="margin:4px 0 8px">${found.length ? `<span class="muted small" style="align-self:center">Found on page${found.length > 1 ? "s" : ""}:</span>${found.slice(0, 30).map(p => `<button class="chip ${shown.includes(p) ? "on" : ""}" onclick="IB.page=${p};redraw()">${p + 1}</button>`).join("")}` : `<span class="muted">No pockets match.</span>`}</div>` : ""}
    <div class="pnav"><button class="ib" ${first <= 0 ? "disabled" : ""} onclick="IB.page=Math.max(0,${first}-${spread});redraw()" title="Previous page">${icon("back")}</button>
      <input type="range" min="0" max="${pages - 1}" value="${IB.page}" style="flex:1;max-width:340px" oninput="IB.page=+this.value;redraw()"><span class="muted" style="min-width:92px;text-align:center">${shown.map(p => p + 1).join("–")} of ${pages}</span>
      <button class="ib" style="transform:scaleX(-1)" ${first + spread >= pages ? "disabled" : ""} onclick="IB.page=${first}+${spread};redraw()" title="Next page">${icon("back")}</button></div>
    <div class="bpages">${shown.map(page).join("")}</div>
    <div class="muted small" style="text-align:center;margin-top:8px">${pocketLabel(per)} · ${slots.length.toLocaleString()} cards on ${pages} pages · sorted by ${esc((IB_SORTS.find(s => s[0] === IB.sort) || ["", "price"])[1].toLowerCase())} (change it with the sort button)</div>`;
}

// ------------------------------------------------------------------------------------------------ QR labels
const LB = { size: lsGet("labelSize", "large") };
function qrSvg(text) { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
function labelFor(kind, id) {
  if (kind === "deck") { const d = Store.get("decks", id); if (!d) return null; const n = deckCards(id).filter(c => c.board !== "maybe").reduce((t, c) => t + c.qty, 0);
    return { url: `${APP_URL}#deck/${id}`, name: d.name, sub: `${fmtLabel(d.format)} deck · ${n} cards` }; }
  const f = Store.get("folders", id); if (!f) return null; const s = folderStats()[id] || { n: 0 };
  return { url: `${APP_URL}#folder/${id}`, name: f.name, sub: `${KIND_LABEL[f.kind] || "Binder"}${f.pockets ? " · " + POCKET_COLS[f.pockets] + "×" + f.pockets / POCKET_COLS[f.pockets] : ""} · ${s.n.toLocaleString()} cards` };
}
V.label = arg => {
  const [kind, id] = (arg || "all").split(":");
  const list = kind === "all" ? folders().filter(f => ["binder", "box", "trade", "deckbox"].includes(f.kind)).map(f => labelFor("folder", f.id)) : [labelFor(kind, id)];
  const ls = list.filter(Boolean);
  return `<div class="noprint"><div class="card-s"><div class="t" style="margin:0 0 8px">Label size</div><div class="chips">${[["small", "Small · 2 × 1 in (51 × 25 mm)"], ["large", "Large · 3 × 2 in (76 × 51 mm)"]].map(([k, l]) => `<button class="chip ${LB.size === k ? "on" : ""}" onclick="LB.size='${k}';lsSet('labelSize','${k}');redraw()">${l}</button>`).join("")}</div>
      <p class="muted small" style="margin:10px 0 0">Scan a label with any phone camera to open that ${kind === "deck" ? "deck" : "box or binder"} in the app (on Android, set Schmidt TCG to open schmidt-tcg.vercel.app links in Settings → Apps → Open by default and it opens in the app).</p>
      ${PHONE ? `<p class="warn small">Printing works from the web app on your PC: open schmidt-tcg.vercel.app and use the same menu.</p>` : `<div class="row" style="margin-top:12px"><button class="btn primary" onclick="print()">${icon("download")} Print</button></div>`}</div></div>
    <div class="labels ${LB.size}">${ls.map(l => `<div class="label"><div class="qr">${qrSvg(l.url)}</div><div class="lt"><div class="ln">${esc(l.name)}</div><div class="ls">${esc(l.sub)}</div><div class="lb">Schmidt TCG</div></div></div>`).join("") || `<div class="empty">Nothing to label yet.</div>`}</div>`;
};
V.label.title = arg => (arg || "all").startsWith("all") ? "Labels" : "Label";

// ------------------------------------------------------------------------------------------------ extras to sell / trade
let EX = (() => { try { return { keep: 1, min: 0.5, hold: true, sell: "pricey", ...JSON.parse(localStorage.getItem("extras") || "{}") }; } catch { return { keep: 1, min: 0.5, hold: true, sell: "pricey" }; } })();
const exSave = () => { lsSet("extras", JSON.stringify(EX)); redraw(); };
/** Copies beyond what you keep: EX.keep of each card (more if your unbuilt decks need more), never basics, never cards in
    deck boxes or lists. EX.sell picks which printings go: the priciest copies (keep the cheap one) or the cheapest. */
function extrasRows() {
  const boxes = new Set(folders().filter(f => ["deckbox", "list", "wishlist"].includes(f.kind)).map(f => f.id));
  const need = new Map();
  if (EX.hold) for (const d of Store.rows("decks").filter(d => !d.built)) for (const c of deckCards(d.id)) if (c.board !== "maybe") need.set(c.name, (need.get(c.name) || 0) + c.qty);
  const by = new Map();
  for (const i of Store.rows("items")) { if (boxes.has(i.folder_id) || isBasic(i)) continue; (by.get(i.name) || by.set(i.name, []).get(i.name)).push(i); }
  const out = [];
  for (const [name, xs] of by) {
    const total = xs.reduce((t, i) => t + i.qty, 0), keep = Math.max(EX.keep, need.get(name) || 0); let extra = total - keep; if (extra <= 0) continue;
    xs.sort((a, b) => EX.sell === "pricey" ? (b.price || 0) - (a.price || 0) : (a.price || 0) - (b.price || 0));
    for (const i of xs) { if (!extra) break; const q = Math.min(extra, i.qty); extra -= q; if ((i.price || 0) >= EX.min) out.push({ i, qty: q }); }
  }
  return out.sort((a, b) => (b.i.price || 0) * b.qty - (a.i.price || 0) * a.qty);
}
V.extras = () => {
  const rows = extrasRows(), n = rows.reduce((t, r) => t + r.qty, 0), v = rows.reduce((t, r) => t + (r.i.price || 0) * r.qty, 0);
  const chips = (key, opts) => `<div class="chips">${opts.map(([val, l]) => `<button class="chip ${EX[key] === val ? "on" : ""}" onclick="EX.${key}=${JSON.stringify(val).replace(/"/g, "'")};exSave()">${l}</button>`).join("")}</div>`;
  return `<div class="card-s" style="text-align:center"><div class="muted small">Extras worth selling or trading</div><div style="font-size:30px;font-weight:700">${moneyK(v)}</div><div class="muted">${n.toLocaleString()} cards</div></div>
    <div class="card-s"><div class="flt" style="margin-top:0"><div class="lbl">Keep this many of each card</div>${chips("keep", [[1, "1"], [2, "2"], [4, "4"]])}</div>
      <div class="flt"><div class="lbl">Only cards worth at least</div>${chips("min", [[0, "Any"], [0.5, "$0.50"], [1, "$1"], [5, "$5"], [20, "$20"]])}</div>
      <div class="flt"><div class="lbl">Which copy goes</div>${chips("sell", [["pricey", "Priciest (keep the cheap one)"], ["cheap", "Cheapest (keep the best one)"]])}</div>
      <div class="togrow" style="margin:6px 0 0"><span>Hold back cards my unbuilt decks need<br><small>Cards in deck boxes, lists and basics never count</small></span>${sw(EX.hold, "EX.hold=!EX.hold;exSave()")}</div></div>
    ${rows.length ? `<div class="list">${rows.slice(0, 400).map(r => `<div class="li" data-item="${r.i.id}" onclick="itemTap(this)" oncontextmenu="return itemHold(this,event)"><div class="thumb" style="background-image:url('${cardImg(r.i.card_id)}')"></div><div class="grow"><div class="t1">${esc(r.i.name)}</div>
        <div class="t2">${setIcon(r.i.set_code)} ${esc((r.i.set_code || "").toUpperCase())} #${esc(r.i.number)}${r.i.finish !== "nonfoil" ? ` · <span class="warn">${esc(r.i.finish)}</span>` : ""} · ${esc(folderName(r.i.folder_id) || "Not in a binder")}</div></div>
        <div class="end"><span class="qty" style="background:var(--s3)">${r.qty}</span><div class="price">${money(r.i.price)}</div></div></div>`).join("")}</div>${rows.length > 400 ? `<div class="muted small" style="text-align:center;margin:10px">Showing the top 400 of ${rows.length}.</div>` : ""}`
    : `<div class="empty">${icon("swap")}No extras with these settings.</div>`}
    <div style="height:90px"></div><div class="fabs"><button class="fab wide" onclick="extrasMenu()">${icon("more")} Do something</button></div>`;
};
V.extras.title = () => "Extras to sell or trade";
async function extrasMenu() {
  const rows = extrasRows(); if (!rows.length) return toast("No extras with these settings.");
  const k = await menu("", [["move", "swap", "Move them to a trade binder"], ["tcg", "cart", "Copy TCGplayer Mass Entry list"], ["csv", "download", "Export CSV (ManaBox format)"]]);
  if (k === "tcg") { navigator.clipboard?.writeText(rows.map(r => `${r.qty} ${r.i.name.split(" // ")[0]} [${(r.i.set_code || "").toUpperCase()}]`).join("\n")); toast("Copied: paste it at tcgplayer.com/massentry"); }
  else if (k === "csv") exportRows(rows.map(r => ({ ...r.i, qty: r.qty })), "Extras");
  else if (k === "move") {
    const tb = folders("trade"), v = await pick("Move to", [...tb.map(f => [f.id, esc(f.name), icon("swap")]), ["_new", "New trade binder", icon("add")]], ""); if (!v) return;
    const to = v === "_new" ? Store.save("folders", { name: "Trade binder", kind: "trade" }).id : v;
    const n = rows.reduce((t, r) => t + r.qty, 0);
    if (!await confirmBox(`Move ${n} cards?`, `They go to ${esc(folderName(to))}. You can move them back from there any time.`, "Move")) return;
    for (const r of rows) { const cur = Store.get("items", r.i.id); if (cur) moveQty(cur, Math.min(r.qty, cur.qty), to); }
    toast(`Moved ${n} cards.`); go("folder", to);
  }
}

// ------------------------------------------------------------------------------------------------ packs & lots
const PK_DEFAULT = { packs: 10, common: 10, uncommon: 3, rare: 1, any: 0, from: "" };
let PK = (() => { try { return { ...PK_DEFAULT, ...JSON.parse(localStorage.getItem("packs") || "{}") }; } catch { return { ...PK_DEFAULT }; } })(), PKR = null;
/** Random packs or lots, as a pick list: nothing leaves the collection. Same as build_packs in the sorter (inventory.py) and
    PackBuilder in the Windows app: rares (with mythics) go out most valuable first, back and forth, so every pack gets a fair share. */
function buildPacks(items, count, recipe, random = Math.random) {
  const pool = items.flatMap(i => Array.from({ length: i.qty }, () => ({ i, used: false })));
  const packs = Array.from({ length: count }, (_, k) => ({ pack: k + 1, cards: [], value: 0 })), short = {};
  for (const kind of ["rare", "uncommon", "common", "any"]) {
    const each = recipe[kind] || 0; if (each <= 0) continue;
    const left = pool.filter(c => !c.used && (kind === "any" || (c.i.rarity === "mythic" ? "rare" : c.i.rarity) === kind));
    for (let k = left.length - 1; k > 0; k--) { const j = Math.floor(random() * (k + 1)); [left[k], left[j]] = [left[j], left[k]]; }
    if (kind === "rare") left.sort((a, b) => (b.i.price || 0) - (a.i.price || 0));
    const need = each * count; if (left.length < need) short[kind] = need - left.length;
    left.slice(0, need).forEach((c, k) => {
      const at = k % count, p = packs[Math.floor(k / count) % 2 ? count - 1 - at : at];
      p.cards.push(c.i); p.value += c.i.price || 0; c.used = true;
    });
  }
  return { packs, short };
}
/** Cards that can go in a pack: one binder or box, or everything outside deck boxes, lists and wishlists. Never tokens. */
function packItems() {
  const out = new Set(folders().filter(f => ["deckbox", "list", "wishlist"].includes(f.kind)).map(f => f.id));
  return Store.rows("items").filter(i => !isToken(i) && (PK.from ? i.folder_id === PK.from : !out.has(i.folder_id)));
}
V.packs = () => {
  const num = (k, l) => `<label class="f" style="width:104px"><span>${l}</span><input data-pk="${k}" type="number" min="0" inputmode="numeric" value="${+PK[k] || 0}"></label>`;
  const from = folders().filter(f => !["deckfolder", "deckbox", "list", "wishlist"].includes(f.kind)), shown = PKR ? PKR.packs.filter(p => p.cards.length) : [];
  return `<div class="card-s"><p class="muted small" style="margin-top:0">Builds random packs or lots from your collection: a pick list with where each card is. Rares are spread so every pack gets a fair share of the value. Nothing is removed from the collection.</p>
      <div class="row wrap">${num("packs", "Packs")}${num("common", "Commons")}${num("uncommon", "Uncommons")}${num("rare", "Rares / mythics")}${num("any", "Any rarity")}</div>
      <label class="f"><span>Take cards from</span><select id="pk_from"><option value="">Everything (not deck boxes, lists or wishlists)</option>${from.map(f => `<option value="${f.id}" ${PK.from === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>
      <div class="row wrap" style="margin-top:12px"><button class="btn primary" onclick="packsGo()">${icon("box")} Build packs</button>${shown.length ? `<button class="btn" onclick="packsCsv()">${icon("download")} Pick list CSV</button>` : ""}</div></div>
    ${PKR && !shown.length ? `<div class="empty">${icon("box")}No cards match. Pick another binder or other rarities.</div>` : ""}
    ${shown.length && Object.keys(PKR.short).length ? `<div class="card-s warn">Not enough cards for every pack: short ${Object.entries(PKR.short).map(([k, n]) => `${n} ${k === "any" ? "of any rarity" : k}`).join(", ")}.</div>` : ""}
    ${shown.map(p => `<div class="card-s"><b>Pack ${p.pack}</b> <span class="muted">· ${p.cards.length} cards · ${money(p.value)}</span>
      <div class="divs">${p.cards.map(i => `<div class="row small" style="padding:3px 0"><div class="grow">${esc(i.name)} <span class="muted">${esc((i.set_code || "").toUpperCase())} #${esc(i.number)}${i.finish !== "nonfoil" ? ` · ${esc(i.finish)}` : ""}</span></div><div class="muted">${esc(folderName(i.folder_id) || "Not in a binder")}</div></div>`).join("")}</div></div>`).join("")}`;
};
V.packs.title = () => "Packs & lots";
function packsGo() {
  document.querySelectorAll("[data-pk]").forEach(el => PK[el.dataset.pk] = Math.min(200, Math.max(0, parseInt(el.value) || 0)));
  PK.packs = Math.max(1, PK.packs); PK.from = $("#pk_from").value; lsSet("packs", JSON.stringify(PK));
  if (!(PK.common + PK.uncommon + PK.rare + PK.any)) return toast("Say how many cards go in a pack.");
  PKR = buildPacks(packItems(), PK.packs, PK); redraw();
}
function packsCsv() {
  download("Packs pick list.csv", toCsv([["Pack", "Card", "Set", "Number", "Rarity", "Price", "Location"], ...PKR.packs.flatMap(p => p.cards.map(i =>
    [p.pack, i.name, (i.set_code || "").toUpperCase(), i.number, i.rarity, i.price ?? "", folderName(i.folder_id)]))]));
}

// ------------------------------------------------------------------------------------------------ trade history
/** lots: what left the collection for each card you gave (tradeTake), kept with the trade. */
function tradeRecord(lots = []) {
  const side = s => TR.sides[s].map((x, k) => ({ ...(s === 0 && lots[k]?.length ? { lots: lots[k] } : {}), card_id: x.c.id, name: x.c.name, set: x.c.setCode, number: x.c.number, finish: x.finish, condition: trCond(x), qty: x.qty, price: trPrice(x) }));
  return Store.save("logs", { kind: "trade", day: localDay(), data: { at: nowIso(), names: [...TR.names], give: side(0), get: side(1), cash: [+TR.cash[0] || 0, +TR.cash[1] || 0], src: TR.src, give_total: trSide(0), get_total: trSide(1) } });
}
V.trades = () => {
  const ts = logs("trade").sort((a, b) => (b.data?.at || "").localeCompare(a.data?.at || ""));
  const cur = t => t.data.src === "cm" ? "€" : "$", m = (t, v) => `${cur(t)}${(v || 0).toFixed(2)}`;
  const net = ts.reduce((s, t) => s + ((t.data.src === "cm") ? 0 : (t.data.get_total || 0) - (t.data.give_total || 0)), 0);
  return ts.length ? `<div class="card-s" style="text-align:center"><div class="muted small">${ts.length} trade${ts.length === 1 ? "" : "s"} · net (USD trades)</div><div style="font-size:26px;font-weight:700" class="${net >= 0 ? "good" : "bad"}">${net >= 0 ? "+" : "−"}$${Math.abs(net).toFixed(2)}</div></div>
    <div class="list">${ts.map(t => { const d = t.data, diff = (d.get_total || 0) - (d.give_total || 0);
      return `<div class="li" onclick="tradeShow('${t.id}')"><div class="grow"><div class="t1">${esc([d.give, d.get].map(xs => xs.length ? xs.slice(0, 2).map(x => x.name).join(", ") + (xs.length > 2 ? ` +${xs.length - 2}` : "") : "cash").join(" ⇄ "))}</div><div class="t2">${new Date(d.at).toLocaleDateString()} · gave ${d.give.reduce((s, x) => s + x.qty, 0)} (${m(t, d.give_total)}) · got ${d.get.reduce((s, x) => s + x.qty, 0)} (${m(t, d.get_total)})</div></div>
        <div class="end ${diff >= 0 ? "good" : "bad"}">${diff >= 0 ? "+" : "−"}${cur(t)}${Math.abs(diff).toFixed(2)}</div></div>`; }).join("")}</div>`
    : `<div class="empty">${icon("history")}No trades yet. Finished trades are saved here when you tap "Do the trade".</div>`;
};
V.trades.title = () => "Trade history";
function tradeShow(id) {
  const t = Store.get("logs", id); if (!t) return; const d = t.data, cur = d.src === "cm" ? "€" : "$";
  const side = (xs, cash) => `<div class="divs">` + xs.map(x => `<div class="row" style="padding:4px 0"><div class="grow">${x.qty}× ${esc(x.name)} <span class="muted small">${esc(x.set || "")}${x.finish !== "nonfoil" ? " · foil" : ""}${isPlayed(x) ? ` · ${COND_SHORT[x.condition]}` : ""}</span></div><div>${x.price == null ? "–" : cur + (x.price * x.qty).toFixed(2)}</div></div>`).join("") + (cash ? `<div class="row"><div class="grow">Cash</div><div>${cur}${cash.toFixed(2)}</div></div>` : "") + `</div>`;
  sheet(`<div class="shead" style="margin:-14px -18px 10px">${new Date(d.at).toLocaleString()}</div>
    <div class="hd">${d.names?.[0] && d.names[0] !== "You give" ? `${esc(d.names[0])} gave` : "You gave"} · ${cur}${(d.give_total || 0).toFixed(2)}</div>${side(d.give, d.cash?.[0])}
    <div class="hd">${d.names?.[1] && d.names[1] !== "You get" ? `${esc(d.names[1])} gave` : "You got"} · ${cur}${(d.get_total || 0).toFixed(2)}</div>${side(d.get, d.cash?.[1])}
    ${tradeCost(d) != null ? `<p class="muted" style="margin:12px 0 0">What you gave had cost you ${money(tradeCost(d))}, so you're ${upBy((d.get_total || 0) - tradeCost(d))} on real money spent.</p>` : ""}
    <div class="row" style="margin-top:16px"><button class="btn text danger" data-a="del">${icon("trash")} Delete</button><span class="grow"></span><button class="btn primary" data-a="x">Close</button></div>`,
  async e => { const a = e.target.closest("[data-a]")?.dataset.a; if (a === "x") closeSheet(); if (a === "del" && await confirmBox("Delete this trade from the history?", "Your collection isn't changed.", "Delete")) { Store.remove("logs", id); closeSheet(); redraw(); } });
}

// ------------------------------------------------------------------------------------------------ games: decks per player, winners, win rates
async function lfDeck(i) {
  const ds = Store.rows("decks").sort((a, b) => a.name.localeCompare(b.name));
  const v = await pick("Deck", [["_none", "No deck"], ["_other", "Someone else's deck (type a name)", icon("edit")], ...ds.map(d => [d.id, esc(d.name), icon("decks")])], LF.players[i].deck_id || "_none");
  if (v == null) return;
  const p = LF.players[i];
  if (v === "_none") { p.deck_id = null; p.deck_name = ""; }
  else if (v === "_other") { const n = await ask("Their deck", p.deck_id ? "" : p.deck_name, "e.g. Atraxa superfriends"); if (n == null) return; p.deck_id = null; p.deck_name = n.trim(); }
  else { p.deck_id = v; p.deck_name = Store.get("decks", v)?.name || ""; }
  lifeSave(); saveProfile(p); redraw();
}
async function lfWinner() {
  const alive = LF.players.map((p, i) => i).filter(i => !lfDead(LF.players[i]));
  const v = await pick("Who won?", [...LF.players.map((p, i) => [String(i), `${esc(p.name)}${p.deck_name ? ` <span class="muted">· ${esc(p.deck_name)}</span>` : ""}`, `<span style="width:14px;height:14px;border-radius:7px;background:${p.color};display:inline-block"></span>`]), ["draw", "Draw / nobody"]], alive.length === 1 ? String(alive[0]) : "");
  if (v == null) return;
  Store.save("logs", { kind: "game", day: localDay(), data: { at: nowIso(), start: LF.turn?.gameStart ? new Date(LF.turn.gameStart).toISOString() : null, turns: LF.turn?.num || 0, start_life: LF.start,
    winner: v === "draw" ? null : +v, players: LF.players.map(p => ({ name: p.name, deck_id: p.deck_id || null, deck_name: p.deck_name || "", color: p.color, life: p.life })) } });
  toast(v === "draw" ? "Saved as a draw." : `🏆 ${LF.players[+v].name} wins! Saved.`);
  if (await confirmBox("Play again?", "Same players and decks, life back to " + LF.start + ".", "New game")) { lifeReset(); lifeDraw(); }
}
function gameStats() {
  const gs = logs("game"), byP = new Map(), byD = new Map();
  for (const g of gs) g.data.players.forEach((p, i) => {
    const win = g.data.winner === i ? 1 : 0;
    const a = byP.get(p.name) || byP.set(p.name, { g: 0, w: 0 }).get(p.name); a.g++; a.w += win;
    const dk = p.deck_id || (p.deck_name ? "name:" + p.deck_name : null); if (!dk) return;
    const b = byD.get(dk) || byD.set(dk, { g: 0, w: 0, name: p.deck_id ? Store.get("decks", p.deck_id)?.name || p.deck_name : p.deck_name, mine: !!p.deck_id }).get(dk); b.g++; b.w += win;
  });
  return { gs, byP, byD };
}
function deckRecord(id) { const s = gameStats().byD.get(id); return s ? s : null; }
const pct = s => s.g ? Math.round(s.w / s.g * 100) + "%" : "–";
V.games = () => {
  const { gs, byP, byD } = gameStats();
  if (!gs.length) return `<div class="empty">${icon("heart")}No games yet. In the life counter, open the middle menu and tap "Game over: record the winner".</div>`;
  const table = (m, label) => `<div class="card-s"><div class="t">${label}</div>${[...m.entries()].sort((a, b) => b[1].w / b[1].g - a[1].w / a[1].g || b[1].g - a[1].g).map(([k, s]) => `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="grow">${esc(s.name || k)}${s.mine ? ` <span class="muted small">· yours</span>` : ""}</div><span class="muted" style="margin-right:12px">${s.w}–${s.g - s.w}</span><b style="min-width:44px;text-align:right">${pct(s)}</b></div>`).join("")}</div>`;
  return `${table(byP, "Players")}${byD.size ? table(byD, "Decks") : ""}
    <div class="hd">Recent games</div><div class="list">${gs.sort((a, b) => (b.data.at || "").localeCompare(a.data.at || "")).slice(0, 60).map(g => { const w = g.data.players[g.data.winner];
      return `<div class="li" onclick="gameMenu('${g.id}')"><div class="grow"><div class="t1">${w ? `🏆 ${esc(w.name)}${w.deck_name ? ` <span class="muted">· ${esc(w.deck_name)}</span>` : ""}` : "Draw"}</div><div class="t2">${new Date(g.data.at).toLocaleDateString()} · ${g.data.players.length} players · ${g.data.turns} turns · ${g.data.players.map(p => esc(p.name)).join(", ")}</div></div></div>`; }).join("")}</div><div style="height:30px"></div>`;
};
V.games.title = () => "Games and win rates";
async function gameMenu(id) { if (await confirmBox("Delete this game?", "It comes out of the win rates.", "Delete")) { Store.remove("logs", id); redraw(); } }

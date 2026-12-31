/* Opened packs and boxes, and what the app says about how you got a card.
   A pack or box is a row in the synced "logs" table (kind "opened"): what it was, what it cost, the day, done or not. Its
   cards are normal collection lines that point at it (acquired_ref), so any app can add to it. What it cost is split over
   its cards by market price (purchase_price); what each was worth that day is kept too (acquired_value), and that is what
   the value history starts from. Cards you trade away stay on the box's row ("gone") so its numbers don't change. */
"use strict";

const OPEN_KINDS = [["box", "Booster box"], ["pack", "Pack"], ["bundle", "Bundle"], ["other", "Something else"]];
const openedLog = id => { const l = id && Store.get("logs", id); return l && l.kind === "opened" ? l : null; };
const openedLogs = () => logs("opened").sort((a, b) => (b.day || "").localeCompare(a.day || "") || (b.data?.at || "").localeCompare(a.data?.at || ""));
const openedGoing = () => openedLogs().filter(l => !l.data?.done);
const openedItems = id => Store.rows("items").filter(i => i.acquired_ref === id && !isWant(i));
const openedWorth = i => i.acquired_value ?? i.price ?? 0;

/** Splits an amount over parts by weight, in whole cents that add up to exactly the amount. Nothing has a price: evenly by count. */
function splitCents(total, parts) {
  if (!parts.length) return [];
  const cents = Math.round(total * 100), sum = parts.reduce((t, p) => t + p.w, 0), all = sum || parts.reduce((t, p) => t + p.qty, 0) || 1;
  const raw = parts.map(p => cents * (sum ? p.w : p.qty) / all), out = raw.map(Math.floor);
  const order = raw.map((v, k) => [v - out[k], k]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let left = cents - out.reduce((t, v) => t + v, 0), k = 0; left > 0; left--, k++) out[order[k % order.length][1]]++;
  return out;
}
/** Shares the price over every card that came out of it, and keeps the totals on its row. Safe to run any time. */
function openedSplit(id) {
  const l = openedLog(id); if (!l) return;
  const items = openedItems(id), gone = l.data.gone || [];
  const parts = [...items.map(i => ({ w: openedWorth(i) * i.qty, qty: i.qty })), ...gone.map(g => ({ w: (g.value || 0) * g.qty, qty: g.qty }))];
  const cents = splitCents(l.data.price || 0, parts), each = k => +(cents[k] / 100 / parts[k].qty).toFixed(6);
  items.forEach((i, k) => { if (i.purchase_price == null || Math.abs(i.purchase_price - each(k)) > 1e-6) Store.save("items", { ...i, purchase_price: each(k) }); });
  const n = parts.reduce((t, p) => t + p.qty, 0), value = Math.round(parts.reduce((t, p) => t + p.w, 0) * 100) / 100;
  const gone2 = gone.map((g, k) => ({ ...g, paid: each(items.length + k) }));
  if (l.data.n !== n || l.data.value !== value || JSON.stringify(gone2) !== JSON.stringify(gone)) Store.save("logs", { ...l, data: { ...l.data, n, value, gone: gone2 } });
}
/** The numbers of one pack or box. A finished one keeps its opening-day totals, whatever happens to the cards later. */
function openedSum(l, items = openedItems(l.id)) {
  const gone = l.data.gone || [], n0 = items.reduce((t, i) => t + i.qty, 0) + gone.reduce((t, g) => t + g.qty, 0);
  const v0 = items.reduce((t, i) => t + openedWorth(i) * i.qty, 0) + gone.reduce((t, g) => t + (g.value || 0) * g.qty, 0);
  return { paid: l.data.price || 0, n: l.data.done ? l.data.n ?? n0 : n0, value: l.data.done ? l.data.value ?? v0 : v0,
    now: items.reduce((t, i) => t + (i.price || 0) * i.qty, 0), have: items.reduce((t, i) => t + i.qty, 0), gone: gone.reduce((t, g) => t + g.qty, 0), noPrice: items.filter(i => openedWorth(i) === 0).reduce((t, i) => t + i.qty, 0) };
}
/** Puts copies of a card in the collection as cards from this pack or box. Call openedSplit when the batch is in. */
function openedAdd(id, c, { qty = 1, finish = "nonfoil", condition = "Near Mint", folder_id = null, marks = {}, lang = "" } = {}) {
  return addCopies(c, { qty, finish, condition, folder_id, marks, lang, acquired_at: openedLog(id).day, got: { acquired_how: "opened", acquired_ref: id, acquired_value: copyPrice(c, finish, condition) ?? null } });
}
const upBy = (d, m = money) => `<span class="${d >= 0 ? "good" : "bad"}">${Math.abs(d) < 0.005 ? "even" : `${d > 0 ? "up" : "down"} ${m(Math.abs(d))}`}</span>`;

// ------------------------------------------------------------------------------------------------ start or change one
/** "I opened something": resolves with its id, or null when cancelled. */
function openedForm(id = null) {
  const l = openedLog(id), st = { what: l?.data.what || "box", name: l?.data.name || "", price: l ? String(l.data.price ?? "") : "", day: l?.day || localDay() };
  const kindName = () => OPEN_KINDS.find(k => k[0] === st.what)[1];
  const body = () => `<div class="shead" style="margin:-14px -18px 14px">${l ? "Change the details" : "What did you open?"}</div>
    <div class="chips">${OPEN_KINDS.map(([k, t]) => `<button class="chip ${st.what === k ? "on" : ""}" data-w="${k}">${t}</button>`).join("")}</div>
    <label class="f" style="margin-top:14px"><span>Name</span><input id="op_n" value="${esc(st.name)}" placeholder="e.g. Foundations ${st.what === "other" ? "gift box" : kindName().toLowerCase()}" autocomplete="off"></label>
    <div class="row" style="gap:10px"><label class="f grow"><span>What you paid, all of it</span><input id="op_p" inputmode="decimal" value="${esc(st.price)}" placeholder="0 if it was free"></label>
      <label class="f grow"><span>Day you opened it</span><input id="op_d" type="date" style="color-scheme:dark" value="${esc(st.day)}"></label></div>
    <div id="op_m" class="bad small"></div>
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn text" data-a="x">Cancel</button><button class="btn primary" data-a="ok">${l ? "Save" : "Next: add the cards"}</button></div>`;
  const read = () => { st.name = $("#op_n").value.trim(); st.price = $("#op_p").value.trim(); st.day = dayRead($("#op_d").value) || ""; };
  return new Promise(ok => {
    const cancel = () => { closeSheet(); ok(null); };
    const d = sheet(body(), e => {
      const t = e.target.closest("button"); if (!t) return;
      if (t.dataset.a === "x") return cancel();
      read();
      if (t.dataset.w) { st.what = t.dataset.w; d.querySelector(".box").innerHTML = body(); return; }
      const price = parseFloat(st.price.replace(/[$,]/g, ""));
      const bad = !(price >= 0) ? "Type what you paid, or 0 if it was free." : !st.day || st.day > localDay() ? "Pick the day you opened it." : "";
      if (bad) { $("#op_m").textContent = bad; return; }
      closeSheet();
      const data = { ...(l?.data || { at: nowIso(), done: false }), what: st.what, name: st.name || kindName(), price: Math.round(price * 100) / 100 };
      const saved = Store.save("logs", { ...(l || {}), kind: "opened", day: st.day, data });
      if (l) { if (l.day !== st.day) for (const i of openedItems(l.id)) Store.save("items", { ...i, acquired_at: st.day }); openedSplit(l.id); }
      ok(saved.id);
    }, { back: cancel });
  });
}
async function openedNew() { const id = await openedForm(); if (id) go("opened", id); }

// ------------------------------------------------------------------------------------------------ adding its cards
/** Scan with the phone's camera: the cards wait in the scan list, aimed at this pack or box. */
function openedScan(id) { SC.dest = "opened"; SC.box = id; go("scan"); startScan(); }
/** Type names instead: each pick goes straight in. The page behind follows along. */
function openedType(id) {
  const put = (c, o = {}) => { openedAdd(id, c, o); openedSplit(id); snapValue(); redrawBehind(); };
  cardFind({ title: `Add to: ${openedLog(id).data.name}`, keepOpen: true, dock: true, onPick: c => put(c, { finish: quickFinish(c) }),
    more: (c, back) => addSheet(c, { back, dock: true, noDest: true, addLabel: "Add", done: (c2, st) => put(c2, { qty: st.qty, finish: st.finish }) }) });
}
/** After a batch of scans went in: how it's going, and what next. */
function openedResult(id, added) {
  const l = openedLog(id), s = openedSum(l);
  sheet(`<div class="shead" style="margin:-14px -18px 12px">Added ${added} card${added === 1 ? "" : "s"}</div>
    <div style="text-align:center"><div class="muted">${esc(l.data.name)} · ${s.n} card${s.n === 1 ? "" : "s"} so far</div>${openedHead(s)}</div>
    <div class="row" style="margin-top:18px;gap:10px"><button class="btn outline grow" data-a="more">${icon("camera")} Scan more</button><button class="btn primary grow" data-a="done">${icon("check")} That's all of it</button></div>`,
  e => { const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return; closeSheet(); if (a === "more") { if (CANSCAN) startScan(); } else { openedDone(id); go("opened", id); } });
}
function openedDone(id) {
  openedSplit(id); const l = openedLog(id); Store.save("logs", { ...l, data: { ...l.data, done: true } });
  if (SC.box === id) { SC.box = ""; SC.dest = "collection"; }
  snapValue();
}

// ------------------------------------------------------------------------------------------------ the pages
const openedHead = s => `<div style="font-size:28px;font-weight:700;margin:4px 0">${upBy(s.value - s.paid)}</div><div>Paid <b>${money(s.paid)}</b> · cards worth <b>${money(s.value)}</b> when you opened it</div>`;
V.opened = arg => arg ? openedPage(arg) : openedList();
function openedList() {
  const ls = openedLogs(), by = new Map(); for (const i of Store.rows("items")) if (i.acquired_ref && !isWant(i)) (by.get(i.acquired_ref) || by.set(i.acquired_ref, []).get(i.acquired_ref)).push(i);
  const sums = ls.map(l => openedSum(l, by.get(l.id) || [])), tot = k => sums.reduce((t, s) => t + s[k], 0);
  return `${ls.length ? `<div class="card-s" style="text-align:center"><div class="muted small">${ls.length} opened · all together</div>${openedHead({ paid: tot("paid"), value: tot("value") })}</div>
    <div class="list">${ls.map((l, k) => { const s = sums[k];
      return `<div class="li" onclick="go('opened','${l.id}')"><div class="grow"><div class="t1">${esc(l.data.name)}${l.data.done ? "" : ` <span class="tag gold">still adding</span>`}</div><div class="t2">${dayText(l.day)} · ${s.n} card${s.n === 1 ? "" : "s"} · paid ${money(s.paid)} · worth ${money(s.value)}</div></div><div class="end">${s.n ? upBy(s.value - s.paid) : ""}</div></div>`; }).join("")}</div>`
    : `<div class="empty">${icon("box")}Opened a pack or a booster box? Say what you paid, then scan the cards. The price is split across them by what each one is worth, so you see if you came out ahead.</div>`}
    <div style="height:90px"></div><div class="fabs"><button class="fab wide" onclick="openedNew()">${icon("add")} I opened something</button></div>`;
}
function openedPage(id) {
  const l = openedLog(id); if (!l) return `<div class="empty">This one was deleted.</div>`;
  const items = openedItems(id).sort((a, b) => openedWorth(b) - openedWorth(a) || a.name.localeCompare(b.name)), s = openedSum(l, items), done = l.data.done;
  return `<div class="card-s" style="text-align:center"><div class="muted small">${esc(OPEN_KINDS.find(k => k[0] === l.data.what)?.[1] || "Opened")} · ${dayText(l.day)} · ${s.n} card${s.n === 1 ? "" : "s"}</div>
      ${s.n ? openedHead(s) : `<div style="font-size:22px;font-weight:700;margin:6px 0">Paid ${money(s.paid)}</div><div class="muted">Now add the cards that were in it.</div>`}
      ${s.have && (s.gone || s.have < s.n || Math.abs(s.now - s.value) >= 0.005) ? `<div class="muted" style="margin-top:6px">${s.gone || s.have < s.n ? `The ${s.have} you still have are` : "They're"} worth ${money(s.now)} today</div>` : ""}
      ${s.noPrice ? `<div class="warn small" style="margin-top:6px">${s.noPrice} card${s.noPrice === 1 ? " has" : "s have"} no market price, so ${s.noPrice === 1 ? "it counts" : "they count"} as $0.</div>` : ""}</div>
    ${done ? "" : `<div class="row wrap" style="gap:10px;margin:14px 0">${CANSCAN ? `<button class="btn tonal grow" onclick="openedScan('${id}')">${icon("camera")} Scan cards</button>` : ""}<button class="btn ${CANSCAN ? "outline" : "tonal"} grow" onclick="openedType('${id}')">${icon("add")} Add by name</button>${s.n ? `<button class="btn primary grow" onclick="openedDone('${id}');redraw()">${icon("check")} That's all of it</button>` : ""}</div>
      ${CANSCAN ? "" : `<p class="muted small" style="margin:0 4px 12px">To scan them, open this same page on your phone${WINAPP ? ", or scan them with this app and add the session to it from Session history" : ""}.</p>`}`}
    ${items.length ? `<div class="list">${items.map(i => `<div class="li" data-item="${i.id}" onclick="itemTap(this)"><div class="thumb" style="background-image:url('${cardImg(i.card_id)}')"></div><div class="grow"><div class="t1">${i.qty > 1 ? i.qty + "× " : ""}${esc(i.name)}${i.finish !== "nonfoil" ? ` <span class="fbadge">${i.finish === "etched" ? "E" : "F"}</span>` : ""}</div>
      <div class="t2">${setIcon(i.set_code)} ${esc((i.set_code || "").toUpperCase())} #${esc(i.number)} · its share ${money(i.purchase_price)}${i.qty > 1 ? " each" : ""}</div></div><div class="end"><div class="price">${money(i.acquired_value ?? i.price)}</div></div></div>`).join("")}</div>` : ""}
    ${(l.data.gone || []).length ? `<div class="hd">Traded away since</div><div class="list">${l.data.gone.map(g => `<div class="li"><div class="grow"><div class="t1">${g.qty > 1 ? g.qty + "× " : ""}${esc(g.name)}</div><div class="t2">its share ${money(g.paid)}</div></div><div class="end"><div class="price">${money(g.value)}</div></div></div>`).join("")}</div>` : ""}
    <div style="height:40px"></div>`;
}
V.opened.title = arg => arg ? esc(openedLog(arg)?.data.name || "") : "Opened packs and boxes";
V.opened.actions = arg => openedLog(arg) ? `<button class="ib" onclick="openedMenu('${arg}')" title="Options: change the price, add more cards, delete…">${icon("more")}</button>` : "";
/** Cards another app put in this one (the Windows app, the sorter) come in without their share: work it out. */
V.opened.after = arg => { const l = openedLog(arg); if (l && !Sync.partial() && openedItems(arg).some(i => i.purchase_price == null)) { openedSplit(arg); redraw(); } };
async function openedMenu(id) {
  const l = openedLog(id), k = await menu("", [["edit", "edit", "Change the name, price or day"], ...(l.data.done ? [["again", "add", "Add more cards"]] : []), ["del", "trash", "Delete", "bad"]]);
  if (k === "edit") { if (await openedForm(id)) redraw(); }
  else if (k === "again") { Store.save("logs", { ...l, data: { ...l.data, done: false } }); redraw(); }
  else if (k === "del") {
    const items = openedItems(id), n = items.reduce((t, i) => t + i.qty, 0);
    const v = n ? await pick(`Delete ${l.data.name}?`, [["keep", `Keep its ${n} card${n === 1 ? "" : "s"} in my collection`], ["all", `Delete its ${n} card${n === 1 ? "" : "s"} too`]], "") : await confirmBox(`Delete ${l.data.name}?`, "It has no cards yet.", "Delete") && "keep";
    if (!v || (v === "all" && !await confirmBox(`Delete ${n} card${n === 1 ? "" : "s"}?`, "They're removed from your collection everywhere. This can't be undone.", "Delete"))) return;
    for (const i of items) v === "all" ? Store.remove("items", i.id) : Store.save("items", { ...i, acquired_ref: null });
    if (SC.box === id) { SC.box = ""; SC.dest = "collection"; }
    Store.remove("logs", id); snapValue(); back();
  }
}

// ------------------------------------------------------------------------------------------------ trades: what you gave stays on record
/** Takes copies of a card out of the collection for a trade: this printing, finish and condition first, plain copies before special
    ones. x.id: the very line it was about, if it's still there. x.exact: no other printing or finish instead. Returns what left, with what it had cost, so past value and profit still add up after it's gone. */
function tradeTake(x) {
  const lots = []; let left = x.qty;
  const off = i => (i.card_id !== x.c.id) * 8 + (i.finish !== x.finish) * 4 + ((i.condition || "Near Mint") !== trCond(x)) * 2 + isSpecial(i) - (tradeN(i) ? 0.5 : 0) - (i.id === x.id) * 100;      // of equal copies, the one that was up for trade goes
  for (const i of Store.byName(x.c.name).filter(i => !isWant(i) && (!x.exact || (i.card_id === x.c.id && i.finish === x.finish && gradeKey(i.grade) === gradeKey(x.grade)))).sort((a, b) => off(a) - off(b))) {
    if (!left) break;
    const take = Math.min(left, i.qty), at = i.added_at || i.created_at; left -= take;
    lots.push({ qty: take, got: i.acquired_at || null, added: at ? localDay(new Date(at)) : localDay(), paid: i.purchase_price ?? null, start: gotWorth(i), price: i.price ?? null });
    const l = i.acquired_how === "opened" ? openedLog(i.acquired_ref) : null;
    if (l) Store.save("logs", { ...l, data: { ...l.data, gone: [...(l.data.gone || []), { card_id: i.card_id, name: i.name, finish: i.finish, qty: take, value: openedWorth(i), paid: i.purchase_price ?? null }] } });
    i.qty - take ? Store.save("items", { ...i, qty: i.qty - take }) : Store.remove("items", i.id);
  }
  return lots;
}
/** "Rhystic Study, Sol Ring + 2 more + $10" */
function tradeGave(d) {
  const g = d.give || [], cash = +d.cash?.[0] || 0, names = g.slice(0, 2).map(x => (x.qty > 1 ? x.qty + "× " : "") + x.name).join(", ") + (g.length > 2 ? ` + ${g.length - 2} more` : "");
  return [names, cash ? (d.src === "cm" ? "€" : "$") + cash.toFixed(2).replace(/\.00$/, "") : ""].filter(Boolean).join(" + ") || "nothing";
}
/** What the cards you gave had cost you, plus your cash. Null when any of them has no price paid. */
function tradeCost(d) {
  const g = d.give || []; if (d.src === "cm" || !g.every(x => x.lots?.length && x.lots.reduce((t, o) => t + o.qty, 0) === x.qty && x.lots.every(o => o.paid != null))) return null;
  return g.flatMap(x => x.lots).reduce((t, o) => t + o.paid * o.qty, 0) + (+d.cash?.[0] || 0);
}

// ------------------------------------------------------------------------------------------------ how you got a card
/** The line in a card's popup: when, how and for what. */
function gotLine(i) {
  const t = i.acquired_how === "traded" && Store.get("logs", i.acquired_ref), o = i.acquired_how === "opened" && openedLog(i.acquired_ref), each = i.qty > 1 ? " each" : "";
  const link = s => `<button class="btn text" style="padding:0;height:auto;min-height:0;font-size:inherit" data-a="from" data-v="" title="See where it came from">${s}</button>`;
  const when = i.acquired_at ? ` ${dayText(i.acquired_at)}` : "", paid = i.purchase_price;
  const how = t ? `Traded${when} for ${link(esc(tradeGave(t.data)))}` : o ? `Opened${when} in ${link(esc(o.data.name))}` : i.acquired_how === "gift" ? `Gift${when}` : i.acquired_how ? cap(i.acquired_how) + when : when ? `Got it${when}` : "";
  const cost = i.acquired_how === "gift" ? [] : i.acquired_how === "opened" ? [paid != null ? `Cost ${money(paid)}${each}` : "", i.acquired_value != null ? `worth ${money(i.acquired_value)} that day` : ""] : [paid == null ? "" : i.acquired_how === "traded" ? `Worth ${money(paid)}${each} then` : `Paid ${money(paid)}${each}`];
  const s = [how, ...cost].filter(Boolean).join(" · "); return s ? `<div style="margin-top:6px">${s}</div>` : "";
}
function gotFrom(i) { cardPopClose(true); if (i.acquired_how === "traded") tradeShow(i.acquired_ref); else go("opened", i.acquired_ref); }

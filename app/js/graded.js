/* Graded cards (slabs): their own section in the collection, reading a slab's label from a photo, and what that exact grade sells
   for. A slab is a normal collection line with a grade (items.grade; the basics are in ui.js next to Signed / Altered). The photo
   and the sales go through the graded-cards edge function to CardSight; without its key everything still works by hand. */
"use strict";

// ------------------------------------------------------------------------------------------------ prices
const GRADED_DAYS = 7;                                                   // a slab's sales are looked up again after this many days
const gradedAsk = async body => {
  const { data, error } = await Sync.sb.functions.invoke("graded-cards", { body });
  if (error || !data) throw new Error(error?.message || "no answer"); return data;
};
/** The line with the newest sales of its grade in it. One average replacing another is a price move; the first one isn't. */
function gradedApply(i, row) {
  const s = row?.s?.[gradeKey(i.grade)], g = i.grade; if (!row) return null;
  if (!s) return g.at ? null : { ...i, grade: { ...g, at: row.at } };                    // none now: an average from before stays, with its dates
  if (s.v === g.v && s.n === g.n && s.to === g.to) return null;
  const line = { ...i, grade: { ...g, v: s.v, n: s.n, from: s.from, to: s.to, at: row.at } }, p = gradeWorth(line.grade);
  if (p === i.price) return line;
  return g.my == null && g.v != null ? { ...reprice(i, p), grade: line.grade } : { ...line, price: p, price_prev: null, price_at: null };
}
/** Look up what your slabs sell for: these lines, or (once a day) all of them. The server only asks CardSight about ones it hasn't in a week. */
async function gradedRefresh(ids = null) {
  const today = localDay(); if (!Sync.user || navigator.onLine === false || Sync.partial() || (!ids && Store.meta.gradedDay === today)) return;
  const lines = ids ? ids.map(id => Store.get("items", id)).filter(i => i?.grade) : Store.rows("items").filter(isGraded);
  if (!lines.length) return;
  try {
    const cards = [...new Map(lines.map(i => [i.card_id + "|" + i.finish, { id: i.card_id, finish: i.finish, name: i.name, set: i.set_name, number: i.number }])).values()];
    const d = await gradedAsk({ cards, days: GRADED_DAYS });
    Store.setMeta("gradedReady", !d.off); if (d.off) return Store.setMeta("gradedDay", today);
    Store.setMeta("gradedSales", { ...(Store.meta.gradedSales || {}), ...d.rows });
    if (d.error) console.warn("graded prices", d.error); else if (!ids) Store.setMeta("gradedDay", today);
    let n = 0;
    for (const l of lines) { const i = Store.get("items", l.id), next = i?.grade && gradedApply(i, d.rows?.[i.card_id + "|" + i.finish]); if (next) { Store.save("items", next); n++; } }
    if (n && ["collection", "folder", "home"].includes(route.v) && !$("#sheet")) redraw();
  } catch (e) { console.warn("graded prices", e); }
}
/** No finished sale of this grade: what sellers ask for it, or for the same grade from the other companies. Only shown, never the price. */
function gradeAsks(i) {
  const row = i.grade && Store.meta.gradedSales?.[i.card_id + "|" + i.finish]?.s; if (!row?.asks || row[gradeKey(i.grade)]) return "";
  const own = row.asks[gradeKey(i.grade)], [, g, tier] = gradeKey(i.grade).split("|");
  const xs = own ? [[gradeKey(i.grade), own]] : Object.entries(row.asks).filter(([k]) => { const p = k.split("|"); return p[1] === g && p[2] === tier; }).sort((a, b) => b[1].n - a[1].n).slice(0, 3);
  if (!xs.length) return "";
  return `<div class="muted small" style="margin-top:4px">Sellers ask about ${xs.map(([k, a]) => { const [co, n, t] = k.split("|"); return `${money(a.v)} for ${esc(gradeText({ co, g: n, tier: t }))} (${a.n} listing${a.n === 1 ? "" : "s"})`; }).join(", ")}. Asking prices aren't sales, so they don't count in the price.</div>`;
}
/** On the edit screen: the sales behind a slab's price. */
function gradeSales(i) {
  const asks = gradeAsks(i); if (asks) return asks;
  const s = i.grade && Store.meta.gradedSales?.[i.card_id + "|" + i.finish]?.s?.[gradeKey(i.grade)]; if (!s?.last?.length) return "";
  return `<details class="small" style="margin-top:4px"><summary style="cursor:pointer">Latest sales</summary>${s.last.map(([p, d]) => `<div class="row" style="gap:10px"><span class="muted grow">${esc(dayText(d))}</span><b>${money(p)}</b></div>`).join("")}</details>`;
}

// ------------------------------------------------------------------------------------------------ the section
function slabButton() {
  const xs = Store.rows("items").filter(isGraded), v = xs.reduce((t, i) => t + (i.price || 0) * i.qty, 0);
  return `<button class="allbtn" onclick="go('folder','graded')">${icon("star")} Graded cards${xs.length ? ` <span class="muted small" style="font-weight:400">${xs.reduce((t, i) => t + i.qty, 0)} · ${moneyK(v)}</span>` : ""}</button>`;
}
/** Settings: the CardSight key. It's sent once and kept on the server; nothing here can read it back. */
const gradedPanel = () => `<div class="panel"><h2 style="margin-top:0">Graded cards</h2>
    <p class="small" style="margin-top:0">${Store.meta.gradedReady ? "✓ Connected to CardSight: it reads slab labels and gives recent sale prices by grade." : "Slab photos and sale prices by grade come from CardSight. Make a free account there, copy your API key and paste it here once."}</p>
    <div class="row wrap" style="gap:10px"><input id="gk" class="grow" type="password" autocomplete="off" placeholder="CardSight API key" style="min-width:180px"><button class="btn" onclick="gradedKeySave()">Save</button></div>
    <p class="muted small" style="margin-bottom:0"><a href="https://cardsight.ai/pricing" target="_blank" rel="noopener">cardsight.ai</a> · The key is kept locked on the server. Photos of slabs you add by picture are sent to CardSight, which may use them to train its card reading.</p></div>`;
async function gradedKeySave() {
  const e = $("#gk"), key = e?.value.trim(); if (!key) return toast("Paste your CardSight key first.");
  try {
    const d = await gradedAsk({ key }); if (!d.saved) return toast(d.error || "Couldn't save it. Try again in a moment.");
    Store.setMeta("gradedReady", true); Store.setMeta("gradedDay", ""); toast("Saved. Looking up your graded cards…"); redraw(); gradedRefresh();
  } catch (x) { console.warn(x); toast("Couldn't reach the server. Try again in a moment."); }
}

// ------------------------------------------------------------------------------------------------ adding a slab
/** A company and grade typed in a file: "TAG", "10 Pristine". null when there's no grade in it. */
function gradeFrom(co, grade, cert = "") {
  const c = String(co || "").trim().toUpperCase().slice(0, 12), t = String(grade || "").trim(), g = (t.match(/\d+(?:\.5)?/) || [])[0] || (/auth/i.test(t) ? "A" : ""); if (!c || !g) return null;
  return { co: c, g, tier: +g !== 10 ? "" : /black/i.test(t) ? "black" : /pristine/i.test(t) ? "pristine" : "", cert: String(cert || "").trim(), my: null };
}
const slabWords = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Which printing is in the slab, from the words on its label ("BLOOMBURROW #0343"). -> {c, finish, sure} or null. Sure: the set and
    number on the label lead to a card whose name is on it too. */
async function slabCard(slab) {
  const text = [...(slab.lines || []), slab.card ? `${slab.card.name} ${slab.card.set} #${slab.card.number}` : ""].join("\n"), w = ` ${slabWords(text)} `;
  const nums = [...new Set([...text.matchAll(/#\s*([a-z]?\d+[a-z]?)\b/gi)].map(m => m[1].replace(/^0+(?=.)/, "")))];
  const named = c => { const xs = slabWords(c.name).split(" ").filter(x => x.length > 2), n = xs.filter(x => w.includes(` ${x} `)).length; return xs.length > 0 && n / xs.length >= 0.5; };
  const finishOf = c => { const has = c.finishes || [], want = /\betched\b/i.test(text) ? "etched" : /\bfoil\b/i.test(text.replace(/\bnon[\s-]?foil\b/gi, "")) ? "foil" : "nonfoil"; return !has.length || has.includes(want) ? want : has[0]; };
  const sets = (await Cards.sets().catch(() => [])) .filter(s => { const n = slabWords(s.name); return n && w.includes(` ${n} `); }).sort((a, b) => b.name.length - a.name.length).slice(0, 4);
  for (const s of sets) for (const n of nums.slice(0, 3)) { const c = await Cards.printingAt(s.code, n); if (c && named(c)) return { c, finish: finishOf(c), sure: true }; }
  for (const guess of [slab.card?.name, ...(slab.lines || []).filter(l => !/#|\bmagic\b|\bfoil\b|^\W*\d{4}\b/i.test(l))].filter(Boolean).slice(0, 4)) {
    const c = await Cards.named(guess).catch(() => null); if (!c || !named(c)) continue;
    const ps = await Cards.printings(c).catch(() => []), hit = ps.filter(p => nums.includes(String(p.number).replace(/^0+(?=.)/, "")));
    const one = hit.length ? hit[0] : c; return { c: one, finish: finishOf(one), sure: hit.length === 1 };
  }
  return null;
}
/** The picture, smaller and without its location and camera data, as base64 JPEG. */
async function slabPhoto(file) {
  const b = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, 2200 / Math.max(b.width, b.height)), c = document.createElement("canvas");
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height); b.close?.();
  return c.toDataURL("image/jpeg", 0.9).split(",")[1];
}
/** The phone app can open the camera and photo picker from a page only since the build that has this. */
const slabPick = () => !PHONE || !!NativeBridge.canPickPhotos;
function slabAdd() {
  const pic = slabPick();
  const d = sheet(`<div class="shead" style="margin:-14px -18px 14px">Add a graded card</div>
    ${pic ? `<input type="file" id="sl_f" accept="image/*" hidden><button class="btn primary" style="width:100%" data-a="pic">${icon("camera")} Photo of the slab</button><p class="muted small">The whole label has to be in the picture, sharp and without glare on it. You check what it read before anything is added.</p>` : `<p class="muted small">Reading a photo of the slab needs the next phone app update. Until then, open schmidt-tcg.vercel.app in the phone's browser for that, or pick the card here.</p>`}
    <button class="btn tonal" style="width:100%;margin-top:6px" data-a="name">${icon("search")} Find the card by name</button>`, e => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (a === "pic") $("#sl_f").click(); else if (a === "name") { closeSheet(); slabByName(); } });
  const f = d.querySelector("#sl_f"); if (f) f.onchange = () => { const x = f.files[0]; if (x) slabRead(x); };
}
const slabByName = (grade = { co: "PSA", g: "10", tier: "", cert: "", my: null }) => cardFind({ title: "Which card is in the slab?", onPick: c => slabForm(c, { grade }) });
const slabForm = (c, o) => addSheet(c, { dest: "collection", grade: o.grade, finish: o.finish, top: o.top || "", added: () => { if (route.v !== "folder" || route.arg !== "graded") go("folder", "graded"); } });
async function slabRead(file) {
  closeSheet(); const d = sheet(`<div class="empty"><span class="spinner"></span><br><br>Reading the label…</div>`, () => {}), open = () => d.isConnected;
  const fail = (said, grade) => { if (!open()) return; closeSheet(); sheet(`<div class="shead" style="margin:-14px -18px 14px">Add a graded card</div><p>${said}</p><div class="row wrap" style="gap:10px"><button class="btn primary" data-a="again">${icon("camera", "s")} Another photo</button><button class="btn tonal" data-a="name">Find the card by name</button></div>`,
    e => { const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return; closeSheet(); a === "again" ? slabAdd() : slabByName(grade); }); };
  try {
    const r = await gradedAsk({ image: await slabPhoto(file) }); if (!open()) return;
    if (r.off) { Store.setMeta("gradedReady", false); return fail("Reading slab photos isn't set up yet. Add your free CardSight key in Settings → Graded cards."); }
    if (r.error) return fail(`Couldn't read it: ${esc(r.error)}.`);
    if (!r.slab) return fail("No graded slab found in that picture. Try one with the whole label in it and no glare.");
    const s = r.slab, grade = { co: s.co, g: s.g || "10", tier: s.tier || "", cert: s.cert || "", my: null }, hit = await slabCard(s); if (!open()) return;
    if (!hit) return fail(`It says <b>${esc(gradeText(grade))}</b>${s.cert ? `, cert ${esc(s.cert)}` : ""}, but I couldn't tell which card it is.`, grade);
    const same = s.cert && Store.rows("items").find(i => i.grade?.co === grade.co && (i.grade.cert || "").toLowerCase() === s.cert.toLowerCase() && !isWant(i));
    const check = [!s.g && "the grade (it couldn't be read)", !s.cert && "the cert number", (!hit.sure || !s.sure) && "the printing"].filter(Boolean);
    closeSheet(); slabForm(hit.c, { grade, finish: hit.finish, top: `<div class="small ${same || check.length ? "warn" : "good"}" style="margin-bottom:12px">${same ? "You already have this slab: the same cert number is in your collection." : check.length ? `Read from the label. Check ${esc(check.join(", "))}.` : "Read from the label. Look it over, then add it."}</div>` });
  } catch (e) { console.warn("slab", e); fail("Couldn't read that picture. Check your connection and try again."); }
}

// CardSight's answers, made small. Plain JS so node can test it (tools/app-check/graded.test.js).

/** A grading company's short name, however it's written. */
export function company(s) {
  const t = String(s || "").toLowerCase();
  if (/beckett|\bbgs\b|\bbvg\b/.test(t)) return "BGS";
  if (/\bcgc\b|\bcsg\b|certified guaranty/.test(t)) return "CGC";
  if (/\bpsa\b|professional sports/.test(t)) return "PSA";
  if (/\bsgc\b/.test(t)) return "SGC";
  if (/\btag\b|technical authentication/.test(t)) return "TAG";
  if (/\bace\b/.test(t)) return "ACE";
  return String(s || "").trim().toUpperCase().slice(0, 12);
}
/** The 10s above a normal 10: BGS Black Label, and the Pristine 10 of BGS, CGC, SGC and TAG. They sell for far more, so they never mix. */
export const tier = s => /black\s*label|\bblack\b/i.test(s || "") ? "black" : /pristine/i.test(s || "") ? "pristine" : "";
/** What a "10" without another word on it is. A plain BGS 10 is always a Pristine. */
export const tierOf = (co, g, words) => +g !== 10 || !["BGS", "CGC", "SGC", "TAG"].includes(co) ? "" : tier(words) || (co === "BGS" ? "pristine" : "");
const gradeOf = s => (String(s || "").match(/\d+(?:\.5)?/) || [])[0] || (/auth|^\s*au?\s*$/i.test(s || "") ? "A" : "");

const DAY = 864e5, day = s => String(s || "").slice(0, 10);
/** The recent average: every sale of the last 90 days (the newest 10 at most). None that recent: the last 3 of the past year. */
export function average(sales, now = Date.now()) {
  const xs = sales.filter(s => s.p > 0 && Date.parse(s.d) > now - 365 * DAY).sort((a, b) => b.d.localeCompare(a.d));
  const fresh = xs.filter(s => Date.parse(s.d) > now - 90 * DAY).slice(0, 10), use = fresh.length ? fresh : xs.slice(0, 3);
  if (!use.length) return null;
  return { v: Math.round(use.reduce((t, s) => t + s.p, 0) / use.length * 100) / 100, n: use.length, from: use[use.length - 1].d, to: use[0].d, last: use.slice(0, 5).map(s => [s.p, s.d, s.t]) };
}
/** Is this sale of the finish we're after? A card's normal and foil copies can share one CardSight card. only: this printing has no
 *  other finish, so a title that doesn't say foil is still one. */
function finishFits(r, finish, only = true) {
  const s = `${r.parallel_name || ""} ${r.title || ""}`, foil = /\bfoil\b/i.test(s.replace(/\bnon[\s-]?foil\b/gi, "")), etched = /\betched\b/i.test(s);
  return finish === "etched" ? etched || !foil : finish === "foil" ? !etched && !/\bnon[\s-]?foil\b/i.test(s) && (only || foil) : !foil && !etched;
}
/** /v1/pricing/{card} -> {"PSA|10|": {v, n, from, to, last}}. Only finished auctions: a Buy It Now price is what a seller asks, not a sale. */
export function salesByGrade(data, finish = "nonfoil", now = Date.now(), only = true) {
  const by = {};
  for (const c of data?.graded || []) for (const g of c.grades || []) for (const r of g.records || []) {
    if (r.listing_type && r.listing_type !== "auction") continue;
    if (typeof r.price !== "number" || !r.date || !finishFits(r, finish, only)) continue;
    const co = company(c.company_name), n = gradeOf(g.grade_value); if (!n) continue;
    const k = `${co}|${n}|${tierOf(co, n, `${g.grade_value} ${r.title || ""}`)}`;
    (by[k] || (by[k] = [])).push({ p: r.price, d: day(r.date), t: String(r.title || "").slice(0, 120) });
  }
  const out = {}; for (const k in by) { const a = average(by[k], now); if (a) out[k] = a; }
  return out;
}

/** What sellers ask for each grade (Buy It Now), shown when a grade has no finished sale. The middle one of the last 90 days (the newest 10 at most), or
 *  of the past year, so one dreamer doesn't move it. Never used as a price: {"PSA|10|": {v, n, to}}. */
export function asksByGrade(data, finish = "nonfoil", now = Date.now(), only = true) {
  const by = {}, out = {};
  for (const c of data?.graded || []) for (const g of c.grades || []) for (const r of g.records || []) {
    if (r.listing_type !== "fixed" || !(r.price > 0) || !(Date.parse(r.date) > now - 365 * DAY) || !finishFits(r, finish, only)) continue;
    const co = company(c.company_name), n = gradeOf(g.grade_value); if (!n) continue;
    const k = `${co}|${n}|${tierOf(co, n, `${g.grade_value} ${r.title || ""}`)}`; (by[k] || (by[k] = [])).push({ p: r.price, d: day(r.date) });
  }
  for (const k in by) { const all = by[k].sort((a, b) => b.d.localeCompare(a.d)), fresh = all.filter(x => Date.parse(x.d) > now - 90 * DAY), xs = (fresh.length ? fresh : all).slice(0, 10), ps = xs.map(x => x.p).sort((a, b) => a - b), m = ps.length >> 1; out[k] = { v: ps.length % 2 ? ps[m] : (ps[m - 1] + ps[m]) / 2, n: ps.length, to: xs[0].d }; }
  return out;
}

const words = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const num = s => String(s ?? "").trim().toLowerCase().replace(/^0+(?=.)/, "");
/** Which CardSight card is this printing? The name and the number must match, and the set when more than one is left. null = not sure. */
export function pickCard(list, card) {
  const front = words(card.name.split(" // ")[0]), setOf = x => words(`${x.setName || x.set?.name || ""} ${x.releaseName || x.release?.name || ""}`);
  const same = (list || []).filter(x => { const n = words(String(x.name || "").split(" // ")[0]); return (n === front || n === words(card.name)) && num(x.number ?? x.cardNumber) === num(card.number); });
  const inSet = same.filter(x => ` ${setOf(x)} `.includes(` ${words(card.set)} `));
  return inSet.length ? inSet[0] : null;
}
const BARE = new Set(["edition", "limited", "the", "of"]), setWords = card => words(card.set).split(" ").filter(w => w && !BARE.has(w));
/** What to look for in the listing titles. Short on purpose: the more words, the more sales it misses. */
export const titleQuery = card => [card.name.split(" // ")[0].split(",")[0], ...setWords(card), ...(card.alone ? [] : [card.number])].join(" ").slice(0, 200);
/** Sales and listings CardSight has but never tied to a card, found by their title (/v1/pricing/search), added to the card's own.
 *  Strict, because titles are all there is: the name, the set, a company with a grade, and the number (card.alone: the set has only one
 *  printing of it, so a title without a number is fine too). */
export function withTitles(data, results, card, id) {
  const key = r => `${r.price}|${day(r.date)}|${words(r.title)}`, had = new Set((data?.graded || []).flatMap(c => (c.grades || []).flatMap(g => (g.records || []).map(key)))), more = [];
  const name = words(card.name.split(" // ")[0]).split(" ").filter(w => w.length > 2 && w !== "the"), set = setWords(card), no = num(card.number);
  const NOT = "commander|promo|prerelease|proxy|custom|signed|autograph|auto|altered|misprint|lot|german|italian|french|spanish|japanese|foreign|fbb".split("|").filter(w => !words(`${card.set} ${card.name}`).split(" ").includes(w));
  for (const r of results || []) {
    const t = words(r.title).split(" "), tied = r.matched_card?.id ?? r.matched_card?.card_id; if ((tied && tied !== id) || had.has(key(r))) continue;
    if (!set.length || !set.every(w => t.includes(w)) || NOT.some(w => t.includes(w)) || !name.length || !t.includes(name[0]) || name.filter(w => t.includes(w)).length < name.length * 0.6) continue;
    const said = [...String(r.title).matchAll(/#\s*0*(\w+)/g)].map(m => num(m[1])), here = said.length ? said.includes(no) : t.some(w => num(w) === no); if (!here && (said.length || !card.alone)) continue;
    const m = String(r.title).match(/\b(PSA|BGS|BECKETT|CGC|SGC|TAG|ACE)\s+(?:(?:GEM|MINT|MT|PRISTINE|BLACK|LABEL|GRADED?)[\s-]+)*(10|[1-9](?:\.5)?|AUTH\w*)(?![\d.])/i); if (!m) continue;
    had.add(key(r)); more.push({ company_name: m[1], grades: [{ grade_value: m[2], records: [r] }] });
  }
  return { ...data, graded: [...(data?.graded || []), ...more] };
}
/** What /v1/identify says about the slab in a photo: {co, g, tier, cert, sure, lines, card}. null = no slab seen. */
export function readSlab(data) {
  const rank = { High: 3, Medium: 2, Low: 1 }, xs = (data?.detections || []).filter(d => d.grading?.company?.name).sort((a, b) => (b.zIndex ?? -99) - (a.zIndex ?? -99) || (rank[b.grading.confidence] || 0) - (rank[a.grading.confidence] || 0));
  const d = xs[0]; if (!d) return null;
  const s = d.grading, co = company(s.company.name), g = gradeOf(s.grade?.value) || gradeOf(s.grade?.condition), c = d.card || {};
  const str = (v, n) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
  return { co, g, tier: tierOf(co, g, `${s.labelTier || ""} ${s.grade?.condition || ""}`), cert: str(s.certNumber, 30).replace(/[^\w-]/g, ""), sure: s.confidence === "High",
    lines: (s.labelText || []).slice(0, 20).map(l => str(l, 200)), card: c.name ? { name: str(c.name, 200), number: str(c.number, 20), set: str(`${c.setName || c.set?.name || ""} ${c.releaseName || c.release?.name || ""}`, 200) } : null, slabs: xs.length };
}

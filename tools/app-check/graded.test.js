/* Graded cards: what the label says, which sales count, and the price a slab gets.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const ROOT = path.join(__dirname, "../.."), JS = path.join(ROOT, "app/js"), J = x => JSON.parse(JSON.stringify(x));
const parse = import("data:text/javascript," + encodeURIComponent(fs.readFileSync(path.join(ROOT, "supabase/functions/graded-cards/parse.js"), "utf8")));
const NOW = Date.parse("2026-12-30T12:00:00Z");
const rec = (price, date, o = {}) => ({ price, date, source: "ebay", listing_type: "auction", title: "Lumra Raised Foil", ...o });

test("only finished auctions of that exact company and grade count, newest 90 days first", async () => {
  const { salesByGrade } = await parse;
  const data = { graded: [
    { company_name: "TAG", grades: [{ grade_value: "10", records: [rec(400, "2026-12-01"), rec(500, "2026-11-01"), rec(100, "2026-05-01"), rec(9999, "2026-12-02", { listing_type: "fixed" }), rec(2000, "2026-12-03", { title: "Lumra foil TAG Pristine 10" })] }] },
    { company_name: "PSA", grades: [{ grade_value: "10", records: [rec(300, "2026-06-01"), rec(330, "2026-05-01"), rec(360, "2026-04-01"), rec(9000, "2026-03-01"), rec(1, "2024-01-01")] }, { grade_value: "9", records: [rec(50, "2026-12-20")] }] },
    { company_name: "Beckett", grades: [{ grade_value: "10", records: [rec(3000, "2026-12-20", { title: "BGS 10 Black Label foil" }), rec(600, "2026-12-21", { title: "BGS 10 foil" })] }] }] };
  const s = salesByGrade(data, "foil", NOW);
  assert.deepEqual([s["TAG|10|"].v, s["TAG|10|"].n, s["TAG|10|"].from, s["TAG|10|"].to], [450, 2, "2026-11-01", "2026-12-01"]);
  assert.equal(s["TAG|10|pristine"].v, 2000);
  assert.deepEqual([s["PSA|10|"].v, s["PSA|10|"].n], [330, 3]);                         // none in 90 days: the last 3 of the year
  assert.equal(s["PSA|9|"].v, 50); assert.equal(s["BGS|10|black"].v, 3000); assert.equal(s["BGS|10|pristine"].v, 600);
});
test("foil and normal sales don't mix", async () => {
  const { salesByGrade } = await parse, g = rs => ({ graded: [{ company_name: "PSA", grades: [{ grade_value: "10", records: rs }] }] });
  const d = g([rec(90, "2026-12-01", { title: "Card foil PSA 10" }), rec(20, "2026-12-01", { title: "Card PSA 10" }), rec(22, "2026-12-01", { title: "Card non-foil PSA 10" })]);
  assert.equal(salesByGrade(d, "nonfoil", NOW)["PSA|10|"].v, 21);
  assert.equal(salesByGrade(g([rec(90, "2026-12-01", { title: "x foil" }), rec(22, "2026-12-01", { title: "x non-foil" })]), "foil", NOW)["PSA|10|"].v, 90);
});
test("the CardSight card must match the name, number and set", async () => {
  const { pickCard } = await parse, L = { name: "Lumra, Bellow of the Woods", number: "343", set: "Bloomburrow" };
  const x = (id, name, number, setName, releaseName) => ({ id, name, number, setName, releaseName });
  assert.equal(pickCard([x("a", "Lumra, Bellow of the Woods", "183", "Base", "Bloomburrow"), x("b", "Lumra Bellow of the Woods", "0343", "Base", "2024 Magic Bloomburrow")], L).id, "b");
  assert.equal(pickCard([x("c", "Lumra, Bellow of the Woods", "343", "Base", "Some Other Set")], L), null);
  assert.equal(pickCard(undefined, L), null);
});
test("a slab reading: company, grade, tier and cert, cleaned up", async () => {
  const { readSlab } = await parse;
  const s = readSlab({ detections: [{ confidence: "High", card: {}, grading: { confidence: "High", company: { name: "TAG" }, grade: { value: "10", condition: "GEM MINT" }, certNumber: " Y6304908 ", labelText: ["LUMRA, BELLOW OF THE WOODS"] } }] });
  assert.deepEqual([s.co, s.g, s.tier, s.cert, s.sure, s.card], ["TAG", "10", "", "Y6304908", true, null]);
  assert.equal(readSlab({ detections: [{ card: {}, grading: { confidence: "Low", company: { name: "BGS" }, grade: { value: "10" }, labelTier: "black" } }] }).tier, "black");
  assert.equal(readSlab({ detections: [{ card: { name: "Forest" } }] }), null);
});

function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: () => null, setItem() {} },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "binder", "views_search", "tags", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "deck_print", "views_game", "graded", "views_extra", "opened"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`redraw = redrawBehind = () => {}; Sync.soon = Sync.run = () => {}; Sync.partial = () => false; Sync.user = { id: "u" }; Store._put = () => {}; Store.cacheSetMany = () => {}; toast = () => {}; route = { v: "folder", arg: "graded" };
    var L = { id: "lum", name: "Lumra, Bellow of the Woods", setCode: "BLB", setName: "Bloomburrow", number: "343", finishes: ["foil"], prices: { usd: null, usd_foil: 250 } }, O = { ...L, id: "lum2", number: "183", finishes: ["nonfoil", "foil"], prices: { usd: 8, usd_foil: 10 } };
    Cards.getMany = async () => { const m = new Map([["lum", L], ["lum2", O]]); m.failed = []; return m; }; snapValue = checkAlerts = () => {}; ibKeep = () => {};
    var TAG = (o = {}) => ({ co: "TAG", g: "10", tier: "", cert: "Y1", my: null, ...o }), ANSWER = { rows: {} }; Sync.sb = { functions: { invoke: async (n, { body }) => ({ data: typeof ANSWER === "function" ? ANSWER(body) : ANSWER }) } };`);
  return { run, rows: () => J(run(`Store.rows("items")`)) };
}
test("every slab is its own line, and plain copies never join it", () => {
  const a = app();
  a.run(`addCopies(L, { finish: "foil", marks: { grade: TAG() } }); addCopies(L, { finish: "foil", marks: { grade: TAG() } }); addCopies(L, { finish: "foil" }); addCopies(L, { finish: "foil" })`);
  assert.deepEqual(a.rows().map(r => [r.qty, r.grade?.co || ""]).sort(), [[1, "TAG"], [1, "TAG"], [2, ""]]);
});
test("in its own section and in the whole collection, not from a wishlist", () => {
  const a = app();
  a.run(`addCopies(L, { finish: "foil", marks: { grade: TAG() } }); addCopies(O, {})`);
  assert.equal(a.run(`ibRows("graded").length`), 1); assert.equal(a.run(`ibRows("all").length`), 2);
  a.run(`IB.q = "tag 10"`); assert.equal(a.run(`ibRows("all").length`), 1); a.run(`IB.q = "y1"`); assert.equal(a.run(`ibRows("all").length`), 1);
  a.run(`IB.q = ""; IB.f.marks = ["grade"]`); assert.equal(a.run(`ibRows("all").length`), 1);
  assert.ok(!a.run(`V.folder("graded")`).includes("was deleted")); assert.ok(a.run(`V.folder("graded")`).includes("TAG 10"));
});
test("a slab takes its grade's average, and the daily price update leaves it alone", async () => {
  const a = app();
  a.run(`addCopies(L, { finish: "foil", marks: { grade: TAG() } })`); assert.equal(a.rows()[0].price, 250);      // nothing known yet: the ungraded price
  a.run(`ANSWER = { rows: { "lum|foil": { at: "2026-12-30T00:00:00Z", s: { "TAG|10|": { v: 450, n: 2, from: "2026-11-01", to: "2026-12-01", last: [] }, "PSA|10|": { v: 465, n: 5, from: "2026-11-01", to: "2026-12-01", last: [] } } } } }`);
  await a.run(`gradedRefresh()`); let r = a.rows()[0];
  assert.equal(r.price, 450); assert.equal(r.price_prev, null); assert.equal(a.run(`dayMove(Store.rows("items")[0])`), 0);
  await a.run(`refreshPrices(true)`); assert.equal(a.rows()[0].price, 450);
  a.run(`Store.meta.gradedDay = ""; ANSWER.rows["lum|foil"].s["TAG|10|"] = { v: 480, n: 3, from: "2026-11-01", to: "2026-12-29", last: [] }`);
  await a.run(`gradedRefresh()`); r = a.rows()[0]; assert.equal(r.price, 480); assert.equal(a.run(`dayMove(Store.rows("items")[0])`), 30);
});
test("your own value wins, and another grade forgets the old one's sales", async () => {
  const a = app();
  assert.equal(a.run(`gradeWorth({ my: 700, v: 450 })`), 700);
  assert.deepEqual(J(a.run(`gradeSet({ co: "TAG", g: "10", tier: "", cert: "Y1", my: null, v: 450, n: 2 }, { co: "PSA" })`)), { co: "PSA", g: "10", tier: "", cert: "Y1", my: null });
  assert.equal(a.run(`gradeSet({ co: "TAG", g: "10", tier: "", cert: "Y1", my: null, v: 450, n: 2 }, { cert: "Y2" }).v`), 450);
  a.run(`addCopies(L, { finish: "foil", marks: { grade: TAG({ my: 700 }) } }); ANSWER = { rows: { "lum|foil": { at: "2026-12-30T00:00:00Z", s: { "TAG|10|": { v: 450, n: 2, from: "2026-11-01", to: "2026-12-01", last: [] } } } } }`);
  await a.run(`gradedRefresh()`); assert.equal(a.rows()[0].price, 700); assert.equal(a.rows()[0].grade.v, 450);
});
test("no sales of that grade: the ungraded price, and it says so", async () => {
  const a = app(); a.run(`addCopies(L, { finish: "foil", marks: { grade: TAG() } }); ANSWER = { rows: { "lum|foil": { at: "2026-12-30T00:00:00Z", s: {} } } }`);
  await a.run(`gradedRefresh()`); const r = a.rows()[0]; assert.equal(r.price, 250); assert.match(a.run(`gradeNote(Store.rows("items")[0].grade)`), /No TAG 10 sales found.*ungraded/);
});
test("the words on the label find the exact printing", async () => {
  const a = app(); a.run(`Cards.sets = async () => [{ code: "BLB", name: "Bloomburrow" }, { code: "BLC", name: "Bloomburrow Commander" }, { code: "MAG", name: "Magic" }]; Cards.printingAt = async (s, n) => s === "BLB" ? [L, O].find(c => c.number === n) || null : null; Cards.named = async () => null`);
  const read = lines => a.run(`slabCard({ lines: ${JSON.stringify(lines)}, card: null })`);
  let r = J(await read(["LUMRA, BELLOW OF THE WOODS", "2024 MAGIC: THE GATHERING", "BLOOMBURROW #0343", "BORDERLESS - RAISED FOIL - MR"])); assert.deepEqual([r.c.id, r.finish, r.sure], ["lum", "foil", true]);
  r = J(await read(["2024 MAGIC BLOOMBURROW", "LUMRA BELLOW/WOODS #183", "GEM MT"])); assert.deepEqual([r.c.id, r.finish], ["lum2", "nonfoil"]);
  assert.equal(await read(["2024 MAGIC BLOOMBURROW", "MABEL #343"]), null);                 // the number says Lumra, the name doesn't: not that card
});
test("a grade comes back from an exported file", () => {
  const a = app(); assert.deepEqual(J(a.run(`gradeFrom("cgc", "10 Pristine", "42")`)), { co: "CGC", g: "10", tier: "pristine", cert: "42", my: null }); assert.equal(a.run(`gradeFrom("", "10")`), null);
  assert.equal(a.run(`gradeFrom("BGS", gradeText({ co: "BGS", g: "10", tier: "black" }).slice(4)).tier`), "black");
});
test("asking prices are never sales, and foil has to be said when the printing has other finishes", async () => {
  const { salesByGrade, asksByGrade } = await parse, r = (price, date, x = {}) => ({ price, date, listing_type: "fixed", title: "2024 MTG BLOOMBURROW #343 LUMRA PSA 10", ...x });
  const data = { graded: [{ company_name: "PSA", grades: [{ grade_value: "10", records: [r(2250, "2026-10-27"), r(3000, "2026-10-14"), r(1725, "2026-08-31"), r(9, "2025-01-01")] }] }, { company_name: "CGC", grades: [{ grade_value: "AU", records: [r(780, "2026-10-26", { listing_type: "auction", title: "CGC AUTH" })] }] }] };
  assert.deepEqual(Object.keys(salesByGrade(data, "foil", NOW)), ["CGC|A|"]); assert.deepEqual(asksByGrade(data, "foil", NOW), { "PSA|10|": { v: 2625, n: 2, to: "2026-10-27" } });
  assert.deepEqual(asksByGrade(data, "foil", NOW, false), {});
});
test("a sale CardSight never tied to the card is found by its title, and nothing else is", async () => {
  const { withTitles, titleQuery, salesByGrade } = await parse, L = { name: "Lumra, Bellow of the Woods", number: "343", set: "Bloomburrow" }, r = (title, o = {}) => ({ price: 1175, date: "2026-11-13", listing_type: "auction", title, ...o });
  assert.equal(titleQuery(L), "Lumra bloomburrow 343"); assert.equal(titleQuery({ name: "Underground Sea", number: "290", set: "Revised Edition", alone: true }), "Underground Sea revised");
  const real = "2024 MTG BLOOMBURROW #343 LUMRA BELLOW/WOODS ANIME BORDERLESS-RAISED FOIL PSA 10", kept = (xs, c = L, own = null) => withTitles(own, xs, c, "id").graded.map(g => `${g.company_name} ${g.grades[0].grade_value}`);
  assert.deepEqual(kept([r(real), r(real)]), ["PSA 10"]);                                                         // the same one twice counts once
  assert.equal(salesByGrade(withTitles(null, [r(real)], L, "id"), "foil", NOW)["PSA|10|"].v, 1175);
  assert.deepEqual(kept([r(real.replace("343", "183")), r(real.replace("PSA 10", "NM")), r(real.replace("BLOOMBURROW", "FOUNDATIONS")), r(real.replace("LUMRA", "MABEL")), r("Signed " + real), r(real, { matched_card: { card_id: "another" } })]), []);
  assert.deepEqual(kept([r(real, { matched_card: { card_id: "id" } })], L, { graded: [{ company_name: "PSA", grades: [{ grade_value: "10", records: [r(real)] }] }] }), ["PSA 10"]);
  const sea = { name: "Underground Sea", number: "290", set: "Revised Edition" }, t = [r("1994 Magic MTG Revised Edition Underground Sea BGS 9 Mint (03)"), r("PSA 9 Tundra Revised 1994 MTG"), r("Foreign Underground Sea Revised PSA 8")];
  assert.deepEqual(kept(t, sea), []); assert.deepEqual(kept(t, { ...sea, alone: true }), ["BGS 9"]);               // no number in the title: fine only when the set has one printing
});
test("no sales of that grade: an estimate from the rest of the graded market, with its range, marked as one", async () => {
  const a = app(), S = v => JSON.stringify(v), est = (s, g, raw) => J(a.run(`gradeEst(${S(s)}, ${S(g)}, ${raw ?? null})`)), T10 = { co: "TAG", g: "10", tier: "" };
  const market = { "PSA|10|": { v: 1175, n: 1, last: [[1175, "2026-11-13", "x"]] }, asks: { "PSA|10|": { v: 2250, n: 5 }, "CGC|10|": { v: 2000, n: 1 }, "CGC|10|pristine": { v: 3500, n: 1 } } };
  assert.deepEqual(est(market, T10), { v: 1690, lo: 1175, hi: 2250, s: 1, a: 6, who: ["PSA 10", "CGC 10"], by: "same" });
  assert.deepEqual(est({ asks: market.asks }, T10), { v: 2210, lo: 2000, hi: 2250, s: 0, a: 6, who: ["PSA 10", "CGC 10"], by: "same" });
  assert.equal(est({ "PSA|10|": { v: 1200, n: 3 }, asks: market.asks }, T10).v, 1200);                             // enough real sales: asking prices don't count
  assert.deepEqual([est({ "PSA|9|": { v: 100, n: 3 }, "PSA|10|": { v: 300, n: 3 } }, { co: "BGS", g: "9.5", tier: "" })].map(e => [e.v, e.by])[0], [200, "between"]);
  assert.deepEqual([est({ "PSA|9|": { v: 100, n: 1 } }, T10, 250)].map(e => [e.v, e.by])[0], [250, "least"]);      // a 10 isn't worth less than a 9, or than no grade
  assert.equal(est({ "PSA|10|": { v: 300, n: 3 } }, { co: "PSA", g: "7", tier: "" }), null); assert.equal(est({}, T10), null);
  a.run(`IBC.set("lum", L); addCopies(L, { finish: "foil", marks: { grade: TAG() } }); ANSWER = { rows: { "lum|foil": { at: "2026-12-30T00:00:00Z", s: ${S(market)} } } }`);
  await a.run(`gradedRefresh()`); let r = a.rows()[0]; assert.equal(r.price, 1690); assert.equal(a.run(`dayMove(Store.rows("items")[0])`), 0);
  assert.match(a.run(`gradeNote(Store.rows("items")[0].grade)`), /^Estimate, range \$1,?175\.00 to \$2,?250\.00\. No TAG 10 sales in the past year, so it's based on 1 sale and 6 asking prices of PSA 10 and CGC 10\.$/);
  const form = a.run(`cardForm(Store.rows("items")[0], { cond: true, raw: gradeRaw(Store.rows("items")[0]), price: 1690, img: "", id: "lum", name: "x", set: "BLB", number: "343", dest: "", folders: [], count: cfView([], cfDraft(null, Store.rows("items")[0])) })`);
  assert.match(form, /~\$1,?690\.00/); assert.match(form, /Ungraded: \$250\.00/); assert.match(a.run(`gradeSales(Store.rows("items")[0])`), /PSA 10 sold.*1,?175/);
  await a.run(`refreshPrices(true)`); assert.equal(a.rows()[0].price, 1690);
  a.run(`Store.meta.gradedDay = ""; ANSWER.rows["lum|foil"].s["TAG|10|"] = { v: 1800, n: 1, from: "2026-12-29", to: "2026-12-29", last: [] }`);      // a real sale takes over
  await a.run(`gradedRefresh()`); r = a.rows()[0]; assert.equal(r.price, 1800); assert.equal(r.grade.est, undefined); assert.equal(a.run(`dayMove(Store.rows("items")[0])`), 0);
  assert.equal(a.run(`gradeNow({ ...Store.rows("items")[0], card_id: "lum2" }, Store.rows("items")[0]).v`), undefined);                                 // another printing: not its sales
});

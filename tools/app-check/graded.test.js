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
  for (const f of ["core", "cards", "ui", "views_library", "binder", "views_search", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "deck_print", "views_game", "graded", "views_extra", "opened"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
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
test("no finished sale: what sellers ask is shown, and never becomes the price", async () => {
  const { salesByGrade, asksByGrade } = await import("../../supabase/functions/graded-cards/parse.js"), now = Date.parse("2026-12-30T12:00:00Z");
  const rec = (price, date, x = {}) => ({ price, date, listing_type: "fixed", title: "2024 MTG BLOOMBURROW #343 LUMRA PSA 10", ...x });
  const data = { graded: [{ company_name: "PSA", grades: [{ grade_value: "10", records: [rec(2250, "2026-10-27"), rec(3000, "2026-09-14"), rec(1725, "2026-08-31"), rec(9, "2025-01-01")] }] }, { company_name: "CGC", grades: [{ grade_value: "AU", records: [rec(780, "2026-10-26", { listing_type: "auction", title: "CGC AUTH" })] }] }] };
  assert.deepEqual(Object.keys(salesByGrade(data, "foil", now)), ["CGC|A|"]); assert.deepEqual(asksByGrade(data, "foil", now), { "PSA|10|": { v: 2250, n: 3, to: "2026-10-27" } });
  const a = app(); a.run(`addCopies(L, { finish: "foil", marks: { grade: TAG() } }); ANSWER = { rows: { "lum|foil": { at: "2026-12-30T00:00:00Z", s: { asks: { "PSA|10|": { v: 2250, n: 3, to: "2026-10-27" }, "PSA|9|": { v: 900, n: 1, to: "2026-10-27" } } } } } }`);
  await a.run(`gradedRefresh()`); assert.equal(a.rows()[0].price, 250);
  const t = a.run(`gradeSales(Store.rows("items")[0])`); assert.match(t, /2,?250.*PSA 10 \(3 listings\)/); assert.ok(!t.includes("PSA 9"));
});

/* The value chart counts a card from the day you got it, not the day it was added.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app(items, points) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: () => null, setItem() {} },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "cardpop", "views_library", "graded", "binder", "views_extra"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  Object.assign(ctx, { ITEMS: items, POINTS: points });
  const run = code => vm.runInContext(code, ctx);
  run(`ITEMS.forEach((i, k) => Store.data.items.set("i" + k, { id: "i" + k, name: "Card " + k, qty: 1, ...i }));
    POINTS.forEach(([day, value, cards], k) => Store.data.logs.set("l" + k, { id: "l" + k, kind: "value", day, data: { value, cards }, updated_at: day }));`);
  return { run, series: () => JSON.parse(JSON.stringify(run("valueSeries()"))) };
}
const DUAL = { price: 600, purchase_price: 300, acquired_at: "2025-12-22", added_at: "2026-12-30T15:00:00Z" };
const POINTS = [["2026-12-15", 1000, 10], ["2026-12-24", 1100, 10], ["2026-12-30", 1700, 11]];
test("a card you got a year ago starts the chart that day, at what you paid", () => {
  const s = app([DUAL], POINTS).series();
  assert.deepEqual(s[0], { day: "2025-12-22", v: 300, n: 1, est: true });
  assert.ok(s.every((p, i) => !i || p.day > s[i - 1].day));
  const mid = s.find(p => p.day >= "2026-06-22"); assert.ok(mid.v > 440 && mid.v < 460, String(mid.v));
});
test("saved points from before it was added get it too; later ones aren't counted twice", () => {
  const s = app([DUAL], POINTS).series(), at = d => s.find(p => p.day === d);
  assert.ok(at("2026-12-24").v > 1690 && at("2026-12-24").v < 1700); assert.equal(at("2026-12-24").n, 11);
  assert.deepEqual(at("2026-12-30"), { day: "2026-12-30", v: 1700, n: 11 });
});
test("no dates, or a date after it was added: the saved points stay as they are", () => {
  assert.deepEqual(app([{ price: 5, added_at: "2026-12-20T15:00:00Z" }, { ...DUAL, acquired_at: "2027-01-02" }], POINTS).series().map(p => [p.day, p.v]), POINTS.map(p => [p[0], p[1]]));
});
test("the chart draws the estimate dashed and never makes a broken line", () => {
  const { run } = app([DUAL], POINTS); run(`VH.range = "all"`);
  const h = run("valueChart()"); assert.match(h, /stroke-dasharray/); assert.match(h, /Dec 22, 2025/); assert.doesNotMatch(h, /NaN|Infinity/);
});
test("the axes use round dollars and real dates, for any amount or length of time", () => {
  const { run } = app([], POINTS), y = (a, b) => run(`vhYTicks(${a}, ${b}).map(t => t.label).join(" ")`), x = (a, b) => run(`vhXTicks(dayNum("${a}"), dayNum("${b}")).map(t => t.label).join(", ")`);
  assert.equal(y(2500, 12353), "$0 $5K $10K $15K"); assert.equal(y(4703.43, 4709.79), "$4,695 $4,700 $4,705 $4,710 $4,715");
  assert.equal(x("2026-12-24", "2026-12-30"), "Dec 24, Dec 25, Dec 26, Dec 27, Dec 28, Dec 29, Dec 30");
  assert.equal(x("2025-12-22", "2026-12-29"), "Jan 2026, Mar, May, Jul, Sep, Nov");
  for (const [a, b] of [[0, 0], [0, 0.03], [5, 5], [999, 1001], [100, 250000], [4703.4, 4703.5]]) run(`(() => { const t = vhYTicks(${a}, ${b}); if (!(t[0].v <= ${a} && t.at(-1).v >= ${b} && t.length > 1 && t.length < 8 && new Set(t.map(k => k.label)).size === t.length)) throw new Error("${a} to ${b}: " + t.map(k => k.label)); })()`);
  for (const d of [1, 8, 30, 91, 99, 200, 365, 700, 1500, 4000]) { const n = run(`vhXTicks(20000, ${20000 + d}).length`); assert.ok(n >= 2 && n <= 9, `${d} days: ${n}`); }
});
test("the readout gives the day, value and cards, and says when it's an estimate", () => {
  const { run } = app([DUAL], POINTS); run(`VH.range = "all"; valueChart()`);
  const last = run(`vhTip(VH.pts.at(-1))`), old = run(`vhTip(VH.pts[0])`);
  assert.match(last, /<b>\$1,700\.00<.*Wed, Dec 30, 2026.*11 cards/s); assert.doesNotMatch(last, /Estimate/); assert.match(old, /About \$300\.00.*Mon, Dec 22, 2025.*1 card<.*Estimate/s);
});
test("a range with too few days still lets you pick another one", () => {
  const { run } = app([], [["2020-01-01", 5, 1], ["2020-01-05", 6, 1]]); run(`VH.range = "1m"`);
  const h = run("valueChart()"); assert.match(h, /Pick a longer one/); assert.match(h, /vhRange\('all'\)/);
});

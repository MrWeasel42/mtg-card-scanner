/* The day you got a card: read from a CSV or the edit sheet, kept apart from the day it was added.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: () => null, setItem() {} },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "cardpop", "views_library", "wish_got", "import", "views_extra", "graded", "binder", "views_search", "tags", "own_mark", "opened"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`redraw = draw = () => {}; Sync.soon = Sync.run = () => {}; Store._put = () => {}; closeSheet = () => {}; marksRead = () => {}; snapValue = () => {};
    var TAIGA = { id: "taiga", name: "Taiga", set: "3ed", setCode: "3ed", number: "287", finishes: ["nonfoil"], prices: { usd: 456.6 } };
    Cards.getMany = async () => new Map([["taiga", TAIGA]]); imBatch = async () => [TAIGA]; Cards.standards = async () => {}; var msg = {}, got = "";
    document.querySelector = s => s === "#im_msg" ? msg : ["#ei_f", "#ei_t", "#ei_n", "#ei_l", "#ei_pp"].includes(s) ? { value: "" } : s === "#ei_got" ? { value: got } : null; document.body = { contains: () => true };
    var tap; sheet = (html, on) => { tap = d => on({ target: { closest: () => ({ dataset: d }) } }); return { querySelector: () => ({}) }; };`);
  return { run, rows: () => JSON.parse(JSON.stringify(run(`Store.rows("items")`))) };
}
test("dates are read in the usual ways, and nonsense isn't a date", () => {
  const { run } = app(), day = v => run(`dayRead(${JSON.stringify(v)})`);
  assert.deepEqual(["2025-12-22", "12/22/2025", "12/22/25", "1/5/2026", "2025-12-22T10:00:00Z"].map(day), ["2025-12-22", "2025-12-22", "2025-12-22", "2026-01-05", "2025-12-22"]);
  assert.deepEqual(["", null, "soon", "2025-02-30", "13/40/2025"].map(day), [null, null, null, null, null]);
});
test("a CSV brings the date in, and copies from another day stay on their own line", async () => {
  const { run, rows } = app();
  await run(`(async t => { const r = importRead(t); await importFind(r); await importAdd(r); })("Name,Scryfall ID,Quantity,Purchase price,Date Acquired\\nTaiga,taiga,1,233.79,2025-12-22\\nTaiga,taiga,1,400,1/5/2026\\nTaiga,taiga,1,,\\n")`);
  assert.deepEqual(rows().map(r => [r.qty, r.purchase_price ?? null, r.acquired_at ?? null]), [[1, 233.79, "2025-12-22"], [1, 400, "2026-01-05"], [1, null, null]]);
});
test("the edit sheet saves the date and can clear it", async () => {
  const { run, rows } = app();
  const id = run(`addCopies(TAIGA).id`);
  run(`got = "2025-12-22"; editItem("${id}")`); await run(`tap({ a: "save" })`); assert.equal(rows()[0].acquired_at, "2025-12-22");
  run(`got = ""; editItem("${id}")`); await run(`tap({ a: "save" })`); assert.equal(rows()[0].acquired_at, null);
});

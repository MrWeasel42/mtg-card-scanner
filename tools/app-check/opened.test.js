/* Opened packs and boxes, trades, and how a card was acquired.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: () => null, setItem() {} },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "cardpop", "proxies", "views_game", "scan_log", "views_extra", "opened"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`redraw = draw = redrawBehind = () => {}; Sync.soon = Sync.run = () => {}; Store._put = () => {}; closeSheet = () => {}; toast = () => {}; openedResult = () => {};
    var card = (id, usd, foil = null) => ({ id, name: "Card " + id, setCode: "FDN", number: "1", finishes: ["nonfoil", "foil"], prices: { usd, usd_foil: foil } });
    var box = (price, day = localDay()) => Store.save("logs", { kind: "opened", day, data: { at: nowIso(), what: "box", name: "Foundations box", price, done: false } }).id;`);
  const js = code => { const r = run(`JSON.stringify(${code})`); return r === undefined ? undefined : JSON.parse(r); };
  return { run, js, items: () => js(`Store.rows("items")`), paid: () => js(`Store.rows("items")`).reduce((t, i) => t + i.purchase_price * i.qty, 0) };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, `${a} is not ${b}`);

test("a price is split by weight in whole cents that add up exactly", () => {
  const { js } = app(), split = (t, w) => js(`splitCents(${t}, ${JSON.stringify(w.map(([w, qty = 1]) => ({ w, qty })))})`);
  assert.deepEqual(split(20, [[30], [15]]), [1333, 667]);
  assert.deepEqual(split(10, [[1], [1], [1]]), [334, 333, 333]);
  assert.deepEqual(split(3, [[0, 1], [0, 2]]), [100, 200]);
  assert.deepEqual(split(0, [[5]]), [0]); assert.deepEqual(split(20, []), []);
  for (let k = 0; k < 200; k++) { const w = Array.from({ length: 1 + k }, (_, i) => [((i * 7919 + k) % 997) / 100]); assert.equal(split(119.99, w).reduce((t, v) => t + v, 0), 11999); }
});
test("a $20 pack worth $45: every batch re-splits the price, and the total stays $20", () => {
  const { run, js, items, paid } = app();
  run(`var id = box(20); openedAdd(id, card("a", 30)); openedSplit(id);`); near(paid(), 20);
  run(`openedAdd(id, card("b", 3), { qty: 5 }); openedSplit(id);`); near(paid(), 20);
  const [a, b] = items(); near(a.purchase_price, 13.33); near(b.purchase_price, 6.67 / 5);
  assert.equal(a.acquired_how, "opened"); assert.equal(a.acquired_value, 30); assert.equal(a.acquired_at, run("localDay()"));
  assert.deepEqual(js(`(({ paid, n, value }) => ({ paid, n, value }))(openedSum(openedLog(id)))`), { paid: 20, n: 6, value: 45 });
});
test("cards from a box never join a line you already had, and later copies don't join the box's line", () => {
  const { run, items } = app();
  run(`addCopies(card("a", 5)); var id = box(10); openedAdd(id, card("a", 5)); openedAdd(id, card("a", 5)); addCopies(card("a", 5)); addCopies(card("a", 5), { acquired_at: localDay() });`);
  assert.deepEqual(items().map(i => [i.qty, i.acquired_ref ? 1 : 0]), [[2, 0], [2, 1], [1, 0]]);
});
test("a finished box keeps its numbers when its cards go up, get traded or deleted", () => {
  const { run, js } = app();
  run(`var id = box(20); openedAdd(id, card("a", 30)); openedAdd(id, card("b", 15)); openedDone(id); Store.save("items", { ...Store.rows("items")[0], price: 60 }); Store.remove("items", Store.rows("items")[1].id);`);
  const s = js("openedSum(openedLog(id))"); assert.equal(s.n, 2); assert.equal(s.value, 45); assert.equal(s.now, 60); assert.equal(s.have, 1);
});
async function trade(a, code = "") { a.run(`pick = async () => "update"; confirmBox = async () => true; ${code}`); await a.run("tradeDone()"); }
test("a trade: what you get starts at that day's value, linked to what you gave", async () => {
  const a = app();
  a.run(`Store.save("items", itemFromCard(card("mine", 30), { qty: 2, finish: "nonfoil", condition: "Near Mint", purchase_price: 12, acquired_at: "2026-01-05", added_at: "2026-06-01T15:00:00Z" }));
    TR.sides = [[{ c: card("mine", 30), qty: 1, finish: "nonfoil" }], [{ c: card("new", 40), qty: 1, finish: "nonfoil" }]]; TR.cash = [10, 0];`);
  await trade(a);
  const [mine, got] = a.items(); assert.equal(mine.qty, 1);
  assert.equal(got.acquired_how, "traded"); assert.equal(got.purchase_price, 40); assert.equal(got.acquired_at, a.run("localDay()")); assert.deepEqual(got.tags, ["traded"]);
  const t = a.js(`logs("trade")[0]`); assert.equal(got.acquired_ref, t.id);
  assert.equal(a.run(`tradeGave(logs("trade")[0].data)`), "Card mine + $10"); assert.equal(a.run(`tradeCost(logs("trade")[0].data)`), 22);
  assert.match(a.run(`gotLine(Store.rows("items")[1])`), /Traded .*Card mine \+ \$10.* · Worth \$40\.00 then/);
});
test("trading a card away gives the right finish and leaves the past value alone", async () => {
  const a = app(), past = () => a.js("valueSeries()").filter(p => p.day < "2026-06-01").map(p => [p.day, +p.v.toFixed(2), p.n]);
  a.run(`for (const finish of ["foil", "nonfoil"]) Store.save("items", itemFromCard(card("m", 30, 90), { qty: 1, finish, condition: "Near Mint", purchase_price: 12, acquired_at: "2026-01-05", added_at: "2026-06-01T15:00:00Z" }));
    Store.save("logs", { kind: "value", day: "2026-05-01", data: { value: 100, cards: 5 } });`);
  const before = past(); assert.ok(before.length > 2);
  a.run(`TR.sides = [[{ c: card("m", 30, 90), qty: 1, finish: "nonfoil" }], []]; TR.cash = [0, 25];`); await trade(a);
  assert.deepEqual(a.items().map(i => i.finish), ["foil"]); assert.deepEqual(past(), before);
});
test("a card from a box that's traded away stays on the box, and the price still adds up", async () => {
  const a = app();
  a.run(`var id = box(20); openedAdd(id, card("a", 30)); openedAdd(id, card("b", 15)); openedSplit(id); TR.sides = [[{ c: card("a", 30), qty: 1, finish: "nonfoil" }], []];`); await trade(a);
  a.run("openedSplit(id)");
  const s = a.js("openedSum(openedLog(id))"); assert.equal(s.n, 2); assert.equal(s.value, 45); assert.equal(s.gone, 1);
  near(a.paid() + a.js("openedLog(id).data.gone")[0].paid, 20);
});
test("the value history starts an opened card at what it was worth, not at its share of the box", () => {
  const { run, js } = app();
  run(`var id = box(5, "2026-01-05"); openedAdd(id, card("a", 50)); openedSplit(id); Store.save("items", { ...Store.rows("items")[0], added_at: "2026-02-05T15:00:00Z" });`);
  assert.equal(js("valueSeries()")[0].v, 50);
});
test("scans go into the box, with their finish, condition and binder", async () => {
  const a = app();
  a.run(`var id = box(20); SC.dest = "opened"; SC.box = id; SC.list = [{ c: card("a", 1, 9), qty: 2, finish: "foil", condition: "Lightly Played", lang: "en", sure: true }];`); await a.run("scanCommit()");
  const [i] = a.items(); assert.equal(i.qty, 2); assert.equal(i.finish, "foil"); assert.equal(i.condition, "Lightly Played"); assert.equal(i.acquired_value, 7.65); near(i.purchase_price, 10); assert.equal(a.run("SC.list.length"), 0);
});
test("the pages draw, also for a box with nothing in it yet", () => {
  const { run } = app(); assert.match(run(`V.opened()`), /I opened something/);
  run(`var id = box(20)`); assert.match(run(`V.opened(id)`), /Now add the cards/);
  run(`openedAdd(id, card("a", 30)); openedSplit(id)`); assert.match(run(`V.opened(id)`), /up \$10\.00/); assert.match(run(`V.opened()`), /still adding/); assert.match(run("V.opened('nope')"), /deleted/);
});

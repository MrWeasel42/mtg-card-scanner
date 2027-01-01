/* "Today's change" on the Collection page: the cards listed add up to the total.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app(items, days = [], prices = {}) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: () => null, setItem() {} },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "cardpop", "views_library", "graded", "binder", "views_extra", "friends", "friend_decks"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  Object.assign(ctx, { ITEMS: items, DAYS: days, PRICES: prices });
  const run = code => vm.runInContext(code, ctx);
  run(`redraw = draw = () => {}; Sync.soon = () => {}; Store._put = () => {}; Store.cacheSetMany = () => {}; ibKeep = () => {}; checkAlerts = () => {}; CH.center = "change";
    ITEMS.forEach((i, k) => Store.data.items.set("i" + k, { id: "i" + k, card_id: "c" + k, name: "Card " + k, set_code: "abc", finish: "nonfoil", qty: 1, ...i }));
    DAYS.forEach((day, k) => Store.data.logs.set("l" + k, { id: "l" + k, kind: "value", day, data: { value: 1, cards: 1 } }));
    Cards.getMany = async ids => { const m = new Map(ids.filter(i => i in PRICES).map(i => [i, { id: i, name: i, prices: { usd: PRICES[i] } }])); m.failed = []; return m; };`);
  return { run, item: k => JSON.parse(JSON.stringify(run(`Store.get("items", "i${k}")`))) };
}
const NOW = new Date().toISOString(), daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const day = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const mv = (prev, price, more) => ({ price_prev: prev, price, price_at: NOW, ...more });

test("six big gains and many small losses: both sides show, and they add up to the total", () => {
  const items = [...Array(6)].map(() => mv(1, 4)).concat([...Array(100)].map(() => mv(1, 0.5)));
  const h = app(items).run("V.collection()");
  assert.match(h, /−\$32\.00<\/b>/); assert.match(h, /Went up.*?6 cards.*?\+\$18\.00/s); assert.match(h, /Went down.*?100 cards.*?−\$50\.00/s); assert.match(h, /CH\.downs=30/);
});
test("the same printing in two places is one row", () => {
  const { run } = app([mv(8.76, 11.86, { card_id: "m" }), mv(9.64, 11.86, { card_id: "m" }), mv(1, 2, { card_id: "m", finish: "foil" })]);
  const r = JSON.parse(run(`JSON.stringify(dayMovers(Store.rows("items")).map(e => [e.qty, +e.move.toFixed(2), moverWas(e)]))`));
  assert.deepEqual(r, [[2, 5.32, "$8.76 to $9.64 → $11.86"], [1, 1, "$1.00 → $2.00"]]);
});
test("yesterday's update isn't today's change", () => {
  const h = app([mv(1, 5, { price_at: daysAgo(1).toISOString() })]).run("V.collection()");
  assert.match(h, /No change yet today/); assert.doesNotMatch(h, /Went up/);
});
test("says since when, if prices weren't checked yesterday", () => {
  assert.equal(app([], [day(daysAgo(1)), day(daysAgo(9)), day(new Date())]).run("moveSince()"), "today");
  assert.equal(app([], []).run("moveSince()"), "today");
  assert.equal(app([], [day(daysAgo(5)), day(new Date())]).run("moveSince()"), "since " + daysAgo(5).toLocaleDateString("en-US", { month: "short", day: "numeric" }));
});
test("refresh: copies of one printing measure from the same old price", async () => {
  const a = app([{ card_id: "b", price: 3.52, price_at: null }, { card_id: "b", price: 4.44, price_prev: 4, price_at: daysAgo(3).toISOString() }, { card_id: "z", price: 2 }], [], { b: 4.13, z: 2 });
  await a.run("refreshPrices()");
  assert.deepEqual([a.item(0).price_prev, a.item(1).price_prev, a.item(0).price], [4.44, 4.44, 4.13]); assert.equal(a.item(2).price_at, undefined);
  assert.equal(a.run("Store.meta.priceDay"), day(new Date()));
});
test("refresh twice in a day: still measured from the start of the day", async () => {
  const a = app([mv(5, 6, { card_id: "b" }), { card_id: "b", price: 9 }], [], { b: 7 });
  await a.run("refreshPrices()");
  assert.deepEqual([a.item(0).price_prev, a.item(0).price, a.item(1).price_prev], [5, 7, 5]);
});

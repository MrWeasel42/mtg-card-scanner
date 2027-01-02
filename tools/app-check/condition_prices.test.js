/* Played cards (LP, MP, HP, DMG) are priced by condition, looked up in batches and never one by one.  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app(items = []) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const calls = [], net = { rows: {}, down: false, off: false };
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0, fetch: () => Promise.reject(new Error("no network in tests")) });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "views_game", "views_extra", "opened"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  ctx.ITEMS = items;
  ctx.INVOKE = async (name, o) => { calls.push(JSON.parse(JSON.stringify(o.body))); if (net.down) return { data: null, error: new Error("down") }; if (net.off) return { data: { rows: {}, off: true } };
    const at = new Date().toISOString(); return { data: { rows: Object.fromEntries([...new Set([...o.body.ids, ...o.body.fill])].map(id => [id, { at, p: net.rows[id] || {} }])), asked: 1, left: 0 } }; };
  const run = code => vm.runInContext(code, ctx);
  run(`redraw = redrawBehind = draw = () => {}; toast = () => {}; Sync.soon = () => {}; Store._put = () => {}; Store.cacheSetMany = () => {}; ibKeep = () => {}; checkAlerts = () => {}; route = { v: "trade" };
    Sync.user = { id: "me" }; Sync.sb = { functions: { invoke: INVOKE } }; Store.meta.since_items = "x"; var said = []; confirmBox = async (t, x) => { said.push(t); return true; }; pick = async () => "update";
    ITEMS.forEach((i, k) => Store.data.items.set("i" + k, { id: "i" + k, card_id: "c" + k, name: "Card " + k, set_code: "abc", finish: "nonfoil", condition: "Near Mint", lang: "en", qty: 1, price: 100, ...i }));
    var USD = 100; Cards.getMany = async ids => { const m = new Map(ids.map(i => [i, { id: i, name: i, prices: { usd: USD } }])); m.failed = []; return m; }; Cards.now = Cards.getMany;
    var card = id => ({ id, name: "Card " + id.slice(1), setCode: "abc", number: "1", prices: { usd: 100, eur: 50 }, at: Date.now(), image: "", lang: "en" });`);
  return { run, calls, net, item: k => JSON.parse(JSON.stringify(run(`Store.get("items", "i${k}")`))) };
}
const DMG = { condition: "Damaged" }, LP = { condition: "Lightly Played" };

test("the daily run asks once for every played card, prices them, and leaves Near Mint alone", async () => {
  const a = app([DMG, LP, {}, { ...LP, lang: "ja" }]); a.net.rows = { c0: { nonfoil: { DMG: [41.5, 1] } } };
  await a.run("refreshPrices()");
  assert.equal(a.calls.length, 1); assert.deepEqual(a.calls[0].ids, ["c0", "c1"]); assert.equal(a.calls[0].days, 28);
  assert.deepEqual([0, 1, 2, 3].map(k => a.item(k).price), [41.5, 85, 100, 85]);           // real, estimate, Near Mint, not English = estimate
  assert.equal(a.run(`Store.rows("items").reduce((t, i) => t + dayMove(i), 0)`), 0);          // becoming a DMG price isn't a loss today
  await a.run("refreshPrices()"); assert.equal(a.calls.length, 1);
});
test("already priced today: the played cards still get theirs, without redoing the rest", async () => {
  const a = app([DMG, { price: 90 }]); a.net.rows = { c0: { nonfoil: { DMG: [41.5, 1] } } };
  await a.run("Store.meta.priceDay = localDay(); refreshPrices()"); assert.deepEqual([a.item(0).price, a.item(1).price], [41.5, 90]);
});
test("a new price by condition next month is a real move", async () => {
  const a = app([{ ...DMG, price: 40 }]); a.run(`Store.meta.condPrices = { c0: { at: "2026-11-01T00:00:00Z", p: { nonfoil: { DMG: [40, 1] } } } }`); a.net.rows = { c0: { nonfoil: { DMG: [44, 1] } } };
  await a.run("refreshPrices()"); assert.equal(a.run(`dayMove(Store.get("items", "i0"))`), 4);
});
test("a played card's price shows right away, not after the whole collection has been gone through", async () => {
  const a = app([{}, {}, DMG]); a.net.rows = { c2: { nonfoil: { DMG: [41.5, 1] } } };
  a.run(`var seen = [], slow = Cards.getMany, asked; Cards.getMany = async (ids, o) => { asked = asked || ids; seen.push(Store.get("items", "i2").price); return slow(ids, o); }`);
  await a.run("refreshPrices()"); assert.equal(a.run("seen[0]"), 41.5); assert.equal(a.run("asked[0]"), "c2"); assert.equal(a.item(2).price, 41.5); assert.equal(a.run(`dayMove(Store.get("items", "i2"))`), 0);
});
test("a card marked played while the prices load keeps its new condition", async () => {
  const a = app([{ price: 90 }]); a.run(`var slow = Cards.getMany; Cards.getMany = async (ids, o) => { Store.save("items", { ...Store.get("items", "i0"), condition: "Damaged" }); return slow(ids, o); }`);
  await a.run("refreshPrices()"); assert.equal(a.item(0).condition, "Damaged"); assert.equal(a.item(0).price, 35);
});
test("server down: nothing breaks, estimates are used, and it's tried again", async () => {
  const a = app([DMG]); a.net.down = true; await a.run("refreshPrices()"); assert.equal(a.item(0).price, 35); assert.equal(a.run("Store.meta.condDay"), undefined);
});
test("building a trade never looks up a card by itself; the button asks for all of them together", async () => {
  const a = app([DMG]); a.net.rows = { c0: { nonfoil: { DMG: [41.5, 1] } }, c7: { nonfoil: { LP: [92, 1] } } };
  a.run(`tradePush(0, card("c0")); tradePush(1, card("c7"), "nonfoil", false, "Lightly Played"); tradePush(1, card("c8"), "nonfoil", false, "Moderately Played")`);
  assert.equal(a.run("TR.sides[0][0].condition"), "Damaged"); assert.equal(a.calls.length, 0);
  assert.deepEqual([a.run("trSide(0)"), a.run("trSide(1)")], [35, 155]); assert.match(a.run("V.trade()"), /Get prices for 3 played cards/);
  await a.run("tradeCondLook()"); assert.equal(a.calls.length, 1); assert.deepEqual(a.calls[0].ids, ["c0", "c7", "c8"]); assert.equal(a.calls[0].kind, "trade");
  assert.deepEqual([a.run("trSide(0)"), a.run("trSide(1)")], [41.5, 162]); assert.match(a.run("V.trade()"), /1 played card is estimated/);
  await a.run("tradeCondLook()"); assert.equal(a.calls.length, 1);
});
test("doing the trade looks them up, says the prices changed, and the card arrives in its condition", async () => {
  const a = app([DMG]); a.net.rows = { c0: { nonfoil: { DMG: [41.5, 1] } }, c7: { nonfoil: { LP: [92, 1] } } };
  a.run(`tradePush(0, card("c0")); tradePush(1, card("c7"), "nonfoil", false, "Lightly Played")`); await a.run("tradeDone()");
  assert.equal(a.calls.length, 1); assert.deepEqual([...a.run("said")], ["The prices just changed"]);
  const [got] = JSON.parse(a.run(`JSON.stringify(Store.rows("items"))`)), log = JSON.parse(a.run(`JSON.stringify(Store.rows("logs").find(l => l.kind === "trade").data)`));
  assert.deepEqual([got.condition, got.price, got.purchase_price], ["Lightly Played", 92, 92]); assert.deepEqual([log.give[0].condition, log.give_total, log.get_total], ["Damaged", 41.5, 92]);
});
test("same card in two conditions stays on two lines; the played copy is the one that leaves", () => {
  const a = app([{ card_id: "c0", name: "Card 0" }, { card_id: "c0", name: "Card 0", ...LP }]);
  a.run(`tradePush(0, card("c0")); tradePush(0, card("c0"), "nonfoil", false, "Lightly Played")`); assert.equal(a.run("TR.sides[0].length"), 2);
  a.run("tradeTake(TR.sides[0][1])"); assert.equal(a.run(`Store.get("items", "i1")`), null); assert.ok(a.run(`Store.get("items", "i0")`));
});
test("Cardmarket prices, and accounts the key isn't for, use the share and ask nothing", async () => {
  const a = app([]); a.run(`tradePush(1, card("c7"), "nonfoil", false, "Heavily Played"); TR.src = "cm"`); assert.equal(a.run("trSide(1)"), 25); assert.equal(await a.run("tradeCondLook()"), true); assert.equal(a.calls.length, 0);
  a.net.off = true; a.run(`TR.src = "tcg"`); await a.run("tradeCondLook()"); assert.equal(a.run("tradeCondDue().length"), 0); assert.doesNotMatch(a.run("V.trade()"), /Get prices/);
});
test("changing a card's condition changes its price at once, with no lookup", async () => {
  const a = app([{}]); a.run(`IBC.set("c0", card("c0")); Store.meta.condPrices = { c0: { at: new Date().toISOString(), p: { nonfoil: { LP: [88, 1] } } } }`);
  a.run(`var tap; sheet = (html, on) => { tap = d => on({ target: { closest: () => ({ dataset: d }) } }); return { querySelector: () => ({}) }; }; document.body = { contains: () => true };`);
  const to = async cond => { a.run(`editItem("i0")`); await a.run(`tap({ cond: "${cond}" })`); await a.run(`tap({ a: "save" })`); return a.item(0).price; };
  assert.equal(await to("Lightly Played"), 88); assert.equal(await to("Near Mint"), 100); assert.equal(a.calls.length, 0);
});
test("the server's plan: only what's due, 20 to a request, topped up so none goes out for one card", async () => {
  const { plan, parseCards } = await import("../../supabase/functions/condition-prices/parse.js");
  const now = Date.now(), day = 864e5, ids = [...Array(30)].map((_, k) => "x" + k), at = new Map(ids.map((id, k) => [id, now - (k + 2) * day]));
  assert.deepEqual(plan(ids, ids, new Map(ids.map(i => [i, now - 5 * day])), { days: 28, now }).groups, []);
  const one = plan(["new"], ids, at, { days: 28, now }).groups; assert.equal(one.length, 1); assert.equal(one[0].length, 20); assert.deepEqual(one[0].slice(0, 2), ["new", "x29"]);
  const many = plan([...Array(500)].map((_, k) => "y" + k), [], new Map(), { days: 28, now }); assert.deepEqual([many.groups.length, many.left], [8, 340]);
  const v = (condition, price, more) => ({ condition, printing: "Normal", price, lastUpdated: 5, priceStatus: "current", ...more });
  assert.deepEqual(parseCards([{ scryfallId: "a", variants: [v("Lightly Played", 9), v("Damaged", null, { priceStatus: "expired", lastKnownPrice: 4 }), v("Near Mint", 20, { printing: "Foil" }), v("Lightly Played", 3, { language: "Japanese" })] }]),
    { a: { nonfoil: { LP: [9, 5] }, foil: { NM: [20, 5] } } });
});

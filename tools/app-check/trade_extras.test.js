/* Extra copies that go up for trade by themselves: which ones, and that the cards themselves are never changed. The cloud does the same sums for friends (trade_extras.sql).
   node --test tools/app-check/trade_extras.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js"), plain = x => JSON.parse(JSON.stringify(x));
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true }), mem = {};
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: k => mem[k] ?? null, setItem(k, v) { mem[k] = String(v); }, removeItem(k) { delete mem[k]; } }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "own_mark", "graded", "binder", "views_decks", "deck_share", "cardpop", "views_search", "tags", "views_game", "views_extra", "opened", "badges", "friends", "friend_decks", "friend_trades"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx); run("Sync.soon = () => {}; Store._put = () => {}; redraw = () => {}; go = () => {}; toast = toastAct = () => {};"); return run;
}
/** Eric's own examples: 9 Fears over 3 printings, and Bilbo's Deadly Slice with a copy in a deck. */
const CARDS = `for (const [id, kind] of [["BX", "box"], ["DB", "deckbox"], ["BI", "binder"], ["TB", "trade"], ["W", "wishlist"]]) Store.save("folders", { id, name: id, kind });
  var add = (id, name, set, qty, price, o = {}) => Store.save("items", { id, card_id: set, name, set_code: set, number: "1", finish: "nonfoil", condition: "Near Mint", folder_id: "BX", qty, price, ...o });
  add("f9", "Fear", "9ED", 1, 0.21); add("fi", "Fear", "ICE", 2, 0.17); add("f6", "Fear", "6ED", 6, 0.06);
  add("b", "Bilbo's Deadly Slice", "HOB", 14, 0.16); add("bf", "Bilbo's Deadly Slice", "HOB", 2, 0.22, { finish: "foil" }); add("bd", "Bilbo's Deadly Slice", "HOB", 1, 0.16, { folder_id: "DB" });
  add("s", "Swamp", "LEA", 50, 1); add("t", "Goblin", "TOK", 9, 1, { type_line: "Token Creature — Goblin" }); add("w", "Fear", "M10", 9, 1, { folder_id: "W" });`;
const ready = () => { const run = app(); run(CARDS); return { run, set: r => run(`tradeRuleSave(${JSON.stringify(r)})`), listed: () => plain(run("Object.fromEntries([...autoTrade()].sort())")) }; };

test("off until it's turned on, and turning it on or off changes no card", () => {
  const { run, set, listed } = ready(), was = run(`JSON.stringify(Store.rows("items"))`); assert.deepEqual(listed(), {}); assert.equal(run("upTradeCount()"), 0);
  run("V.extras()"); assert.deepEqual(listed(), {}); run("exTurn(true)"); assert.deepEqual(listed(), { f6: 5, b: 12 }); assert.equal(run("upTradeCount()"), 17);
  assert.equal(run(`JSON.stringify(Store.rows("items"))`), was); run("exTurn(false)"); assert.deepEqual(listed(), {}); assert.equal(run(`Store.rows("logs").length`), 1); set({});
});
test("any printing or each on its own, any number, and copies in decks don't count", () => {
  const { set, listed } = ready(); set({ all: true, keep: 4 }); assert.deepEqual(listed(), { f6: 5, b: 12 }); set({ keep: 6 }); assert.deepEqual(listed(), { f6: 3, b: 10 });
  set({ keep: 4, per: "print" }); assert.deepEqual(listed(), { f6: 2, b: 12 }); set({ keep: 0, per: "card" }); assert.deepEqual(listed(), { f9: 1, fi: 2, f6: 6, b: 14, bf: 2 });
  set({ keep: 4, go: "pricey" }); assert.deepEqual(listed(), { f9: 1, fi: 2, f6: 2, b: 10, bf: 2 }); set({ go: "cheap", min: 0.1 }); assert.deepEqual(listed(), { b: 12 });
});
test("one card's own number: only that printing and nothing else, also with the rest off", () => {
  const { set, listed } = ready(); set({ cards: { Fear: { prints: { "6ED": 4 } } } }); assert.deepEqual(listed(), { f6: 2 });
  set({ all: true, keep: 1 }); assert.deepEqual(listed(), { f6: 2, b: 14, bf: 1 }); set({ keep: 4, cards: { Fear: { keep: 7 } } }); assert.deepEqual(listed(), { f6: 2, b: 12 }); set({ cards: { Fear: { never: true } } }); assert.deepEqual(listed(), { b: 12 });
});
test("it keeps up as cards come and go", () => {
  const { run, set, listed } = ready(); set({ all: true, keep: 4 }); run(`Store.save("items", { ...Store.get("items", "f6"), qty: 7 })`); assert.equal(listed().f6, 6);
  run(`moveQty(Store.get("items", "f6"), 3, "DB")`); assert.equal(listed().f6, 3); run(`Store.remove("items", "fi")`); assert.equal(listed().f6, 1);
});
test("cards listed by hand count first and stay; binders, signed cards and unbuilt decks hold copies back", () => {
  const { run, set, listed } = ready(); set({ all: true, keep: 4 }); run(`itemSet(Store.get("items", "f6"), { for_trade: true }, 2)`); assert.equal(listed().f6, 3); assert.equal(run(`upTradeRows().filter(i => i.name === "Fear").reduce((t, i) => t + i.qty, 0)`), 5);
  run(`add("x", "Opt", "A", 3, 1, { folder_id: "BI" }); add("y", "Opt", "A", 3, 2); add("z", "Opt", "A", 1, 0, { signed: true })`); assert.equal(listed().y, 3); assert.equal(listed().x, undefined); set({ binders: true }); assert.deepEqual([listed().x, listed().y], [3, undefined]);
  run(`Store.save("decks", { id: "D", name: "D" }); Store.save("deck_cards", { id: "c", deck_id: "D", name: "Bilbo's Deadly Slice", board: "main", qty: 9, proxies: 1 })`); assert.equal(listed().b, 8); set({ hold: false }); assert.equal(listed().b, 12);
});
test("moving or deleting on the trade list touches the listed copies only", async () => {
  const { run, set } = ready(); set({ all: true, keep: 4 }); run(`IB.key = "uptrade"; IB.sel = new Set(["f6"]); pick = async () => "all"; confirmBox = async () => true`); await run("ibSelDelete()"); assert.equal(run(`Store.get("items", "f6").qty`), 1); assert.equal(run(`tradeN(Store.get("items", "f6"))`), 0);
  run(`IB.sel = new Set(["b"]); pickFolder = async () => "BI"`); await run("ibSelMove()"); assert.equal(run(`Store.get("items", "b").qty`), 2);
});
test("taking an extra off the list keeps every copy of it, and never puts it up by hand", async () => {
  const { run, set, listed } = ready(); set({ all: true, keep: 4 }); run(`IB.key = "uptrade"; IB.sel = new Set(["f6"]); confirmBox = async () => true`); await run("ibSelTrade()"); assert.deepEqual(listed(), { b: 12 }); assert.equal(run(`Store.rows("items").some(i => i.for_trade)`), false);
});
test("the sheet's choices", () => {
  const { run } = ready(), w = (r, st) => plain(run(`exWith({ cards: ${JSON.stringify(r)} }, "Fear", ${JSON.stringify(st)}).cards`));
  assert.deepEqual(w({}, { how: "print", id: "6ED", keep: 4 }), { Fear: { prints: { "6ED": 4 } } }); assert.deepEqual(w({ Fear: { prints: { ICE: 1 } } }, { how: "print", id: "6ED", keep: 4 }), { Fear: { prints: { ICE: 1, "6ED": 4 } } });
  assert.deepEqual(w({ Fear: { keep: 1 }, Opt: { never: true } }, { how: "" }), { Opt: { never: true } }); assert.deepEqual(w({}, { how: "never" }), { Fear: { never: true } });
});
test("the pages show it", () => {
  const { run, set } = ready(); run("Store.meta.since_items = 'x'; Sync.user = null"); set({ all: true, keep: 4, cards: { "<b>": { keep: 1 } } }); const h = run("V.extras()"); assert.match(h, /17 cards/); assert.match(h, /5 of 6/); assert.doesNotMatch(h, /<b>/); assert.match(run(`V.folder("uptrade")`), /Extra copies: 17 cards listed/);
  assert.match(run(`IB.key = "all"; itemTile(Store.get("items", "f6"))`), /5 for trade/); assert.match(run(`tradeHtml(Store.get("items", "f6"))`), /5 of these are on your trade list/);
});

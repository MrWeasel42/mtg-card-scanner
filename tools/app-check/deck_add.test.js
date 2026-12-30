/* Adding a deck list to the collection: what gets added, never twice, and undo.  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
/** deck: [name, qty, board, type]; items: [name, qty, folder id]. */
function app(deck, items = []) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_decks", "deck_add", "cardpop"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  Object.assign(ctx, { DECK: deck, ITEMS: items });
  run(`Sync.soon = () => {}; Store._put = () => {};
    for (const [id, name, kind] of [["box", "Mine", "deckbox"], ["obox", "Other", "deckbox"], ["bind", "Binder", "binder"], ["wish", "Wishlist", "wishlist"]]) Store.save("folders", { id, name, kind });
    Store.save("decks", { id: "D", name: "Mine", format: "commander", box_id: "box" }); Store.save("decks", { id: "O", name: "Other", format: "commander", box_id: "obox", built: true });
    DECK.forEach(([name, qty, board, type], i) => Store.save("deck_cards", { id: "r" + i, deck_id: "D", card_id: "c-" + name, name, qty, board: board || "main", type_line: type || "Artifact" }));
    ITEMS.forEach(([name, qty, folder_id], i) => Store.save("items", { id: "i" + i, card_id: "c-" + name, name, qty, finish: "nonfoil", condition: "Near Mint", folder_id: folder_id || null }));`);
  const plan = (o = {}) => Object.fromEntries(JSON.parse(JSON.stringify(run(`deckAddPlan("D", ${JSON.stringify(o)}).map(p => [p.c.name + (p.c.board === "side" ? " (side)" : ""), p.add])`))));
  return { run, plan, owned: n => run(`ownedCount(${JSON.stringify(n)})`) };
}

test("Missing only: owned copies are taken off, wishlist and Considering don't count", () => {
  const { plan } = app([["Sol Ring", 1], ["Opt", 4], ["Wish", 1], ["Maybe", 1, "maybe"]], [["Sol Ring", 2, "bind"], ["Opt", 1], ["Wish", 1, "wish"]]);
  assert.deepEqual(plan(), { "Sol Ring": 0, Opt: 3, Wish: 1 });
});
test("Whole deck: everything, except copies already in this deck's box", () => {
  const { plan } = app([["Sol Ring", 1], ["Opt", 4]], [["Sol Ring", 1, "bind"], ["Opt", 3, "box"]]);
  assert.deepEqual(plan({ mode: "all" }), { "Sol Ring": 1, Opt: 1 });
});
test("A card in the main deck and the sideboard shares the copies you own", () => {
  const { plan } = app([["Opt", 1, "side"], ["Opt", 3]], [["Opt", 3]]);
  assert.deepEqual(plan(), { Opt: 0, "Opt (side)": 1 });
  assert.deepEqual(plan({ side: false }), { Opt: 0 });
});
test("Copies in another deck count as owned unless you say otherwise; basics can stay out", () => {
  const { plan } = app([["Sol Ring", 1], ["Swamp", 30, "main", "Basic Land — Swamp"]], [["Sol Ring", 1, "obox"], ["Swamp", 10]]);
  assert.deepEqual(plan(), { "Sol Ring": 0, Swamp: 20 });
  assert.deepEqual(plan({ others: false, basics: false }), { "Sol Ring": 1 });
});
test("Adding twice adds nothing the second time, and undo puts it all back", () => {
  const { run, plan, owned } = app([["Sol Ring", 1], ["Opt", 4]], [["Opt", 1, "box"]]);
  run(`var U = { deck: "D", lines: deckAddRun(deckAddPlan("D").filter(p => p.add).map(p => ({ card: { id: p.c.card_id, name: p.c.name, setCode: "TST", prices: {} }, qty: p.add, finish: "nonfoil" })), { folder_id: "box" }) };`);
  assert.deepEqual([owned("Sol Ring"), owned("Opt")], [1, 4]);
  assert.equal(run(`Store.rows("items").length`), 2);                  // Opt joined the line that was there
  assert.deepEqual(plan(), { "Sol Ring": 0, Opt: 0 }); assert.deepEqual(plan({ mode: "all" }), { "Sol Ring": 0, Opt: 0 });
  run("deckAddUndo(U)"); assert.deepEqual([owned("Sol Ring"), owned("Opt")], [0, 1]);
});

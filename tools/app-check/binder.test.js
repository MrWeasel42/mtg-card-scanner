/* Binders: which pocket each card goes in, several to a pocket, and edits that change one copy only.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app(opts = {}) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: () => null, setItem() {} },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "deck_check", "cardpop", "views_game", "views_extra", "opened"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx), json = code => JSON.parse(run(`JSON.stringify(${code})`));
  run(`redraw = draw = redrawBehind = () => {}; Sync.soon = Sync.run = () => {}; Store._put = () => {}; toast = () => {}; var ACT = null; toastAct = (t, l, fn) => { ACT = { t, l, fn }; };
    SETS_LIST = [{ code: "LTR", name: "Lord of the Rings", n: 30 }];
    var F = Store.save("folders", { name: "LOTR", kind: "binder", pockets: 12, page_opts: ${JSON.stringify(opts)} }).id; IB.key = F;
    var card = (n, set = "LTR") => ({ id: set + n, name: "Card " + set + n, setCode: set, number: String(n), finishes: ["nonfoil", "foil"], prices: { usd: n, usd_foil: n * 2 } });
    var add = (n, o = {}, set = "LTR") => addCopies(card(n, set), { folder_id: F, ...o, ...(o.at != null ? { pocket: pkPut({ folder_id: F, set_code: set, number: String(n), card_id: set + n, pocket: pkVal(F, o.at) }) } : {}) });
    var look = () => Object.fromEntries([...bkMap(Store.get("folders", F)).at].sort((a, b) => a[0] - b[0]).map(([s, xs]) => [s, xs.map(i => i.set_code + i.number + (i.finish === "foil" ? "F" : ""))]));`);
  return { run, json, look: () => json("look()"), rows: t => json(`Store.rows("${t}")`) };
}
const SET = { layout: "set", set: "LTR" };

test("a set binder: a pocket per collector number, gaps for missing cards, foil in front", () => {
  const { run, look, json } = app(SET);
  run(`add(1); add(1, { finish: "foil" }); add(3); add(14, { qty: 2 })`);
  assert.deepEqual(look(), { 0: ["LTR1F", "LTR1"], 2: ["LTR3"], 13: ["LTR14", "LTR14"] });
  assert.equal(json(`bkMap(Store.get("folders", F)).n`), 30);                  // the empty pockets of the whole set are there
  run(`add(2); add(5, {}, "LTC")`);
  assert.deepEqual(look(), { 0: ["LTR1F", "LTR1"], 1: ["LTR2"], 2: ["LTR3"], 13: ["LTR14", "LTR14"], 36: ["LTC5"] });      // another set: its own page after it
});
test("sorted: one after the other, 9 before 10, and copies share a pocket unless you say not", () => {
  const { run, look } = app();
  run(`add(10); add(9); add(9, { finish: "foil", qty: 2 })`); assert.deepEqual(look(), { 0: ["LTR9F", "LTR9F", "LTR9"], 1: ["LTR10"] });
  run(`Store.save("folders", { ...Store.get("folders", F), page_opts: { split: true } })`); assert.deepEqual(Object.values(look()).flat().length, 4); assert.equal(Object.keys(look()).length, 4);
});
test("a card added to a chosen pocket stays there, and others fill in around it", () => {
  const { run, look } = app();
  run(`add(7, { at: 1 }); add(1); add(2); add(3)`); assert.deepEqual(look(), { 0: ["LTR1"], 1: ["LTR7"], 2: ["LTR2"], 3: ["LTR3"] });
  run(`add(8, { at: 2 })`); assert.deepEqual(look(), { 0: ["LTR1"], 1: ["LTR7"], 2: ["LTR8", "LTR2"], 3: ["LTR3"] });      // joins the card that was there
});
test("a chosen pocket only counts in the binder it was picked for", () => {
  const { run, json, look } = app();
  run(`var G = Store.save("folders", { name: "Other", kind: "binder", pockets: 9 }).id, a = add(7, { at: 5 }); Store.save("items", { ...a, folder_id: G })`);
  assert.equal(json("pkSlot(Store.get('items', a.id))"), null); assert.equal(json("pkOf(Store.get('items', a.id))"), 0); assert.deepEqual(look(), {});
});
test("where I put it: starts from how the binder looks, and nothing shifts", () => {
  const { run, look } = app();
  run(`add(1); var b = add(2); add(3); bkSave(F, { layout: "hand" }, 12); Store.remove("items", b.id)`); assert.deepEqual(look(), { 0: ["LTR1"], 2: ["LTR3"] });
  run(`add(9)`); assert.deepEqual(look(), { 0: ["LTR1"], 1: ["LTR9"], 2: ["LTR3"] });
});
test("moving a card takes one copy, and offers the rest", () => {
  const { run, look } = app(SET);
  run(`var a = add(4, { qty: 3 }); IB.place = a.id; pkDrop(20)`); assert.deepEqual(look(), { 3: ["LTR4", "LTR4"], 20: ["LTR4"] });
  run(`ACT.fn()`); assert.deepEqual(look(), { 20: ["LTR4", "LTR4", "LTR4"] });
  run(`IB.place = Store.rows("items")[0].id; pkDrop(3)`); assert.deepEqual(look(), { 3: ["LTR4"], 20: ["LTR4", "LTR4"] });
});
test("putting a card in front", async () => {
  const { run, look } = app(SET);
  run(`route = { v: "folder", arg: F }; IB.paged = true; IB.mode = "pages"; add(1, { finish: "foil" }); var a = add(1); menu = async () => "front"`); await run(`pkMenu(a.id)`);
  assert.deepEqual(look(), { 0: ["LTR1", "LTR1F"] });
});
test("changing one of several copies leaves the others alone; the same again stacks", () => {
  const { run, rows } = app(); const see = () => rows("items").map(i => `${i.qty} ${i.finish} ${i.condition}`).sort();
  run(`var a = add(1, { qty: 3 }); itemOne(a, { finish: "foil" }, "x")`); assert.deepEqual(see(), ["1 foil Near Mint", "2 nonfoil Near Mint"]);
  run(`itemOne(Store.get("items", a.id), { finish: "foil" }, "x")`); assert.deepEqual(see(), ["1 nonfoil Near Mint", "2 foil Near Mint"]);
  run(`itemOne(Store.get("items", a.id), { finish: "foil" }, "x")`); assert.deepEqual(see(), ["3 foil Near Mint"]);
});
test("a deck: one copy changes, never the rest, unless you tap the offer", () => {
  const { run, rows } = app(); const see = () => rows("deck_cards").map(c => `${c.qty} ${c.card_id} ${c.finish || ""} ${c.board}`).sort();
  run(`DV.cards = new Map([["LTR1", card(1)], ["LTR2", card(2)]]); var c = Store.save("deck_cards", { deck_id: "d", card_id: "LTR1", name: "Island", qty: 4, board: "main" });
    deckOne(c, { finish: "foil" }, "x")`); assert.deepEqual(see(), ["1 LTR1 foil main", "3 LTR1  main"]);
  run(`ACT.fn()`); assert.deepEqual(see(), ["4 LTR1 foil main"]);
});
test("scan list and trades: one copy splits off", () => {
  const { json } = app(); assert.deepEqual(json(`(() => { const l = [{ n: "a", qty: 3 }, { n: "b", qty: 1 }], k = splitOne(l, 0); l[k].f = 1; return [k, l, splitOne(l, 2)]; })()`), [1, [{ n: "a", qty: 2 }, { n: "a", qty: 1, f: 1 }, { n: "b", qty: 1 }], 2]);
});
test("filling one pocket with different cards, printings and finishes, one after another", () => {
  const { run, look, rows } = app({ layout: "hand" });
  run(`var f = Store.get("folders", F); pkNew(f, 4, card(1)); pkNew(f, 4, card(50, "MH3"), "foil"); pkNew(f, 4, card(7, "C21")); pkNew(f, 4, card(1))`);
  assert.deepEqual(look(), { 4: ["MH350F", "C217", "LTR1", "LTR1"] });           // foil first, then by price; the same card stacks
  run(`PF.undo()`); assert.deepEqual(look(), { 4: ["MH350F", "C217", "LTR1"] });
  run(`pkNew(f, pkNextFree(f, 3), card(2)); pkNew(f, pkNextFree(f, 4), card(3))`); assert.deepEqual(look(), { 4: ["MH350F", "C217", "LTR1"], 5: ["LTR2"], 6: ["LTR3"] });
  run(`pkFront(f, 4, Store.rows("items").find(i => i.set_code === "C21").id)`); assert.equal(look()[4][0], "C217"); assert.equal(rows("items").length, 5);
});
test("filling a pocket works in a sorted and in a set binder too", () => {
  for (const o of [{}, SET]) { const { run, look } = app(o); run(`var f = Store.get("folders", F); add(1); add(2); pkNew(f, 1, card(9, "MH3")); pkNew(f, 1, card(8, "C21"))`); assert.deepEqual(look()[1].sort(), ["C218", "LTR2", "MH39"]); assert.deepEqual(look()[0], ["LTR1"]); }
});
test("moving a card you own into a pocket takes one copy, and Undo puts it back", () => {
  const { run, look, json, rows } = app({ layout: "hand" });
  run(`var f = Store.get("folders", F), B = Store.save("folders", { name: "Blue box", kind: "box" }).id, D = Store.save("folders", { name: "Sauron", kind: "deckbox" }).id;
    addCopies(card(5), { folder_id: D }); var b = addCopies(card(5), { qty: 3, folder_id: B, note: "x" })`);
  assert.deepEqual(json(`pkOwned(f, 2, "card ltr5").map(i => i.folder_id === B)`), [true, false]);        // cards in a deck come last
  run(`pkTake(f, 2, b)`); assert.deepEqual(look(), { 2: ["LTR5"] }); assert.equal(json(`Store.get("items", b.id).qty`), 2);
  assert.equal(json(`Store.rows("items").find(i => i.folder_id === F).note`), "x");
  run(`PF.undo()`); assert.deepEqual(look(), {}); assert.equal(json(`Store.get("items", b.id).qty`), 3); assert.equal(rows("items").length, 2);
});
test("a trade binder keeps cards where you put them, unless you choose otherwise", () => {
  const { json } = app(); assert.equal(json(`bkOpts({ kind: "trade" }).layout`), "hand"); assert.equal(json(`bkOpts({ kind: "trade", page_opts: { layout: "sort" } }).layout`), "sort"); assert.equal(json(`bkOpts({ kind: "binder" }).layout`), "sort");
});
// ---- a binder for one set, or for any cards (Eric, Dec 30)
test("set to any cards and back: nothing moves, nothing is lost, and a pocket picked by hand stays picked", () => {
  const { run, look, json } = app(SET); run(`add(1); add(2); var x = add(5); Store.save("items", { ...x, pocket: pkVal(F, 0) })`); const before = look();
  run(`bkSave(F, { layout: "hand" }, 12)`); assert.deepEqual(look(), before); assert.equal(json(`bkStray(F, { layout: "set", set: "LTR" })`), 0);
  run(`bkSave(F, { layout: "set", set: "LTR" }, 12)`); assert.deepEqual(look(), before); assert.equal(json(`Store.rows("items").filter(i => i.pocket).length`), 1);
});
test("a mixed binder turned into a set binder: asks, then either leaves cards or moves them to their numbers; Undo", () => {
  const { run, look, json } = app({ layout: "hand" }); run(`toastAct = (t, l, f) => { undo = f; }; var undo; for (const [n, s] of [[5, 0], [3, 1], [2, 1]]) Store.save("items", { ...add(n), pocket: pkVal(F, s) })`); const before = look();
  const to = `{ layout: "set", set: "LTR" }`; assert.equal(json(`bkStray(F, ${to})`), 2);
  run(`bkSave(F, ${to}, 12)`); assert.deepEqual(look(), before); run("undo()"); assert.deepEqual(look(), before); assert.equal(json(`bkOpts(Store.get("folders", F)).layout`), "hand");
  run(`bkSave(F, ${to}, 12, true)`); assert.deepEqual(Object.keys(look()), ["1", "2", "4"]); run("undo()"); assert.deepEqual(look(), before);
});

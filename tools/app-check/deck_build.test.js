/* Marking a deck as built: which copies come out of the collection, which go in as new, and undo.  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
/** deck: [name, print "SET-1", qty, board, finish]; items: [name, print, qty, folder id, finish]. */
function app(deck, items = [], { unknown = [] } = {}) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "deck_add", "deck_build", "cardpop"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx); Object.assign(ctx, { DECK: deck, ITEMS: items, UNKNOWN: unknown });
  run(`Sync.soon = () => {}; Store._put = () => {};
    for (const [id, name, kind] of [["obox", "Other", "deckbox"], ["land", "Land box", "box"], ["wish", "Wishlist", "wishlist"]]) Store.save("folders", { id, name, kind });
    Store.save("decks", { id: "D", name: "Sauron", format: "commander" }); Store.save("decks", { id: "O", name: "Other", format: "commander", box_id: "obox", built: true });
    var CARDS = new Map(); DV.cards = CARDS;
    DECK.forEach(([name, pr, qty, board, finish], i) => { const [set, number] = pr.split("-"); Store.save("deck_cards", { id: "r" + i, deck_id: "D", card_id: pr, name, qty, board: board || "main", finish: finish || null, type_line: "Land" });
      if (!UNKNOWN.includes(name)) CARDS.set(pr, { id: pr, name, setCode: set, number, finishes: ["nonfoil", "foil"], prices: {} }); });
    ITEMS.forEach(([name, pr, qty, folder_id, finish], i) => Store.save("items", { id: "i" + i, card_id: pr, name, set_code: pr.split("-")[0], number: pr.split("-")[1], qty, finish: finish || "nonfoil", condition: "Near Mint", folder_id: folder_id || null }));
    var L, P, R, plan = (m, o) => { L = buildLines("D", CARDS, o); P = buildPlan(L, m); }, line = k => L.find(l => l.c.id === "r" + k), go_ = o => { R = buildRun("D", L, P, o); };
    var state = () => Store.rows("items").map(i => [i.name, i.set_code + "-" + i.number, i.finish, i.qty, i.folder_id ? folderName(i.folder_id) : ""].join("|")).sort(), list = () => deckCards("D").map(c => [c.name, c.card_id, c.finish || "", c.qty].join("|")).sort();`);
  const j = code => JSON.parse(JSON.stringify(run(code)));
  return { run, j, sum: () => j(`L.map(l => [l.c.name, buildUsed(P.get(l.c.id)), buildNew(P, l), P.get(l.c.id).none])`) };
}
const SAURON = [[["Badlands", "3ED-282", 1], ["Bojuka Bog", "LTC-360", 1], ["Cyclonic Rift", "2X2-47", 1, "main", "foil"]], [["Badlands", "3ED-282", 1], ["Bojuka Bog", "EOC-149", 1, "land"], ["Bojuka Bog", "BLC-294", 2, "land"]]];

test("Eric's Sauron: the dual comes out of the collection, Barrow-Downs goes in as its own printing, other Bogs stay put", () => {
  const { run, j, sum } = app(...SAURON); run(`plan("match")`);
  assert.deepEqual(sum(), [["Badlands", 1, 0, 0], ["Bojuka Bog", 0, 1, 0], ["Cyclonic Rift", 0, 1, 0]]);
  run("go_()");
  assert.deepEqual(j("state()"), ["Badlands|3ED-282|nonfoil|1|Sauron", "Bojuka Bog|BLC-294|nonfoil|2|Land box", "Bojuka Bog|EOC-149|nonfoil|1|Land box", "Bojuka Bog|LTC-360|nonfoil|1|Sauron", "Cyclonic Rift|2X2-47|foil|1|Sauron"]);
  assert.deepEqual(j("[R.added, R.pulled, R.none, Store.get('decks','D').built]"), [2, 1, 0, true]);
  run(`plan("match")`); assert.equal(run("L.reduce((t, l) => t + l.short, 0)"), 0);                      // again: nothing left to add
});
test("Undo puts back the collection, the deck list and the deck box", () => {
  const { run, j } = app(...SAURON), was = [j("state()"), j("list()")]; run(`plan("mine"); go_()`);
  assert.notDeepEqual(j("list()"), was[1]); run("buildUndo(R.undo)");
  assert.deepEqual([j("state()"), j("list()")], was); assert.deepEqual(j("[!!Store.get('decks','D').built, Store.get('decks','D').box_id, folders('deckbox').length]"), [false, null, 1]);
});
test("Only cards I own: any printing will do, the deck list follows the copy used, and the rest is missing", () => {
  const { run, j, sum } = app(...SAURON); run(`plan("mine")`);
  assert.deepEqual(sum(), [["Badlands", 1, 0, 0], ["Bojuka Bog", 1, 0, 0], ["Cyclonic Rift", 0, 0, 1]]);
  run("go_({ wish: true })"); assert.ok(j("list()").some(x => /^Bojuka Bog\|(EOC-149|BLC-294)\|nonfoil\|1$/.test(x))); assert.ok(j("state()").includes("Cyclonic Rift|2X2-47|foil|1|Wishlist"));
});
test("All new adds every card; a copy in another finish isn't a match", () => {
  const a = app(...SAURON); a.run(`plan("new")`); assert.deepEqual(a.sum().map(x => x[2]), [1, 1, 1]);
  const b = app([["Sol Ring", "CMM-1", 1, "main", "foil"]], [["Sol Ring", "CMM-1", 1]]); b.run(`plan("match")`); assert.deepEqual(b.sum(), [["Sol Ring", 0, 1, 0]]);
});
test("Two lines never use the same copy, and each gets its own printing", () => {
  const { run, j, sum } = app([["Nazgûl", "LTR-1", 1], ["Nazgûl", "LTR-2", 1]], [["Nazgûl", "LTR-2", 1]]);
  run(`plan("match")`); assert.deepEqual(j("[...P.get('r1').use]"), [["i0", 1]]); assert.equal(sum()[0][2], 1);
  run(`buildSet(L, P, line(0), "mine")`); assert.deepEqual(sum(), [["Nazgûl", 0, 1, 0], ["Nazgûl", 1, 0, 0]]);
  run(`plan("mine")`); assert.deepEqual(sum(), [["Nazgûl", 0, 0, 1], ["Nazgûl", 1, 0, 0]]);
});
test("Several copies can be split between mine, new and missing", () => {
  const { run, j, sum } = app([["Island", "LTR-715", 5]], [["Island", "LTR-715", 2], ["Island", "M21-1", 9]]);
  run(`plan("match")`); assert.deepEqual(sum(), [["Island", 2, 3, 0]]);
  run(`buildStep(L, P, line(0), "i1", 1); buildStep(L, P, line(0), "none", 1); buildStep(L, P, line(0), "i0", 1)`); assert.deepEqual(sum(), [["Island", 3, 1, 1]]);   // i0 is used up: no change
  run("go_()"); assert.deepEqual(j("state()"), ["Island|LTR-715|nonfoil|3|Sauron", "Island|M21-1|nonfoil|1|Sauron", "Island|M21-1|nonfoil|8|"]);
  assert.deepEqual(j("list()"), ["Island|LTR-715||4", "Island|M21-1|nonfoil|1"]);
  run("buildUndo(R.undo)"); assert.deepEqual(j("state()"), ["Island|LTR-715|nonfoil|2|", "Island|M21-1|nonfoil|9|"]); assert.deepEqual(j("list()"), ["Island|LTR-715||5"]);
});
test("Steps never lose or invent copies", () => {
  const { run } = app([["Island", "A-1", 4], ["Island", "B-1", 3]], [["Island", "A-1", 3], ["Island", "C-1", 2], ["Island", "B-1", 1, "obox"]]); run(`plan("match")`);
  let seed = 7; const r = n => (seed = seed * 16807 % 2147483647) % n;
  for (let i = 0; i < 2000; i++) { run(`buildStep(L, P, line(${r(2)}), ${JSON.stringify(["i0", "i1", "i2", "new", "none"][r(5)])}, ${r(2) ? 1 : -1})`);
    assert.ok(run(`L.every(l => { const p = P.get(l.c.id); return buildNew(P, l) >= 0 && p.none >= 0 && [...p.use.values()].every(n => n > 0); }) && L[0].srcs.every(s => L.reduce((t, l) => t + (P.get(l.c.id).use.get(s.i.id) || 0), 0) <= s.i.qty)`), "step " + i); }
});
test("Other decks' copies and wishlist copies are never taken unless picked", () => {
  const { run, j, sum } = app([["Sol Ring", "CMM-1", 1], ["Opt", "X-1", 1]], [["Sol Ring", "CMM-1", 1, "obox"], ["Opt", "X-1", 1, "wish"]]);
  run(`plan("match")`); assert.deepEqual(sum().map(x => x[1]), [0, 0]); run(`plan("mine")`); assert.deepEqual(sum().map(x => x[1]), [0, 0]); assert.equal(run("line(1).srcs.length"), 0);
  run(`buildSet(L, P, line(0), "mine"); go_()`); assert.ok(j("state()").includes("Sol Ring|CMM-1|nonfoil|1|Sauron"));
});
test("A card that can't be looked up is left out, not added blank", () => {
  const { run, sum } = app([["Mystery", "Q-1", 1]], [], { unknown: ["Mystery"] }); run(`plan("match")`); assert.deepEqual(sum(), [["Mystery", 0, 0, 1]]);
  run(`buildSet(L, P, line(0), "new"); buildStep(L, P, line(0), "new", 1); go_()`); assert.equal(run(`Store.rows("items").length`), 0);
});
test("Adding cards to a built deck later only asks about those; condition and date go on the new ones", () => {
  const { run, j, sum } = app(...SAURON); run(`plan("match"); go_(); deckAdd("D", { id: "ZZ-1", name: "Rhystic Study", typeLine: "Enchantment" }); CARDS.set("ZZ-1", { id: "ZZ-1", name: "Rhystic Study", setCode: "ZZ", number: "1", prices: {} }); plan("match")`);
  assert.deepEqual(sum().filter(x => x[2]), [["Rhystic Study", 0, 1, 0]]);
  run(`go_({ condition: "Lightly Played", acquired_at: "2026-12-25" })`); assert.deepEqual(j(`Store.byName("Rhystic Study").map(i => [i.condition, i.acquired_at, folderName(i.folder_id)])`), [["Lightly Played", "2026-12-25", "Sauron"]]);
});
test("The Info tab counts cards, not lines, basic lands included", () => {
  const { run } = app([["Badlands", "3ED-282", 1], ["Island", "LTR-715", 5], ["Island", "LTR-716", 4], ["Sol Ring", "CMM-1", 1, "maybe"]], [["Badlands", "3ED-282", 1, "dbox"], ["Island", "LTR-715", 5], ["Island", "LTR-716", 3]]);
  run(`legalityCard = tokensCard = bracketCard = powerCard = cpCard = () => ""; deckRecord = () => null; Store.save("folders", { id: "dbox", name: "Sauron", kind: "deckbox" });
    var info = built => { const d = Store.save("decks", { ...Store.get("decks", "D"), built, box_id: "dbox" }); return deckInfoTab(d, deckCards("D")); }, has = (h, ...xs) => xs.filter(x => !h.includes(x));`);
  const all = (built, ...xs) => assert.deepEqual([...run(`has(info(${built}), ...${JSON.stringify(xs)})`)], []);
  all(true, "1 of 10 cards tagged in its deck box. Only basic lands are left to tag.", "(9 to go)", "9 / 10", "(10 cards)", "1× Island");
  all(false, "1 of 10 cards already set aside for it");
  run(`for (const id of ["i1", "i2"]) moveQty(Store.get("items", id), 9, "dbox"); addCopies(CARDS.get("LTR-716"), { qty: 1, finish: "nonfoil", folder_id: "dbox" })`);
  all(true, "10 of 10 cards tagged in its deck box<", "10 / 10"); assert.ok(!run("info(true)").includes("to go)"));
  run(`Store.save("items", { ...Store.byName("Badlands")[0], folder_id: null })`); all(true, "9 of 10 cards tagged in its deck box<", "(1 to go)");
});

// ---- proxies: a stand-in is in the deck, the collection never hears about it
test("A proxy fills its spot when the deck is marked as built, and nothing goes into the collection", () => {
  const { run, j, sum } = app(...SAURON); run(`plan("match"); buildSet(L, P, line(2), "proxy")`);
  assert.deepEqual(sum()[2], ["Cyclonic Rift", 0, 0, 0]); run("go_()");
  assert.equal(j("state()").some(x => /Rift/.test(x)), false); assert.equal(run("Store.get('deck_cards','r2').proxies"), 1); assert.equal(run("R.proxy"), 1);
  assert.equal(run("lineOwn(Store.get('decks','D'), Store.get('deck_cards','r2'))"), 0); assert.equal(run("lineMiss(Store.get('decks','D'), Store.get('deck_cards','r2'))"), 0);
  run("var legalityCard = () => '', deckRecord = () => null, tokensCard = () => '', bracketCard = legalityCard, powerCard = legalityCard, cpCard = legalityCard");
  assert.match(run("deckInfoTab(Store.get('decks','D'), deckCards('D'))"), /3 of 3 cards are in the deck, 1 of them a proxy/);
  assert.equal(run("deckAddPlan('D').reduce((t, p) => t + p.add, 0)"), 0);                               // "Add to my collection" leaves it out
  run("buildUndo(R.undo)"); assert.equal(run("proxOf(Store.get('deck_cards','r2'))"), 0);
  assert.equal(run("'prev_folder_id' in Store.get('deck_cards','r2')"), false);                          // the cloud has no such field on a deck line
});
test("Updating the deck box later swaps a proxy for the real card", () => {
  const { run, j } = app(...SAURON); run(`plan("match"); buildSet(L, P, line(2), "proxy"); go_(); plan("match")`);
  assert.equal(run("P.get('r2').proxy"), 1); run(`buildSet(L, P, line(2), "new"); go_()`);
  assert.equal(run("proxOf(Store.get('deck_cards','r2'))"), 0); assert.ok(j("state()").includes("Cyclonic Rift|2X2-47|foil|1|Sauron"));
});
test("Some copies can be proxies; switching a printing moves real copies first; fewer copies never leaves more proxies than cards", () => {
  const { run, j, sum } = app([["Island", "LTR-715", 4]], [["Island", "M21-1", 2]]);
  run(`plan("mine"); buildStep(L, P, line(0), "proxy", 1); buildStep(L, P, line(0), "proxy", 1); buildStep(L, P, line(0), "proxy", 1)`);
  assert.equal(run("P.get('r0').proxy"), 3); assert.deepEqual(sum(), [["Island", 1, 0, 0]]); run("go_()");
  assert.deepEqual(j("deckCards('D').map(c => [c.card_id, c.qty, c.proxies || 0]).sort()"), [["LTR-715", 3, 3], ["M21-1", 1, 0]]);
  run("Store.save('deck_cards', { ...Store.get('deck_cards','r0'), qty: 2 })"); assert.equal(run("Store.get('deck_cards','r0').proxies"), 2);
  run("deckSet(Store.get('deck_cards','r0'), { board: 'side' }, 1)"); assert.equal(run("deckCards('D').reduce((t, c) => t + proxOf(c), 0)"), 2);
  assert.equal(run("(addCopies(CARDS.get('LTR-715'), { qty: 4, folder_id: Store.get('decks','D').box_id }), proxFit('D', new Set(['Island'])), deckCards('D').reduce((t, c) => t + proxOf(c), 0))"), 0);
});

/* My proxies: the list of stand-in cards, which are never part of the collection.  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
/** decks: { id: [[name, qty, proxies]] }; items: [name, qty]. Every card has one printing, "SET-name". */
function app(decks = {}, items = []) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_extra", "views_decks", "proxies", "deck_add", "deck_build", "cardpop"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx); Object.assign(ctx, { DECKS: decks, ITEMS: items });
  run(`Sync.soon = () => {}; Store._put = () => {}; redraw = redrawBehind = toast = () => {}; var undo, said; toastAct = (t, b, fn) => { said = t; undo = fn; };
    var CARDS = new Map(); DV.cards = CARDS;
    for (const [id, cs] of Object.entries(DECKS)) { Store.save("decks", { id, name: id, format: "commander" });
      cs.forEach(([name, qty, proxies], i) => { const k = "SET-" + name; CARDS.set(k, { id: k, name, setCode: "SET", number: name, finishes: ["nonfoil"], prices: {} }); Store.save("deck_cards", { id: id + i, deck_id: id, card_id: k, name, qty, proxies: proxies || null, board: "main", type_line: "Artifact" }); }); }
    ITEMS.forEach(([name, qty], i) => Store.save("items", { id: "i" + i, card_id: "SET-" + name, name, set_code: "SET", number: name, qty, finish: "nonfoil", condition: "Near Mint", folder_id: null }));
    var n = x => [proxHave(x), proxIn(x), proxFree(x)], add = (x, k) => proxAdd({ id: "SET-" + x, name: x }, k), rows = () => Store.rows("logs").filter(l => l.kind === "proxy").length;`);
  return { run, j: code => JSON.parse(JSON.stringify(run(code))) };
}

test("A proxy on the list is never a card you own", () => {
  const { run, j } = app({ A: [["Mox", 1]] }); run(`add("Mox", 2)`);
  assert.deepEqual(j(`n("Mox")`), [2, 0, 2]); assert.equal(run(`Store.rows("items").length`), 0); assert.equal(run(`Store.byName("Mox").length`), 0);
  assert.equal(run(`ownPrint({ id: "SET-Mox", name: "Mox", setCode: "SET", number: "Mox" }).state`), "none"); assert.match(run(`proxMark("Mox")`), /Spare proxies ×2/);
});
test("Proxies in decks count as had, and what's left is spare", () => {
  const { run, j } = app({ A: [["Mox", 1, 1]], B: [["Mox", 1]] });
  assert.deepEqual(j(`n("Mox")`), [1, 1, 0]);                              // marked in a deck, never put on the list
  run(`add("Mox", 1)`); assert.deepEqual(j(`n("Mox")`), [2, 1, 1]);
  run(`proxSet("Mox", 0)`); assert.deepEqual(j(`n("Mox")`), [1, 1, 0]);    // can't have fewer than the decks hold
});
test("Using a spare proxy in a deck fills what's missing, once, and can be undone", () => {
  const { run, j } = app({ A: [["Mox", 1]], B: [["Mox", 1]] }); run(`add("Mox", 1)`);
  assert.equal(run(`proxDeckFits("B")`), 1); assert.match(run(`proxTap(Store.get("deck_cards", "A0"))`), /Use my proxy/);
  run(`proxUseTap("A0")`); assert.deepEqual(j(`n("Mox")`), [1, 1, 0]); assert.equal(run(`proxDeckFits("B") + proxUse("B0") + proxUse("A0")`), 0); assert.equal(run(`proxTap(Store.get("deck_cards", "B0"))`), "");
  run("undo()"); assert.deepEqual(j(`n("Mox")`), [1, 0, 1]);
});
test("A card you own doesn't ask for a proxy; the whole deck at once takes only what's missing", () => {
  const { run, j } = app({ A: [["Mox", 1], ["Ring", 1], ["Forest", 4]] }, [["Ring", 1], ["Forest", 1]]); run(`add("Mox", 1); add("Ring", 1); add("Forest", 2)`);
  assert.equal(run(`proxDeckFits("A")`), 3); run(`proxUseAll("A")`);
  assert.deepEqual(j(`deckCards("A").map(c => [c.name, proxOf(c)]).sort()`), [["Forest", 2], ["Mox", 1], ["Ring", 0]]); assert.equal(run("said"), "3 proxies put in the deck.");
  run("undo()"); assert.equal(run(`deckCards("A").reduce((t, c) => t + proxOf(c), 0)`), 0); assert.equal(run(`proxFree("Forest")`), 2);
});
test("A proxy that leaves a deck is spare: unmarked, line removed, or the deck deleted", () => {
  for (const code of [`Store.save("deck_cards", { ...Store.get("deck_cards", "A0"), proxies: null })`, `Store.remove("deck_cards", "A0")`, `Store.save("deck_cards", { ...Store.get("deck_cards", "A0"), qty: 0, deleted: true })`, `for (const c of deckCards("A")) Store.remove("deck_cards", c.id); Store.remove("decks", "A")`]) {
    const { run, j } = app({ A: [["Mox", 1, 1]] }); run(code); assert.deepEqual(j(`n("Mox")`), [1, 0, 1], code); assert.equal(run("rows()"), 1);
  }
});
test("Marked as built: a spare proxy goes in before a new card is added, and Undo makes it spare again", () => {
  const { run, j } = app({ A: [["Mox", 1], ["Ring", 1]], B: [["Mox", 1]] }, [["Ring", 1]]); run(`add("Mox", 1); add("Ring", 1)`);
  const plan = m => j(`L = buildLines("A", CARDS), P = buildPlan(L, "${m}"), L.map(l => [l.c.name, buildUsed(P.get(l.c.id)), P.get(l.c.id).proxy, buildNew(P, l)])`); run("var L, P, R");
  assert.deepEqual(plan("new"), [["Mox", 0, 0, 1], ["Ring", 0, 0, 1]]);
  for (const m of ["match", "mine"]) assert.deepEqual(plan(m), [["Mox", 0, 1, 0], ["Ring", 1, 0, 0]]);
  run(`R = buildRun("A", L, P, {})`); assert.deepEqual(j(`[n("Mox"), n("Ring")]`), [[1, 1, 0], [1, 0, 1]]); assert.equal(run(`Store.byName("Mox").length`), 0);
  run("buildUndo(R.undo)"); assert.deepEqual(j(`n("Mox")`), [1, 0, 1]);
});
test("Undo of a built deck with a proxy you never listed leaves nothing behind", () => {
  const { run, j } = app({ A: [["Mox", 1]] }); run(`var L = buildLines("A", CARDS), P = buildPlan(L, "match"); buildSet(L, P, L[0], "proxy"); var R = buildRun("A", L, P, {})`);
  assert.deepEqual(j(`n("Mox")`), [1, 1, 0]); run("buildUndo(R.undo)"); assert.deepEqual(j(`n("Mox")`), [0, 0, 0]); assert.equal(run("rows()"), 0);
});
test("Two devices that both added a card: the rows become one at the next change", () => {
  const { run, j } = app(); run(`for (const qty of [1, 3]) Store.save("logs", { kind: "proxy", day: "2027-01-01", data: { name: "Mox", card_id: "SET-Mox", qty } })`);
  assert.deepEqual(j(`n("Mox")`), [3, 0, 3]); run(`add("Mox", 1)`); assert.deepEqual(j(`[proxHave("Mox"), rows()]`), [4, 1]); run(`proxSet("Mox", 0)`); assert.deepEqual(j(`[proxHave("Mox"), rows()]`), [0, 0]);
});
test("A pasted list: counts, sets, foil marks and headings", () => {
  const { j } = app();
  assert.deepEqual(j(`proxRead("Deck\\n4 Badlands\\n1x Mox Diamond (STH) 138 *F*\\nSol Ring\\n\\n// mine\\nSideboard:\\nSB: 2 Fire // Ice [APC] 128\\nLands (12)\\n1 +2 Mace").map(l => [l.qty, l.name, l.set, l.num])`),
    [[4, "Badlands", null, null], [1, "Mox Diamond", "STH", "138"], [1, "Sol Ring", null, null], [2, "Fire // Ice", "APC", "128"], [1, "+2 Mace", null, null]]);
});
test("The page lists every proxy, where it is, and keeps names safe", () => {
  const { run } = app({ A: [["Mox", 1, 1]] }); run(`Store.save("decks", { id: "A", name: "<b>A" }); add("Mox", 1); add("Ring", 1)`); const h = run("V.proxies()");
  assert.match(h, /3 proxies/); assert.match(h, /1 in decks · 2 spare/); assert.ok(h.includes("&lt;b&gt;A") && !h.includes("<b>A")); assert.match(app().run("V.proxies()"), /No proxies yet/);
});

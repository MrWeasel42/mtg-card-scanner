/* A deck with the wrong number of cards isn't legal.  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const bar = { outerHTML: "" };
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: s => s === "#dlegal" ? bar : null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx; ctx.bar = bar;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "deck_print"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`Sync.soon = () => {}; Store._put = () => {}; toast = () => {}; route = { v: "deck", arg: "D" }; DV.id = "D";
    DV.cards = new Map([["Swamp", { id: "Swamp", name: "Swamp", typeLine: "Basic Land — Swamp", oracleText: "", colorIdentity: "B", legal: [] }]]);
    var size = (fmt, main, more = {}) => { Store.data.deck_cards.clear(); Store.save("decks", { id: "D", name: "Mine", format: fmt });
      for (const [board, qty] of Object.entries({ main, ...more })) if (qty) Store.save("deck_cards", { deck_id: "D", card_id: "Swamp", name: "Swamp", qty, board, type_line: "Basic Land" });
      DV.probs = deckProblems(Store.get("decks", "D"), deckCards("D")); return DV.probs.size; };
    var info = () => legalityCard(Store.get("decks", "D")), bar = () => legalityBar(Store.get("decks", "D"));`);
  return run;
}
test("Commander: 36 cards isn't legal, on the Info tab and the other tabs", () => {
  const run = app(), msg = "36 cards: a Commander deck needs exactly 100 (add 64 more)";
  assert.equal(run('size("commander", 36)'), msg); assert.equal(run("DV.probs.any"), true);
  assert.ok(run("info()").includes(msg)); assert.ok(!run("info()").includes("✓")); assert.ok(run("bar()").includes(msg));
});
test("Exact formats: one short and one over are both wrong", () => {
  const run = app();
  for (const [f, n] of [["commander", 100], ["brawl", 100], ["oathbreaker", 60]]) {
    assert.equal(run(`size("${f}", ${n})`), "", f); assert.match(run("info()"), /✓ Legal in/);
    assert.match(run(`size("${f}", ${n - 1})`), /exactly \d+ \(add 1 more\)/); assert.match(run(`size("${f}", ${n + 1})`), /exactly \d+ \(take out 1\)/); }
  assert.match(run('size("oathbreaker", 1)'), /^1 card: an Oathbreaker deck/);
});
test("60-card formats: at least 60, more is fine", () => {
  const run = app();
  for (const f of ["standard", "pioneer", "modern", "legacy", "vintage", "pauper"]) {
    assert.match(run(`size("${f}", 59)`), /at least 60 \(add 1 more\)/); assert.equal(run(`size("${f}", 60)`), ""); assert.equal(run(`size("${f}", 80)`), ""); }
});
test("The commander counts, the sideboard and maybe pile don't", () => {
  const run = app();
  assert.equal(run('size("commander", 99, { commander: 1, side: 5, maybe: 30 })'), ""); assert.match(run('size("commander", 90, { side: 10 })'), /^90 cards/);
});
test("Casual, cube and empty decks have no size to miss", () => {
  const run = app();
  for (const f of ["casual", "cube"]) assert.equal(run(`size("${f}", 36)`), ""); assert.equal(run('size("commander", 0)'), ""); assert.equal(run("info()"), "");
});
test("A banned card or extra copy comes before the size on the one-line bar", () => {
  const run = app();
  run('size("commander", 36); DV.probs.cards.set(deckCards("D")[0].id, ["Banned in Commander"])');
  assert.match(run("bar()"), /<b>Swamp<\/b>: Banned in Commander <span class="more">\+1 more/); assert.match(run("info()"), /Banned in Commander.*36 cards/);
});

/* How many copies of a card a deck may run.  node --test tools/app-check/*.test.js */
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
  run(`Sync.soon = () => {}; Store._put = () => {}; toast = () => {}; route = { v: "deck", arg: "D" }; DV.id = "D"; DV.cards = new Map();
    var put = (name, qty, text, fmt = "commander", typeLine = "Creature") => { Store.data.deck_cards.clear(); Store.save("decks", { id: "D", name: "Mine", format: fmt });
      if (text != null) DV.cards.set(name, { id: name, name, typeLine, oracleText: text, legal: [fmt], colorIdentity: "" });
      Store.save("deck_cards", { deck_id: "D", card_id: name, name, qty, board: "main", type_line: "" }); };
    var bad = () => [...deckProblems(Store.get("decks", "D"), deckCards("D")).cards.values()].flat().join();`);
  return { run, ctx, bar };
}
const NAZ = "Deathtouch\\nA deck can have up to nine cards named Nazgûl.";
test("Nazgûl: 9 is fine, 10 isn't, with or without the card's text", () => {
  const { run } = app();
  for (const t of [null, `"${NAZ}"`]) { run(`put("Nazgûl", 9, ${t})`); assert.equal(run("bad()"), ""); run(`put("Nazgûl", 10, ${t})`); assert.equal(run("bad()"), "10 copies: a deck can have up to 9"); }
  assert.equal(run(`copyText("Nazgûl")`), "Up to 9 per deck");
});
test("Every other exception, and one that isn't printed yet", () => {
  const { run } = app();
  run(`put("Seven Dwarves", 8, null)`); assert.equal(run("bad()"), "8 copies: a deck can have up to 7");
  for (const n of ["Cid, Timeless Artificer", "Dragon's Approach", "Hare Apparent", "Persistent Petitioners", "Rat Colony", "Relentless Rats", "Shadowborn Apostle", "Slime Against Humanity", "Sphinx's Approach", "Tempest Hawk", "Templar Knight"]) {
    run(`put(${JSON.stringify(n)}, 40, null)`); assert.equal(run("bad()"), "", n); assert.equal(run(`copyText(${JSON.stringify(n)})`), "Any number per deck"); }
  run(`put("New Rats", 30, "A deck can have any number of cards named New Rats.")`); assert.equal(run("bad()"), "");
});
test("Cards that only search for copies of themselves keep the normal limit", () => {
  const { run } = app();
  run(`put("Legion Conquistador", 2, "When this creature enters, you may search your library for any number of cards named Legion Conquistador")`); assert.equal(run("bad()"), "2 copies: Commander allows only 1");
  run(`put("Squadron Hawk", 2, "search your library for up to three cards named Squadron Hawk")`); assert.equal(run("bad()"), "2 copies: Commander allows only 1");
  assert.equal(run(`copyText("Squadron Hawk", DV.cards.get("Squadron Hawk"))`), "");
});
test("60-card formats: 4 of a normal card, 9 Nazgûl, any number of basics", () => {
  const { run } = app();
  run(`put("Bear", 5, "", "modern")`); assert.equal(run("bad()"), "5 copies: max 4"); run(`put("Bear", 4, "", "modern")`); assert.equal(run("bad()"), "");
  run(`put("Nazgûl", 9, null, "modern")`); assert.equal(run("bad()"), ""); run(`put("Swamp", 40, null, "modern")`); assert.equal(run("bad()"), "");
});
test("A card whose text hasn't loaded isn't called wrong; it's loaded and checked again", async () => {
  const { run, bar } = app();
  run(`put("Sol Ring", 2, null); Cards.getMany = async ids => new Map(ids.map(id => [id, { id, name: id, typeLine: "Artifact", oracleText: "", legal: ["commander"] }])); legalityBarRefresh()`);
  assert.ok(!bar.outerHTML.includes("copies")); await new Promise(r => setTimeout(r, 5)); assert.match(bar.outerHTML, /2 copies: Commander allows only 1/);
});

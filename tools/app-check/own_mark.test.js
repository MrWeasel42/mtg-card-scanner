/* The "do I own it" marker: this printing, another printing, or not at all.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "deck_print"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`Sync.soon = () => {}; Store._put = () => {};
    var CMM = { id: "a", name: "Sol Ring", setCode: "CMM", number: "400", finishes: ["nonfoil", "foil"] };
    var own = (id, set, number, qty = 1, x = {}) => Store.save("items", { id: id + set + (x.finish || "") + (x.folder_id || ""), card_id: id, name: "Sol Ring", set_code: set, number, qty, finish: "nonfoil", ...x });`);
  return run;
}
test("No copies: don't own", () => { const run = app(); assert.equal(run("ownPrint(CMM).state"), "none"); assert.match(run("ownMark(CMM)"), /om none.*Don&#39;t own/); });
test("This very printing: same", () => { const run = app(); run(`own("a", "CMM", "400", 2)`); assert.equal(run("ownPrint(CMM).state"), "same"); assert.match(run("ownMark(CMM)"), /2 copies in collection/); });
test("Only other printings: other, and says which", () => { const run = app(); run(`own("b", "LTR", "246"); own("c", "C21", "263", 2)`);
  assert.equal(run("ownPrint(CMM).state"), "other"); assert.equal(run("ownWords(ownPrint(CMM))"), "Other printing ×3 (LTR +1)"); assert.match(run("ownTip(ownPrint(CMM))"), /1× LTR #246, 2× C21 #263/); });
test("Both: same wins, others counted in the popup", () => { const run = app(); run(`own("a", "CMM", "400"); own("b", "LTR", "246", 3)`); assert.match(run("ownPop(CMM)"), /1 copy in collection.*Other printings ×3/); });
test("Another language of the same set and number is the same printing; the same number in another set isn't", () => {
  const run = app(); run(`own("ja", "cmm", "400")`); assert.equal(run("ownPrint(CMM).state"), "same");
  const b = app(); b(`own("z", "CLB", "400")`); assert.equal(b("ownPrint(CMM).state"), "other"); });
test("Same printing in another finish still counts, and says so", () => { const run = app(); run(`own("a", "CMM", "400", 1, { finish: "foil" })`);
assert.match(run(`ownMark(CMM, "nonfoil")`), /1 copy in collection, foil/); run(`own("a", "CMM", "400", 1, { finish: "nonfoil" })`); assert.match(run(`ownMark(CMM, "nonfoil")`), /2 copies in collection, 1 foil/); });
test("Wishlist copies aren't owned", () => { const run = app(); run(`Store.save("folders", { id: "w", name: "Want", kind: "wishlist" }); own("a", "CMM", "400", 1, { folder_id: "w" })`); assert.equal(run("ownPrint(CMM).state"), "none"); });
test("Library still loading: never says don't own", () => { const run = app(); run("Sync.partial = () => true"); assert.equal(run("ownPrint(CMM).state"), "wait"); assert.equal(run("ownBadge(CMM)"), ""); });
test("Deck search: the marker follows the printing you pick", async () => {
  const run = app(); run(`own("b", "LTR", "246"); var LTR = { ...CMM, id: "b", setCode: "LTR", number: "246" }; Store.save("decks", { id: "D", name: "Sauron", format: "commander" }); route = { v: "deck", arg: "D" }; DV.id = "D"; DV.q = "sol"; DV.res = [CMM]; DV.cards = new Map(); Cards._std = new Map([["Sol Ring", CMM]]);`);
  assert.match(run("resPrint(CMM)"), /om other/); run(`resChoose(CMM, LTR, "nonfoil")`); assert.match(run("resPrint(CMM)"), /om same/); });
test("Choose a printing: says where the copies are, not \"Same printing\"", () => { const run = app();
  run(`Store.save("folders", { id: "bb", name: "Black box", kind: "box" }); Store.save("folders", { id: "tb", name: "Trade binder", kind: "trade" }); Store.save("folders", { id: "w", name: "Want", kind: "wishlist" });
    Store.save("folders", { id: "db", name: "Sauron", kind: "deckbox" }); Store.save("decks", { id: "D", name: "Sauron", box_id: "db" });
    own("a", "CMM", "400", 11, { folder_id: "bb" }); own("a", "CMM", "400", 1, { folder_id: "bb", finish: "foil" }); own("a", "CMM", "400", 1, { folder_id: "tb" }); own("a", "CMM", "400", 20, { folder_id: "db" });
    own("a", "CMM", "400", 2); own("a", "CMM", "400", 5, { folder_id: "w" }); own("b", "LTR", "246", 3, { folder_id: "bb" })`);
  assert.equal(run(`ownPlaces(CMM).map(e => e.label + " " + e.qty).join("; ")`), "Black box 12;  2; Trade binder 1; Sauron (deck) 20");
  assert.match(run("ownPop(CMM)"), /om same" title="Black box/); assert.match(run("ownPlaceMarks(CMM)"), /om away" title="Sauron \(deck\)/);      // copies in another deck have their own color
  const html = run("ownPlaceMarks(CMM)"); assert.match(html, /Black box<\/span> <span class="opn">×12, 1 foil/); assert.doesNotMatch(html, /Same printing|Want/);
  run(`route = { v: "deck", arg: "D" }`); assert.equal(run("ownPlaces(CMM)[0].label"), "This deck's box"); });
test("Owned printings come first, the rest keep their order, and a typed set still wins", () => { const run = app();
  run(`own("c", "C21", "263"); own("d", "LTR", "246"); var PS = [["a", "CMM", "400"], ["b", "SLD", "1"], ["c", "C21", "263"], ["e", "LEA", "270"], ["d", "LTR", "246"]].map(([id, setCode, number]) => ({ id, name: "Sol Ring", setCode, setName: setCode, number }))`);
  assert.equal(run(`ownFirst(PS).map(p => p.id).join("")`), "cdabe"); assert.equal(run(`filterPrints("sld", ownFirst(PS)).map(p => p.id).join("")`), "b"); });
test("Rows name two places and count the rest; the popup of a copy leaves out that copy", () => { const run = app();
  run(`for (const [id, n] of [["f1", "Black box"], ["f2", "Trade binder"], ["f3", "Red box"]]) Store.save("folders", { id, name: n, kind: "box" }); own("a", "CMM", "400", 3, { folder_id: "f1" }); own("a", "CMM", "400", 2, { folder_id: "f2" }); own("a", "CMM", "400", 1, { folder_id: "f3" })`);
  assert.match(run("ownMark(CMM)"), /Black box.*×3.*Trade binder.*×2.*\+1 more/); assert.doesNotMatch(run("ownMark(CMM)"), /Same printing/);
  const pop = run(`ownPop(CMM, "nonfoil", Store.rows("items").find(i => i.folder_id === "f1").id)`); assert.doesNotMatch(pop, /Black box/); assert.match(pop, /Also Trade binder.*Also Red box/); });
test("A deck row says the place once", () => { const run = app();
  run(`Store.save("folders", { id: "bb", name: "Black box", kind: "box" }); Store.save("decks", { id: "D", name: "Sauron", format: "commander" }); route = { v: "deck", arg: "D" }; DV.id = "D"; DV.cards = new Map([["a", CMM]]);
    var ln = { id: "L", deck_id: "D", card_id: "a", name: "Sol Ring", qty: 1, board: "main" }; Store.save("deck_cards", ln); var chip = () => whereChip(Store.get("decks", "D"), ln);`);
  run(`own("b", "LTR", "246", 1, { folder_id: "bb" })`); assert.match(run("chip()"), /Black box/);
  run(`own("a", "CMM", "400", 1, { folder_id: "bb" })`); assert.equal(run("chip()"), ""); assert.match(run("ownMark(CMM)"), /Black box/); });

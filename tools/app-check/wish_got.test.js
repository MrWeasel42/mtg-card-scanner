/* Adding a card takes it off the wishlist: the same printing by itself, another printing after asking.  node --test tools/app-check/wish_got.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
/** wish: [name, set, qty, finish] on the wishlist; card ids are c-<name>-<set>. */
function app(wish = []) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el, createTextNode: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout: () => 0, clearTimeout() {}, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "wish_got", "import", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "deck_add", "deck_build", "cardpop", "views_game", "scan_deck", "scan_log", "views_extra", "opened"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => { const v = vm.runInContext(code, ctx); return v === undefined ? v : JSON.parse(JSON.stringify(v)); };
  ctx.WISH = wish;
  run(`var SAID = []; toast = t => { SAID.push(t); }; toastAct = (t, l, f) => { SAID.push(t); UNDO = f; }; var UNDO = null; redraw = redrawBehind = () => {}; wlBar = () => {}; Sync.soon = () => {}; Sync.run = async () => {}; Store._put = () => {}; snapValue = () => {};
    Cards.getMany = async ids => new Map(ids.map(id => [id, C(...id.split("-").slice(1))]));
    var C = (name, set) => ({ id: "c-" + name + "-" + set, name, setCode: set, number: "1", typeLine: "Artifact", finishes: ["nonfoil", "foil"], prices: { usd: 1, usd_foil: 2 } });
    for (const [id, kind] of [["w", "wishlist"], ["l", "list"], ["b", "binder"]]) Store.save("folders", { id, name: id, kind });
    WISH.forEach(([name, set, qty, finish], k) => Store.save("items", { id: "w" + k, card_id: "c-" + name + "-" + set, name, set_code: set, number: "1", qty, finish: finish || "nonfoil", condition: "Near Mint", lang: "en", folder_id: "w" })); 0`);
  return { run, wish: () => { run("wlFlush()"); return run(`Store.rows("items").filter(isWish).map(i => i.name + " " + i.set_code + (i.finish === "foil" ? " foil" : "") + " " + i.qty).sort().join(", ")`); },
    asks: () => { run("wlFlush()"); return run(`wishAsks().map(r => r.a.name + ": " + r.a.set_code + " for " + r.x.set_code + " x" + r.n).join(", ")`); }, said: () => run("SAID.splice(0)") };
}

test("Three wanted, one added: one comes off. The last one takes the line away", () => {
  const a = app([["Sol Ring", "CMM", 3]]); a.run(`addCopies(C("Sol Ring", "CMM"), {})`);
  assert.equal(a.wish(), "Sol Ring CMM 2"); assert.equal(a.asks(), ""); assert.match(a.said()[0], /Took Sol Ring off your wishlist \(2 still on it\)/);
  a.run(`addCopies(C("Sol Ring", "CMM"), { qty: 4, condition: "Damaged", folder_id: "b" })`); assert.equal(a.wish(), ""); assert.equal(a.asks(), "");
});
test("Another printing, finish or language only asks; keep and take off", () => {
  const a = app([["Sol Ring", "CMM", 3], ["Opt", "XLN", 1]]);
  a.run(`addCopies(C("Sol Ring", "C21"), {}); addCopies(C("Opt", "XLN"), { finish: "foil" })`);
  assert.equal(a.wish(), "Opt XLN 1, Sol Ring CMM 3"); assert.equal(a.asks(), "Opt: XLN for XLN x1, Sol Ring: C21 for CMM x1"); assert.equal(a.run(`wlRows().length`), 1);
  a.run(`wishAnswer([wishAsks()[0].k], false)`); assert.equal(a.asks(), "Sol Ring: C21 for CMM x1"); assert.equal(a.wish(), "Opt XLN 1, Sol Ring CMM 3");
  a.run(`wishAnswer(null, true)`); assert.equal(a.wish(), "Opt XLN 1, Sol Ring CMM 2"); assert.equal(a.asks(), ""); assert.equal(a.run(`wlRows().length`), 0);
  a.run(`UNDO()`); assert.equal(a.wish(), "Opt XLN 1, Sol Ring CMM 3"); assert.equal(a.asks(), "Sol Ring: C21 for CMM x1");
  const j = app([["Opt", "XLN", 1]]); j.run(`addCopies(C("Opt", "XLN"), { lang: "ja" })`); assert.equal(j.wish(), "Opt XLN 1"); assert.equal(j.asks(), "Opt: XLN for XLN x1");
});
test("The wanted printing goes first, only copies left over ask; an old question doesn't come back for a new wish", () => {
  const a = app([["Bolt", "LEA", 1], ["Bolt", "CLU", 1]]); a.run(`addCopies(C("Bolt", "CLU"), {})`); assert.equal(a.wish(), "Bolt LEA 1"); assert.equal(a.asks(), "");
  a.run(`addCopies(C("Bolt", "M10"), {})`); assert.equal(a.asks(), "Bolt: M10 for LEA x1"); a.run(`addCopies(C("Bolt", "LEA"), {})`); assert.equal(a.asks(), "");
  a.run(`addCopies(C("Bolt", "2XM"), { folder_id: "w" })`); assert.equal(a.asks(), "");
});
test("Wishlist, other lists, moving and editing take nothing off", () => {
  const a = app([["Sol Ring", "CMM", 2]]); a.run(`Store.save("items", { id: "own", card_id: "c-Sol Ring-CMM", name: "Sol Ring", set_code: "CMM", number: "1", qty: 2, finish: "nonfoil", condition: "Near Mint", lang: "en", folder_id: null });
    addCopies(C("Sol Ring", "CMM"), { folder_id: "l" }); moveQty(Store.get("items", "own"), 1, "b"); itemSet(Store.byName("Sol Ring").find(i => i.folder_id === "b"), { condition: "Damaged" }, 1); Store.merge("items", { id: "z", name: "Sol Ring", set_code: "CMM", number: "1", finish: "nonfoil", qty: 1, updated_at: "3" })`);
  assert.equal(a.wish(), "Sol Ring CMM 2"); assert.equal(a.asks(), "");
  a.run(`addCopies(C("Sol Ring", "CMM"), { folder_id: "w" })`); assert.equal(a.wish(), "Sol Ring CMM 3");
});
test("A big batch is one list and one message", () => {
  const a = app(Array.from({ length: 40 }, (_, k) => ["Card" + k, k % 2 ? "AAA" : "BBB", 1])); a.run(`for (let k = 0; k < 1200; k++) addCopies(C("Card" + k % 400, "AAA"), {})`);
  assert.equal(a.wish().split(", ").length, 20); assert.equal(a.run("wishAsks().length"), 20); assert.equal(a.run("wlRows().length"), 1); assert.deepEqual(a.said(), ["Took 20 cards off your wishlist."]);
  assert.match(a.run("Sync.partial = () => false; V.wishcheck()"), /Take all 20 off/);
});
test("Import: the file's own wishlist stays, what was wanted before comes off, undo brings it back", async () => {
  const a = app([["Opt", "XLN", 1], ["Bolt", "LEA", 1]]);
  a.run(`var R = (n, s, b) => ({ c: C(n, s), qty: 1, finish: "nonfoil", condition: "Near Mint", binder: b, btype: "", tags: [], lang: "en", got: null, paid: null, how: "", marks: {} });
    var P = importAdd({ key: "k", rows: [R("Sol Ring", "CMM", "w"), R("Sol Ring", "CMM", ""), R("Opt", "XLN", ""), R("Bolt", "M10", "")] })`); await new Promise(ok => setImmediate(ok));
  assert.equal(a.wish(), "Bolt LEA 1, Sol Ring CMM 1"); assert.equal(a.asks(), "Bolt: M10 for LEA x1");
  a.run("importUndo()"); assert.equal(a.wish(), "Bolt LEA 1, Opt XLN 1"); assert.equal(a.asks(), "");
});
test("Deck to collection and Mark as built: off the wishlist, and Undo puts it back once", () => {
  const a = app([["Opt", "XLN", 2], ["Bolt", "LEA", 1]]);
  a.run(`Store.save("decks", { id: "D", name: "D", format: "modern" }); [["Opt", "XLN"], ["Bolt", "M10"]].forEach(([n, s], k) => Store.save("deck_cards", { id: "r" + k, deck_id: "D", card_id: "c-" + n + "-" + s, name: n, qty: 1, board: "main", type_line: "Instant" }));
    var at = wishMark(), U = { deck: "D", lines: deckAddRun([{ card: C("Opt", "XLN"), qty: 1, finish: "nonfoil" }, { card: C("Bolt", "M10"), qty: 1, finish: "nonfoil" }]) }; U.wish = wishSince(at)`);
  assert.equal(a.wish(), "Bolt LEA 1, Opt XLN 1"); assert.equal(a.asks(), "Bolt: M10 for LEA x1"); a.run("deckAddUndo(U)"); assert.equal(a.wish(), "Bolt LEA 1, Opt XLN 2"); assert.equal(a.asks(), "");
  a.run(`var L = buildLines("D", new Map([["c-Opt-XLN", C("Opt", "XLN")], ["c-Bolt-M10", C("Bolt", "M10")]]), {}), B = buildRun("D", L, buildPlan(L, "new"))`);
  assert.equal(a.wish(), "Bolt LEA 1, Opt XLN 1"); assert.equal(a.asks(), "Bolt: M10 for LEA x1"); a.run("buildUndo(B.undo)"); assert.equal(a.wish(), "Bolt LEA 1, Opt XLN 2"); assert.equal(a.asks(), "");
});
test("The edit screen: + and a new finish are copies you added, changing one isn't", async () => {
  const a = app([["Sol Ring", "CMM", 3]]);
  a.run(`var tap, F = {}, box = {}; sheet = (html, on) => { box.innerHTML = html; tap = d => on({ target: { closest: () => ({ dataset: d }) } }); return { querySelector: () => box }; }; closeSheet = sheetAgain = () => {}; document.body = { contains: () => true, appendChild() {} };
    addCopies(C("Sol Ring", "CMM"), { folder_id: "b", wish: false }); IBC.set("c-Sol Ring-CMM", C("Sol Ring", "CMM")); var ED = () => editItem(Store.byName("Sol Ring").find(i => i.folder_id === "b" && i.finish === "nonfoil").id)`);
  const tap = async (...ds) => { a.run("ED()"); for (const d of ds) await a.run(`void tap(${JSON.stringify(d)})`), await new Promise(ok => setImmediate(ok)); };
  await tap({ cond: "Damaged" }, { a: "save" }); assert.equal(a.wish(), "Sol Ring CMM 3");
  await tap({ q: "1" }, { q: "1" }, { a: "save" }); assert.equal(a.wish(), "Sol Ring CMM 1"); assert.equal(a.run(`Store.rows("items").filter(i => i.folder_id === "b").reduce((t, i) => t + i.qty, 0)`), 3);
  await tap({ fin: "foil" }, { swap: "1" }, { a: "save" }); assert.equal(a.asks(), ""); await tap({ fin: "foil" }, { q: "1" }, { a: "save" }); assert.equal(a.asks(), "Sol Ring: CMM for CMM x1"); assert.equal(a.wish(), "Sol Ring CMM 1");
});

/* Choosing the printing that goes into a deck, before and after adding.  node --test tools/app-check/*.test.js */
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
  run(`Sync.soon = () => {}; Store._put = () => {}; legalityBarRefresh = () => {}; toast = () => {};
    var P = (id, usd) => ({ id, oracleId: "o", name: "Sol Ring", setCode: id.toUpperCase(), setName: id, number: "1", prices: { usd }, finishes: ["nonfoil"], legal: [] });
    var FOUND = P("found", 9), STD = P("std", 1), FANCY = P("fancy", 50);
    Cards.standard = async () => STD; Cards.printings = async () => [FANCY, STD, FOUND]; pickPrinting = async () => PICKED;
    Store.save("decks", { id: "D", name: "Mine", format: "commander" }); route = { v: "deck", arg: "D" };
    DV.id = "D"; DV.q = "sol ring"; DV.res = [FOUND]; DV.cards = new Map(); var PICKED = "fancy";`);
  return { run, deck: () => run(`deckCards("D").map(c => c.card_id + " x" + c.qty).join()`) };
}
test("The row shows the printing + adds", async () => {
  const { run, deck } = app();
  run("Cards._std = new Map([['o', STD]])"); assert.equal(run("resCard(FOUND).id"), "std");
  await run("resQty('found', 1)"); assert.equal(deck(), "std x1");
});
test("A picked printing is the one added, and stays picked", async () => {
  const { run, deck } = app();
  await run("resPick('found')"); assert.equal(deck(), ""); assert.equal(run("resCard(FOUND).id"), "fancy");
  await run("resQty('found', 1)"); await run("resQty('found', 1)"); assert.equal(deck(), "fancy x2");
});
test("Already in the deck: picking another printing leaves the deck alone, and + adds a new copy", async () => {
  const { run, deck } = app();
  await run("resQty('found', 1)"); await run("resQty('found', 1)"); await run("resPick('found')");
  assert.equal(deck(), "std x2"); assert.equal(run("resCard(FOUND).id"), "fancy"); assert.equal(run("resRow(FOUND)"), undefined);
  assert.match(run("resCtl(FOUND, 'D')"), /2 in deck/);
  await run("resQty('found', 1)"); assert.equal(deck(), "std x2,fancy x1"); assert.match(run("resCtl(FOUND, 'D')"), /3 in all/);
});
test("Backing out changes nothing", async () => {
  const { run, deck } = app(); run("PICKED = null");
  await run("resPick('found')"); await run("resQty('found', 1)"); assert.equal(deck(), "std x1");
});
test("Searching your collection adds the printing you own", async () => {
  const { run, deck } = app(); run("DV.fromColl = true; Cards._std = new Map([['o', STD]])");
  assert.equal(run("resCard(FOUND).id"), "found"); await run("resQty('found', 1)"); assert.equal(deck(), "found x1");
});
test("Standard printings are looked up 15 to a request", async () => {
  const { run } = app();
  run(`var asked = []; Cards.fromScryfall = x => x; Cards.api = async p => { const ids = decodeURIComponent(p).match(/oracleid:\\w+/g); asked.push(ids.length); return { data: ids.map(x => ({ id: "s" + x.slice(9), oracleId: x.slice(9) })) }; };`);
  await run(`Cards.standards(Array.from({ length: 32 }, (_, i) => ({ id: "c" + i, oracleId: "k" + i, name: "n" + i })))`);
  assert.equal(run("asked.join()"), "15,15,2"); assert.equal(run("Cards.stdKnown({ oracleId: 'k20' }).id"), "sk20");
});
const two = `for (const x of [FOUND, STD, FANCY]) { x.finishes = ["nonfoil", "foil"]; x.prices.usd_foil = x.prices.usd * 10; }`;
const fins = run => run(`deckCards("D").map(c => c.card_id + " " + rowFin(c, DV.cards.get(c.card_id)) + " x" + c.qty).join()`);
test("Foil picked before adding goes in as foil, at the foil price", async () => {
  const { run } = app(); run(two); await run("resFoil('found')");
  await run("resQty('found', 1)"); assert.equal(fins(run), "std foil x1"); assert.equal(run(`rowPrice(deckCards("D")[0])`), 10);
});
test("A foil copy in the deck: switching to Normal leaves it, and + adds a normal one beside it", async () => {
  const { run } = app(); run(two); await run("resFoil('found')"); await run("resQty('found', 1)"); assert.equal(fins(run), "std foil x1");
  await run("resFoil('found')"); assert.equal(fins(run), "std foil x1"); await run("resQty('found', 1)"); assert.equal(fins(run), "std foil x1,std nonfoil x1");
  await run("resQty('found', -1)"); await run("resQty('found', -1)"); assert.equal(fins(run), "std foil x1");      // - never reaches the other copy
});
test("The last printing and finish picked are suggested next time, in any deck, but not over a printing the search names", async () => {
  const { run } = app(); run(two); await run("resPick('found')"); await run("resFoil('found')");
  run(`Store.save("decks", { id: "E", name: "Other", format: "commander" }); DV.id = "E"; route.arg = "E"; var AGAIN = { ...P("again", 3), finishes: ["nonfoil", "foil"] }; DV.res = [AGAIN]; Cards._std = new Map([["o", STD]])`);
  assert.equal(run("resCard(AGAIN).id + resFin(AGAIN)"), "fancyfoil");
  run("var ALT = { ...AGAIN, id: 'alt' }; ASKED.add(ALT)"); assert.equal(run("resCard(ALT).id + resFin(ALT)"), "altnonfoil");
  run("DV.q = 'sol ring s:again'"); assert.equal(run("resCard(AGAIN).id"), "again");
  run("DV.q = 'sol ring'; DV.fromColl = true"); assert.equal(run("resCard(AGAIN).id"), "again");      // collection search: only one you own
  run(`Store.save("items", { id: "i", card_id: "fancy", name: "Sol Ring", qty: 1, finish: "foil" })`); assert.equal(run("resCard(AGAIN).id"), "fancy");
});
test("Remembered printings survive a restart, and only the standard one is never remembered by itself", async () => {
  const { run } = app(); run("var saved = {}; localStorage.setItem = (k, v) => { saved[k] = v; }; localStorage.getItem = k => saved[k] ?? null;");
  await run("resQty('found', 1)"); assert.equal(run("saved.deckPrints"), undefined);
  await run("resPick('found')"); run("LAST_PRINT._m = null; DV.cards = new Map(); Cards.get = async id => id === 'fancy' ? { ...FANCY, legal: ['commander'] } : null");
  assert.equal(run("resCard(FOUND).id"), "fancy"); await run("resQty('found', 1)"); assert.equal(run("DV.cards.get('fancy').legal.join()"), "commander");
});
test("A foil-only printing is foil without asking; a printing without foil isn't", () => {
  const { run } = app();
  assert.equal(run(`rowFin({}, { finishes: ["foil"] })`), "foil"); assert.equal(run(`rowFin({ finish: "foil" }, { finishes: ["nonfoil"] })`), "nonfoil"); assert.equal(run(`rowFin({ finish: "foil" }, undefined)`), "foil");
});
test("Lists: *F* and *E* come in and go out", async () => {
  const { run } = app();
  run(`importResolve = async ls => { for (const l of ls) { l.c = { ...P(l.set.toLowerCase(), 1), name: l.name, number: l.num, finishes: ["nonfoil", "foil", "etched"] }; DV.cards.set(l.c.id, l.c); } return []; };`);
  await run(`importDeckList("D", "2 Opt (AAA) 1 *F*\\n1 Opt (AAA) 1\\n3 Opt (BBB) 1 *E* #Draw")`);
  assert.equal(fins(run), "aaa foil x2,aaa nonfoil x1,bbb etched x3");
  assert.equal(run(`deckText(Store.get("decks", "D"))`), "2 Opt (AAA) 1 *F*\n1 Opt (AAA) 1\n3 Opt (BBB) 1 *E*");
});
const lines = run => run(`deckCards("D").map(c => c.card_id + " " + rowFin(c, DV.cards.get(c.card_id)) + " x" + c.qty).sort().join()`);
const four = async run => { run(two + `for (const x of [FOUND, STD, FANCY]) DV.cards.set(x.id, x); Store.save("decks", { id: "D", name: "Mine", format: "modern" }); Store.save("deck_cards", { id: "L", deck_id: "D", card_id: "std", name: "Sol Ring", qty: 4, board: "main", category: "Ramp" });`); };
test("Some copies of a stack can change; matching copies stack again", async () => {
  const { run } = app(); await four(run);
  run(`deckSet(Store.get("deck_cards", "L"), { card_id: "fancy" }, 1)`); assert.equal(lines(run), "fancy nonfoil x1,std nonfoil x3");
  run(`deckSet(Store.get("deck_cards", "L"), { card_id: "fancy" }, 1)`); assert.equal(lines(run), "fancy nonfoil x2,std nonfoil x2");
  run(`deckSet(Store.get("deck_cards", "L"), { finish: "foil" }, 1)`); assert.equal(lines(run), "fancy nonfoil x2,std foil x1,std nonfoil x1");
  run(`for (const c of deckCards("D").filter(c => c.id !== "L")) deckSet(Store.get("deck_cards", c.id), { card_id: "std", finish: "nonfoil" })`);
  assert.equal(lines(run), "std nonfoil x4"); assert.equal(run(`deckCards("D")[0].category`), "Ramp");
});
test("From the search: add one of another printing, then + and − work on that one", async () => {
  const { run } = app(); await four(run); await run("resPick('found')"); assert.equal(lines(run), "std nonfoil x4");
  await run("resQty('found', 1)"); await run("resQty('found', 1)"); assert.equal(lines(run), "fancy nonfoil x2,std nonfoil x4");
  for (let i = 0; i < 4; i++) await run("resQty('found', -1)"); assert.equal(lines(run), "std nonfoil x4");
});
test("Split lines share the copies you own, own printing first", async () => {
  const { run } = app(); await four(run); run(`deckSet(Store.get("deck_cards", "L"), { card_id: "fancy" }, 2); Store.save("items", { id: "i", card_id: "fancy", name: "Sol Ring", qty: 3, finish: "nonfoil" });`);
  const own = () => run(`deckCards("D").map(c => c.card_id + lineOwn(Store.get("decks", "D"), c)).sort().join()`);
  assert.equal(own(), "fancy2,std1"); assert.equal(run(`deckCards("D").map(c => cardStatus(Store.get("decks", "D"), c).freeN).sort().join()`), "1,2");
});
test("Foil then + tapped quickly, while the card is still being looked up, adds the foil", async () => {
  const { run } = app(); run(two + "Cards.standard = () => new Promise(r => setTimeout(() => r(STD), 30));");
  await run("resFoil('found'); resQty('found', 1); resQty('found', 1)"); assert.equal(fins(run), "std foil x2");
});
// ---- "Other printing" on a deck line: your copies, and picking one swaps the line to it
const swapApp = (qty = 1, x = "") => { const a = app(), { run } = a;
  run(`var HTML = "", TAP, SAID = [], ACT; sheet = (h, f) => { HTML = h; TAP = j => f({ target: { closest: () => ({ dataset: { j } }) } }); return { querySelector: () => ({ classList: { add() {} } }) }; };
    toastAct = (t, l, f) => { SAID.push(t + " | " + l); ACT = f; }; deckRefresh = () => {}; ${two} Cards.getMany = async ids => new Map([FOUND, STD, FANCY].filter(c => ids.includes(c.id)).map(c => [c.id, c]));
    Store.save("folders", { id: "bb", name: "Blue box", kind: "box" }); Store.save("folders", { id: "ob", name: "Other", kind: "deckbox" }); Store.save("decks", { id: "O", name: "Other", box_id: "ob" });
    var own = (id, c, x) => Store.save("items", { id, card_id: c.id, name: c.name, set_code: c.setCode, number: "1", qty: 1, finish: "nonfoil", ...x });
    own("i1", FANCY, { folder_id: "ob", qty: 2 }); own("i2", STD, { finish: "foil", folder_id: "bb" }); own("i3", STD, { folder_id: "bb", condition: "Lightly Played" });
    Store.save("folders", { id: "w", name: "Want", kind: "wishlist" }); own("i4", FOUND, { folder_id: "w" }); ${x}
    Store.save("deck_cards", { id: "L", deck_id: "D", card_id: "found", name: "Sol Ring", qty: ${qty}, board: "main", finish: "nonfoil", category: "Ramp" }); DV.cards.set("found", FOUND);`);
  return a; };
test("Other printing on a deck line is a button; elsewhere it's only a marker", () => { const { run } = swapApp();
  assert.match(run(`deckLine(Store.get("deck_cards", "L"))`), /<button class="ownchip om other tap"[^>]*stopPropagation\(\);deckSwap\('L'\)/); assert.doesNotMatch(run("ownMark(FOUND)"), /button/); });
test("The window lists each printing and finish you own, with its own place, other decks last, no wishlist", async () => { const { run } = swapApp(); await run(`deckSwap("L")`);
  assert.equal(run(`swapCopies("Sol Ring", "D").map(e => e.card_id + " " + e.finish + " x" + e.qty).join()`), "std foil x1,std nonfoil x1,fancy nonfoil x2");
  const h = run("HTML"); assert.equal(h.match(/data-j=/g).length, 3); assert.equal(h.match(/Blue box<\/span> <span class="opn">×1/g).length, 2); assert.match(h, /Normal · LP/); assert.match(h, /Other \(deck\)/); assert.doesNotMatch(h, /Want/); });
test("Picking one swaps the line, leaves the collection alone, and Undo puts it back", async () => { const { run } = swapApp(), items = run(`JSON.stringify(Store.rows("items"))`); await run(`deckSwap("L")`); run("TAP(0)");
  assert.equal(fins(run), "std foil x1"); assert.equal(run(`deckCards("D")[0].category`), "Ramp"); assert.equal(run(`JSON.stringify(Store.rows("items"))`), items); assert.match(run("SAID.at(-1)"), /Undo/);
  run("ACT()"); assert.equal(fins(run), "found nonfoil x1"); });
test("Swapping onto a line that's already there joins it, and Undo splits them again", async () => { const { run } = swapApp(1, `Store.save("deck_cards", { id: "M", deck_id: "D", card_id: "std", name: "Sol Ring", qty: 1, board: "main", finish: "nonfoil" });`);
  await run(`deckSwap("L")`); run("TAP(1)"); assert.equal(fins(run), "std nonfoil x2"); run("ACT()"); assert.equal(fins(run), "std nonfoil x1,found nonfoil x1"); });
test("Several copies on the line: one changes, and the rest are offered", async () => { const { run } = swapApp(3); await run(`deckSwap("L")`); run("TAP(1)");
  assert.equal(fins(run), "found nonfoil x2,std nonfoil x1"); assert.match(run("SAID.at(-1)"), /Do the other 2 too/); run("ACT()"); assert.equal(fins(run), "std nonfoil x3"); });

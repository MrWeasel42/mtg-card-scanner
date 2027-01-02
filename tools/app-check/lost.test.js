/* A search that couldn't be looked up must not say "0 cards", and has to try again.  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
const BAD = { id: "bad", oracle_id: "o", name: "Badlands", set: "3ed", collector_number: "282", color_identity: ["B", "R"], type_line: "Land — Swamp Mountain", legalities: { commander: "legal" }, prices: {}, finishes: ["nonfoil"] };
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const net = { status: 200, asked: 0 }, timers = [];
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout: (f, ms) => ms >= 3000 ? timers.push([f, ms]) : setTimeout(f, 0), clearTimeout() {}, setInterval() {}, addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0,
    fetch: async u => { if (!u.includes("api.scryfall.com")) return { ok: false, status: 404 }; net.asked++; if (!net.status) throw new TypeError("Failed to fetch"); return { ok: net.status === 200, status: net.status, json: async () => ({ data: [BAD] }) }; } });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "deck_print"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`Sync.soon = () => {}; Store._put = () => {}; Store.cacheGet = async () => null; Store.cacheSet = () => {}; redraw = deckRefresh = legalityBarRefresh = () => {};
    Store.save("decks", { id: "D", name: "Sauron", format: "commander" }); Store.save("deck_cards", { deck_id: "D", card_id: "sau", name: "Sauron, the Dark Lord", qty: 1, board: "commander" });
    route = { v: "deck", arg: "D" }; DV.id = "D"; DV.q = "badlands"; DV.cards = new Map([["sau", { id: "sau", name: "Sauron", colorIdentity: "UBR" }]]);
    var page = () => deckListTab(Store.get("decks", "D"), deckCards("D"));`);
  return { run, net, timers };
}
for (const [status, why] of [[429, "Scryfall says slow down"], [0, "no connection"]]) test(`Deck search, ${why}: says so instead of 0 cards, then finds Badlands by itself`, async () => {
  const { run, net, timers } = app(); net.status = status;
  await run("deckSearch()"); assert.match(run("page()"), /Couldn't look that up/); assert.doesNotMatch(run("page()"), /0 Commander-legal/);
  assert.equal(timers.length, 1); net.status = 200; run("Cards._blocked = 0"); await timers[0][0](); await new Promise(r => setTimeout(r, 30));
  assert.equal(run("DV.res.map(c => c.name).join()"), "Badlands"); assert.match(run("page()"), /1 Commander-legal cards in your commander's colors/);
});
test("Shut out by Scryfall: searches wait for it to end instead of asking on", async () => {
  const { run, net, timers } = app(); net.status = 429;
  await run("deckSearch()"); const n = net.asked; await run("deckSearch()"); assert.ok(net.asked - n <= 1); assert.ok(timers.at(-1)[1] > 25e3);
});
test("Search page and the deck's filter search say it too", async () => {
  const { run, net } = app(); net.status = 429;
  await run(`SR.q = "badlands"; runSearch()`); assert.equal(run("SR.lost"), true); assert.match(run(`deckResults(Store.get("decks", "D"))`), /Couldn't look that up/);
});
test("A slow answer for older text doesn't replace the newer one", async () => {
  const { run } = app();
  await run(`var gate; cardNameSearch = q => q === "bad" ? new Promise(r => gate = r) : Promise.resolve([{ id: "x", name: "Badlands" }]);
    DV.q = "bad"; var old = deckSearch(); DV.q = "badlands"; deckSearch()`); await run(`gate([]); old`);
  assert.equal(run("DV.res.length"), 1);
});
test("A 429 the browser hides is still seen as a shut-out: no asking again for half a minute", async () => {
  const { run } = app();
  await run(`fetch = async u => { if (/supertypes/.test(u)) return { ok: true, status: 200 }; throw new TypeError("Failed to fetch"); }; Cards.search("fear").catch(() => {})`);
  assert.ok(run("Cards._blocked - Date.now()") > 29e3);
});
test("Results on screen stay when the next search can't be looked up", async () => {
  const { run, net } = app();
  await run("deckSearch()"); net.status = 429; await run(`DV.q = "badlands x"; deckSearch()`);
  assert.match(run("page()"), /Couldn't look up "badlands x"/); assert.match(run("page()"), /class="n">Badlands/);
  net.status = 200; run("Cards._blocked = 0"); await run(`SR.q = "badlands"; runSearch()`); net.status = 429; await run(`SR.q = "badlands x"; runSearch()`);
  assert.equal(run("SR.res.length"), 1); assert.match(run("resultsBlock()"), /Couldn't look up/);
});

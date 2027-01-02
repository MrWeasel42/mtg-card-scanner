/* Scanning cards into a deck and the collection in one step: open spots, printings, copies you own, the deck box, undo.  node --test tools/app-check/scan_deck.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
/** deck: [name, "SET-1", qty, board, finish]; items: [name, print, qty, folder, finish] ("box" = this deck's box); scans: [name, print, qty, finish, more]. */
function app(deck, items, scans, { camera = false } = {}) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true, userAgent: camera ? "iPhone" : "" }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_extra", "views_decks", "proxies", "deck_add", "deck_build", "cardpop", "opened", "views_game", "scan_deck", "scan_log"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx); Object.assign(ctx, { DECK: deck, ITEMS: items, SCANS: scans });
  run(`Sync.soon = () => {}; Store._put = () => {};
    for (const [id, name, kind] of [["box", "Sauron", "deckbox"], ["obox", "Other", "deckbox"], ["land", "Land box", "box"], ["wish", "Wishlist", "wishlist"]]) Store.save("folders", { id, name, kind });
    Store.save("decks", { id: "D", name: "Sauron", format: "commander", box_id: "box", built: true }); Store.save("decks", { id: "O", name: "Other", format: "commander", box_id: "obox", built: true });
    var CARDS = new Map(), card = (name, pr) => ({ id: pr, name, setCode: pr.split("-")[0], number: pr.split("-")[1], finishes: ["nonfoil", "foil"], prices: {}, lang: "en" });
    DECK.forEach(([name, pr, qty, board, finish], i) => { Store.save("deck_cards", { id: "r" + i, deck_id: "D", card_id: pr, name, qty, board: board || "main", finish: finish || null, type_line: "Land" }); CARDS.set(pr, card(name, pr)); });
    ITEMS.forEach(([name, pr, qty, folder_id, finish], i) => Store.save("items", { id: "i" + i, card_id: pr, name, set_code: pr.split("-")[0], number: pr.split("-")[1], qty, finish: finish || "nonfoil", condition: "Near Mint", lang: "en", folder_id: folder_id || null }));
    SC.list = SCANS.map(([name, pr, qty, finish, more]) => ({ c: card(name, pr), qty: qty || 1, finish: finish || "nonfoil", condition: "Near Mint", lang: "en", sure: true, ...more }));
    var R, go_ = o => { R = scanRun("D", scanPlan("D", SC.list, CARDS, o)); return [R.added, R.pulled, R.dup]; };
    var state = () => Store.rows("items").map(i => [i.name, i.card_id, i.finish, i.qty, i.folder_id ? folderName(i.folder_id) : ""].join("|")).sort(), list = () => deckCards("D").map(c => [c.name, c.card_id, c.finish || "", c.qty, c.board].join("|")).sort();`);
  return { run, j: code => JSON.parse(JSON.stringify(run(code))) };
}
test("A card on the list fills its spot; a card that isn't goes on the list; both land in the deck box", () => {
  const { j } = app([["Badlands", "3ED-282", 1]], [], [["Badlands", "3ED-282"], ["Opt", "X-1"]]);
  assert.deepEqual(j("go_()"), [2, 0, 0]);
  assert.deepEqual(j("list()"), ["Badlands|3ED-282||1|main", "Opt|X-1|nonfoil|1|main"]);
  assert.deepEqual(j("state()"), ["Badlands|3ED-282|nonfoil|1|Sauron", "Opt|X-1|nonfoil|1|Sauron"]);
});
test("Scanning a deck that's already in its box changes nothing, unless they're extra copies", () => {
  const args = [[["Badlands", "3ED-282", 1], ["Island", "A-1", 8]], [["Badlands", "3ED-282", 1, "box"], ["Island", "A-1", 3, "box"]], [["Badlands", "3ED-282"], ["Island", "A-1", 8]]];
  const a = app(...args); assert.deepEqual(a.j("go_()"), [5, 0, 4]); assert.deepEqual(a.j("list()"), ["Badlands|3ED-282||1|main", "Island|A-1||8|main"]);
  assert.deepEqual(a.j("state()"), ["Badlands|3ED-282|nonfoil|1|Sauron", "Island|A-1|nonfoil|8|Sauron"]); assert.deepEqual(a.j("go_()"), [0, 0, 9]);
  const b = app(...args); assert.deepEqual(b.j("go_({ again: true })"), [9, 0, 0]); assert.ok(b.j("state()").includes("Island|A-1|nonfoil|11|Sauron"));
});
test("A loose copy of the same printing moves in, unless you say it's new; other decks and the wishlist are left alone", () => {
  const args = [[["Sol Ring", "C-1", 1]], [["Sol Ring", "C-1", 2, "land"], ["Sol Ring", "C-1", 1, "obox"], ["Sol Ring", "C-1", 1, "wish"]], [["Sol Ring", "C-1"]]];
  const a = app(...args); assert.deepEqual(a.j("go_()"), [0, 1, 0]); assert.deepEqual(a.j("state()"), ["Sol Ring|C-1|nonfoil|1|Land box", "Sol Ring|C-1|nonfoil|1|Other", "Sol Ring|C-1|nonfoil|1|Sauron", "Sol Ring|C-1|nonfoil|1|Wishlist"]);
  const b = app(...args); assert.deepEqual(b.j("go_({ fresh: new Set(SC.list) })"), [1, 0, 0]); assert.ok(b.j("state()").includes("Sol Ring|C-1|nonfoil|2|Land box"));
  const c = app([["Sol Ring", "C-1", 1]], [["Sol Ring", "C-1", 1, "obox"], ["Sol Ring", "C-1", 1, "wish"], ["Sol Ring", "Z-9", 1]], [["Sol Ring", "C-1"]]); assert.deepEqual(c.j("go_()"), [1, 0, 0]);
});
test("Add all new and Use all mine answer for every card you own at once", () => {
  const { run, j } = dress(app([], [["Opt", "X-1", 1, "land"], ["Sol Ring", "C-1", 1]], [["Opt", "X-1"], ["Sol Ring", "C-1"], ["Badlands", "3ED-282"]]));
  const on = () => j(`[...scanDeckHtml(undefined, ST).matchAll(/class="on" data-(all="\\w+|mine|fresh)/g)].map(m => m[1])`);
  assert.deepEqual(on(), ['all="mine', "mine", "mine"]);
  run("scanAllOwn(undefined, ST, true)"); assert.deepEqual(on(), ['all="new', "fresh", "fresh"]); assert.equal(run("ST.fresh.size"), 2);
  run("ST.fresh.delete(SC.list[0])"); assert.deepEqual(on(), ["mine", "fresh"]);                       // mixed: neither "all" button is lit
  run("scanAllOwn(undefined, ST, false)"); assert.deepEqual(on(), ['all="mine', "mine", "mine"]);
  run("scanAllOwn(undefined, ST, true); scanDeckGo(undefined, ST)"); assert.deepEqual(j("state()"), ["Badlands|3ED-282|nonfoil|1|Scanned deck", "Opt|X-1|nonfoil|1|Land box", "Opt|X-1|nonfoil|1|Scanned deck", "Sol Ring|C-1|nonfoil|1|", "Sol Ring|C-1|nonfoil|1|Scanned deck"]);
});
test("Two scans of one card never use the same loose copy", () => {
  const { j } = app([["Island", "A-1", 3]], [["Island", "A-1", 1]], [["Island", "A-1"], ["Island", "A-1", 2]]);
  assert.deepEqual(j("go_()"), [2, 1, 0]); assert.deepEqual(j("state()"), ["Island|A-1|nonfoil|3|Sauron"]); assert.deepEqual(j("list()"), ["Island|A-1||3|main"]);
});
test("Another printing takes the open spot and the list follows; the exact printing gets its own line first", () => {
  const a = app([["Bojuka Bog", "EOC-149", 1]], [], [["Bojuka Bog", "LTC-360"]]); a.j("go_()"); assert.deepEqual(a.j("list()"), ["Bojuka Bog|LTC-360|nonfoil|1|main"]);
  const b = app([["Nazgul", "L-1", 1], ["Nazgul", "L-2", 1]], [], [["Nazgul", "L-3"], ["Nazgul", "L-1"]]); b.j("go_()"); assert.deepEqual(b.j("list()"), ["Nazgul|L-1||1|main", "Nazgul|L-3|nonfoil|1|main"]);
  const c = app([["Island", "A-1", 5]], [], [["Island", "B-1", 2], ["Island", "A-1", 3]]); c.j("go_()"); assert.deepEqual(c.j("list()"), ["Island|A-1||3|main", "Island|B-1|nonfoil|2|main"]);
});
test("The commander's spot is filled too, and stays the commander", () => {
  const { j } = app([["Sauron", "L-9", 1, "commander"]], [], [["Sauron", "L-9"]]); j("go_()"); assert.deepEqual(j("list()"), ["Sauron|L-9||1|commander"]);
});
test("A foil on the list stays foil when the camera didn't say; a finish you set yourself wins", () => {
  const deck = [["Cyclonic Rift", "2X2-47", 1, "main", "foil"]], a = app(deck, [], [["Cyclonic Rift", "2X2-47"]]); a.j("go_()");
  assert.deepEqual([a.j("list()"), a.j("state()")], [["Cyclonic Rift|2X2-47|foil|1|main"], ["Cyclonic Rift|2X2-47|foil|1|Sauron"]]);
  const b = app(deck, [], [["Cyclonic Rift", "2X2-47", 1, "nonfoil", { finSure: true }]]); b.j("go_()"); assert.deepEqual(b.j("list()"), ["Cyclonic Rift|2X2-47|nonfoil|1|main"]);
});
test("In the box but taken off the list: back on the list, not into the collection again", () => {
  const { j } = app([], [["Opt", "X-1", 1, "box"]], [["Opt", "X-1"]]); assert.deepEqual(j("go_()"), [0, 0, 0]); assert.deepEqual([j("list()"), j("state()")], [["Opt|X-1|nonfoil|1|main"], ["Opt|X-1|nonfoil|1|Sauron"]]);
});
test("A Japanese or signed scan is its own card, not your plain English copy", () => {
  for (const more of [{ lang: "ja" }, { signed: true, signed_by: "Artist" }]) { const { j } = app([["Opt", "X-1", 1]], [["Opt", "X-1", 1]], [["Opt", "X-1", 1, "nonfoil", more]]); assert.deepEqual(j("go_()"), [1, 0, 0]);
    assert.equal(j(`Store.rows("items").filter(i => i.folder_id === "box" && (i.lang === "ja" || i.signed)).length`), 1); }
});
test("Undo puts back the list, the collection and the box, also for a deck that had no box", () => {
  const args = [[["Bojuka Bog", "EOC-149", 1], ["Island", "A-1", 5]], [["Island", "A-1", 2, "land"], ["Island", "A-1", 1, "box"]], [["Bojuka Bog", "LTC-360"], ["Island", "A-1", 4], ["Opt", "X-1"]]];
  const { j, run } = app(...args), was = [j("state()"), j("list()")]; run("go_()"); assert.notDeepEqual(j("state()"), was[0]); run("buildUndo(R.undo)"); assert.deepEqual([j("state()"), j("list()")], was);
  const b = app([["Opt", "X-1", 1]], [], [["Opt", "X-1"]]); b.run(`Store.save("decks", { ...Store.get("decks", "D"), box_id: null, built: false }); Store.remove("folders", "box"); go_()`);
  assert.equal(b.run(`Store.get("decks", "D").built`), false); assert.equal(b.run(`folderName(Store.get("decks", "D").box_id)`), "Sauron");
  b.run("buildUndo(R.undo)"); assert.deepEqual(b.j(`[Store.rows("items").length, Store.get("decks", "D").box_id, folders("deckbox").length]`), [0, null, 1]);
});
test("The switch starts on for a built deck, off for an idea, and a tap is remembered per deck", () => {
  const { run } = app([], [], []); run(`Store.save("decks", { id: "I", name: "Idea", format: "commander" }); SC.deck = "D"`); assert.equal(run("scanOwn()"), true);
  run(`SC.deck = "I"`); assert.equal(run("scanOwn()"), false); run(`SC.own = { I: true }`); assert.equal(run("scanOwn()"), true); run(`SC.deck = "D"`); assert.equal(run("scanOwn()"), true);
});
const CARDS_ = { Sauron: ["Legendary Creature — Avatar", "UBR"], Gandalf: ["Legendary Creature — Wizard", "W"], Badlands: ["Land", "BR"], Island: ["Basic Land — Island", "U"] };
const deal = (n, { copies = 1 } = {}) => Array.from({ length: Math.ceil(n / copies) }, (_, i) => ["Card " + i, "S-" + i, copies]);
const dress = a => { a.run(`for (const f of ["bracket", "deck_check"]) {}`); for (const f of ["bracket", "deck_check"]) a.run(fs.readFileSync(path.join(JS, f + ".js"), "utf8"));
  a.run(`for (const x of SC.list) { const t = (${JSON.stringify(CARDS_)})[x.c.name]; x.c.typeLine = t ? t[0] : "Instant"; x.c.colorIdentity = t ? t[1] : ""; } SC.deck = "new"; SC.dest = "deck"; var ST = { fresh: new Set(), again: false, cards: new Map() }; snapValue = redraw = closeSheet = toast = () => {}; var tap; sheet = (h, on) => { HTML = h; tap = a => on({ target: { closest: () => ({ dataset: { a } }) } }); return document.body; }; var HTML = "";`); return a; };
test("The format is guessed: 100 is Commander, 60 is Standard, in between it depends on the copies", () => {
  const g = (...s) => dress(app([], [], s)).run("scanFormat(ST)");
  assert.equal(g(...deal(100)), "commander"); assert.equal(g(...deal(60, { copies: 4 })), "standard"); assert.equal(g(...deal(60)), "standard"); assert.equal(g(...deal(97)), "commander");
  assert.equal(g(...deal(56, { copies: 4 })), "standard"); assert.equal(g(...deal(40), ["Island", "A-1", 12]), "commander");
  const a = dress(app([["Opt", "X-1", 4]], [], deal(100))); assert.equal(a.run(`Store.save("decks", { ...Store.get("decks", "D"), format: "modern" }); SC.deck = "D"; scanFormat(ST)`), "modern");       // a deck with cards keeps its format
  assert.equal(a.run(`ST.fmt = "legacy"; scanFormat(ST)`), "legacy");
});
test("A new deck from scans: commander suggested, everything in the collection and the box, and undo takes it all back", () => {
  const a = dress(app([], [], [["Gandalf", "L-1"], ["Sauron", "L-9"], ["Badlands", "3ED-282"], ["Island", "A-1", 97]])), before = a.j("[Store.rows('decks').length, state(), folders('deckbox').length]");
  assert.deepEqual(a.j("scanCmd(new Map(), ST)"), []);                                                // Gandalf's white is in there too: nobody has all the colors
  a.run(`SC.list.find(x => x.c.name === "Gandalf").c.colorIdentity = ""`); assert.deepEqual(a.j("scanCmd(new Map(), ST)"), ["Sauron"]); assert.equal(a.run("scanName(new Map(), ST)"), "Sauron");
  a.run("scanDeckGo(undefined, ST)"); const d = a.j(`Store.get("decks", SC.deck)`); assert.deepEqual([d.name, d.format, d.built], ["Sauron", "commander", true]);
  assert.deepEqual(a.j(`deckCards(SC.deck).map(c => [c.name, c.board, c.qty].join("|")).sort()`), ["Badlands|main|1", "Gandalf|main|1", "Island|main|97", "Sauron|commander|1"]);
  assert.equal(a.run(`Store.rows("items").filter(i => i.folder_id === Store.get("decks", SC.deck).box_id).reduce((t, i) => t + i.qty, 0)`), 100); assert.equal(a.run("SC.list.length"), 0);
  a.run(`tap("undo")`); assert.deepEqual(a.j("[Store.rows('decks').length, state(), folders('deckbox').length]"), before); assert.deepEqual(a.j("[SC.list.length, SC.deck]"), [4, "new"]);
});
test("Picking another commander, or none; a Standard deck has none", () => {
  const s = [["Gandalf", "L-1"], ["Sauron", "L-9"], ["Island", "A-1", 98]], go = (set) => { const a = dress(app([], [], s)); a.run(set + "; scanDeckGo(undefined, ST)"); return a.j(`deckCards(SC.deck).filter(c => c.board === "commander").map(c => c.name)`); };
  assert.deepEqual(go(`ST.cmd = "Gandalf"`), ["Gandalf"]); assert.deepEqual(go(`ST.cmd = ""`), []); assert.deepEqual(go(`ST.cmd = "Sauron"; ST.fmt = "standard"`), []);
});
test("List only: nothing goes in the collection, the deck gets no box, and it can be undone", () => {
  const a = dress(app([["Opt", "X-1", 1]], [], [["Opt", "X-1"]])); a.run(`SC.deck = "D"; SC.own = { D: false }; scanDeckGo(CARDS, ST)`);
  assert.deepEqual([a.j("list()"), a.j("state()")], [["Opt|X-1||2|main"], []]); a.run(`tap("undo")`); assert.deepEqual(a.j("list()"), ["Opt|X-1||1|main"]);
  a.run(`ST.fmt = "modern"; scanDeckGo(CARDS, ST)`); assert.equal(a.run(`Store.get("decks", "D").format`), "modern"); a.run(`tap("undo")`); assert.equal(a.run(`Store.get("decks", "D").format`), "commander");
});
test("Nothing can be added until a deck is chosen and every flagged card is fixed or OK'd", () => {
  const a = dress(app([], [], [["Opt", "X-1", 1, "nonfoil", { sure: false }]])); a.run(`SC.deck = ""`); assert.equal(a.run("scanDeckWait()"), "Choose a deck");
  a.run(`SC.deck = "new"`); assert.equal(a.run("scanDeckWait()"), "Check the cards above"); assert.match(a.run("scanDeckHtml(undefined, ST)"), /Looks right/); a.run("SC.list[0].sure = true"); assert.equal(a.run("scanDeckWait()"), "");
});
test("A session from the Windows app opens the deck sheet, and the app hears when its cards are in the collection", async () => {
  const a = dress(app([], [], [])), { run, j } = a;
  run(`var said = [], opened = 0; window.chrome = { webview: { postMessage: m => said.push(m) } }; scanCommitSheet = () => opened++; toast = () => {}; draw = () => {}; closeViewer = () => {};
    var all = new Map([["L-1", { ...card("Lumra", "L-1"), typeLine: "Legendary Creature", colorIdentity: "G" }], ["F-1", { ...card("Forest", "F-1"), typeLine: "Basic Land", colorIdentity: "G" }]]); Cards.getMany = async ids => new Map(ids.filter(i => all.has(i)).map(i => [i, all.get(i)]));
    var ARG = JSON.stringify({ s: "S1", c: [["L-1", 1, "foil", "Near Mint", 1], ["F-1", 9, "nonfoil", "Lightly Played", 0, { signed: true, signed_by: "Rob" }], ["gone", 1, "nonfoil", "Near Mint", 1]] }); route = { v: "fromscan", arg: ARG };`);
  await run("scanFrom(ARG)");
  assert.deepEqual(j("SC.list.map(x => [x.c.name, x.qty, x.finish, x.condition, x.sure, !!x.signed])"), [["Lumra", 1, "foil", "Near Mint", true, false], ["Forest", 9, "nonfoil", "Lightly Played", false, true]]);
  assert.deepEqual(j("[opened, SC.dest, scanNew(), route.v, scanUnsure().length]"), [1, "deck", true, "scan", 1]);
  run(`ST.name = "Bears"; scanDeckGo(undefined, ST)`);
  assert.deepEqual(j("said"), [{ scans: "S1", added: true }]);
  assert.deepEqual(j(`(d => [d.name, d.built, deckCards(d.id).map(c => [c.name, c.qty])])(Store.rows("decks").find(d => d.name === "Bears"))`), ["Bears", true, [["Lumra", 1], ["Forest", 9]]]);
  assert.equal(j("SC.from"), ""); run(`tap("undo")`); assert.deepEqual(j("[said[1], SC.from, SC.list.length]"), [{ scans: "S1", added: false }, "S1", 2]);
});
test("Scanned cards that aren't added yet are still there after a reload, and gone once they're added", () => {
  const { run, j } = app([], [], [["Opt", "X-1", 2, "foil", { sure: false }]]);
  run(`Sync.user = { id: "u" }; Store.db = {}; SC.back = true; SC.dest = "deck"; SC.deck = "D"; scanKeep(true); var kept = Store.meta.scans; SC.list = []; SC.dest = "collection"; SC.back = false; scanBack()`);
  assert.deepEqual(j("SC.list.map(x => [x.c.id, x.qty, x.finish, x.sure])"), [["X-1", 2, "foil", false]]); assert.equal(j("SC.dest"), "deck");
  assert.equal(j("scanBack(), SC.list.length"), 1);                                      // only once
  run("SC.list = []; scanKeep()"); assert.equal(j("Store.meta.scans"), "");
  run(`Store.meta.scans = "{broken"; SC.back = false; scanBack()`); assert.equal(j("SC.list.length"), 0);
  run(`Store.meta.scans = kept; SC.back = false; SC.list = [{ c: card("New", "N-1"), qty: 1 }]; scanBack()`); assert.equal(j("SC.list.length"), 2);      // scanned while the page was still starting
});
test("Cards from the Windows app: the deck opens after adding, and undo goes back to the scan list; with a camera you stay", () => {
  const at = a => a.j("[route.v, route.arg === SC.deck, history_.map(r => r.v)]"), prep = (a, from, cam) => { a.run(`draw = () => {}; closeViewer = () => {}; redraw = () => {}; SC.from = "${from}"; route = { v: "scan", arg: null }; history_ = [];`); assert.equal(a.run("CANSCAN"), cam); };
  const a = dress(app([], [], [["Opt", "X-1"]])); prep(a, "S1", false); a.run("scanDeckGo(undefined, ST)");
  assert.deepEqual(at(a), ["deck", true, ["decks"]]); assert.doesNotMatch(a.run("HTML"), /Open the deck|Keep scanning/); assert.match(a.run("HTML"), /data-a="undo"/);
  a.run(`tap("undo")`); assert.deepEqual(a.j("[route.v, SC.list.length, SC.from, Store.rows('items').length]"), ["scan", 1, "S1", 0]);
  const b = dress(app([], [], [["Opt", "X-1"]], { camera: true })); prep(b, "", true); b.run("scanDeckGo(undefined, ST)");
  assert.equal(b.run("route.v"), "scan"); assert.match(b.run("HTML"), /Open the deck[^]*Keep scanning/);
});
const PX = { proxy: true };
const marks = `deckCards("D").map(c => [c.name, c.card_id, c.qty, proxOf(c)].join("|")).sort()`;
test("A scan marked as a proxy takes the open spot as a proxy: any printing, never in the collection, and Undo takes it back", () => {
  const { run, j } = app([["Mox", "A-1", 1], ["Badlands", "3ED-282", 1], ["Sol Ring", "C-1", 1]], [["Sol Ring", "C-1", 1, "box"]], [["Mox", "B-2", 1, null, PX], ["Badlands", "3ED-282"], ["Opt", "X-1", 2, null, PX]]);
  const was = [j("list()"), j("state()")];
  assert.deepEqual(j("go_()"), [1, 0, 0]); assert.equal(run("R.prox"), 3);
  assert.deepEqual(j(marks), ["Badlands|3ED-282|1|0", "Mox|A-1|1|1", "Opt|X-1|2|2", "Sol Ring|C-1|1|0"]);
  assert.deepEqual(j("state()"), ["Badlands|3ED-282|nonfoil|1|Sauron", "Sol Ring|C-1|nonfoil|1|Sauron"]); assert.deepEqual(j(`[proxHave("Mox"), proxFree("Mox"), proxHave("Opt")]`), [1, 0, 2]);
  run("scanUndo(R.undo, false)"); assert.deepEqual([j("list()"), j("state()")], was); assert.deepEqual(j(`[proxHave("Mox"), proxHave("Opt")]`), [0, 0]);
});
test("Proxies scanned again change nothing; a real card in the same scan gets the spot first", () => {
  const a = app([["Mox", "A-1", 1]], [], [["Mox", "A-1", 1, null, PX]]); a.run("go_()"); assert.deepEqual(a.j("go_()"), [0, 0, 1]); assert.deepEqual(a.j(marks), ["Mox|A-1|1|1"]);
  const b = app([["Forest", "A-1", 3]], [], [["Forest", "A-1", 2, null, PX], ["Forest", "A-1", 2]]); b.run("go_()"); assert.deepEqual(b.j(marks), ["Forest|A-1|4|2"]); assert.deepEqual(b.j("state()"), ["Forest|A-1|nonfoil|2|Sauron"]);
});
test("Only the deck list: proxies still fill their spots, marked as proxies", () => {
  const { run, j } = app([["Mox", "A-1", 1]], [], [["Mox", "A-1", 1, null, PX], ["Opt", "X-1"]]); run(`R = scanRun("D", scanListPlan(SC.list, "D", CARDS), { own: false })`);
  assert.deepEqual(j(marks), ["Mox|A-1|1|1", "Opt|X-1|1|0"]); assert.deepEqual(j("state()"), []);
});
test("Add to the collection: proxies go to My proxies, the rest to the collection; the wishlist takes both, a trade none", async () => {
  const mk = dest => { const a = app([], [], [["Mox", "A-1", 2, null, PX], ["Opt", "X-1", 3]]); a.run(`var said = ""; go = redraw = snapValue = () => {}; toast = t => { said = t; }; ScanLog.close = () => {}; SC.dest = "${dest}"; SC.folder = null`); return a; };
  const a = mk("collection"); assert.match(a.run("SC.list.length && scanProxSay(scanProxN(), 'collection')"), /2 are proxies. They go to My proxies/); await a.run("scanCommit()");
  assert.deepEqual(a.j("state()"), ["Opt|X-1|nonfoil|3|"]); assert.equal(a.run(`proxFree("Mox")`), 2); assert.match(a.run("said"), /Added 3 cards\. 2 proxies went to My proxies/); assert.equal(a.run("SC.list.length"), 0);
  const w = mk("wishlist"); await w.run("scanCommit()"); assert.deepEqual(w.j("state()"), ["Mox|A-1|nonfoil|2|Wishlist", "Opt|X-1|nonfoil|3|Wishlist"]); assert.equal(w.run(`proxHave("Mox")`), 0);
  const t = mk("trade"); await t.run("scanCommit()"); assert.deepEqual(t.j("SC.list.map(x => x.c.name)"), ["Mox"]); assert.equal(t.run("TR.sides[TR.active].length"), 1);
});
test("The value on the scan page leaves proxies out, and the mark comes along from the Windows app", async () => {
  const { run, j } = app([], [], [["Mox", "A-1", 1, null, PX], ["Opt", "X-1"]]); run("for (const x of SC.list) x.c.prices = { usd: 5 }"); assert.equal(run("scanTotal()"), 5);
  run(`var R0 = { s: "S", c: [["A-1", 1, "nonfoil", "Near Mint", 1, { proxy: true }], ["X-1", 1, "nonfoil", "Near Mint", 1]] }; Cards.getMany = async ids => new Map(ids.map(i => [i, card(i, i)])); go = scanCommitSheet = () => {}; route = { v: "fromscan", arg: JSON.stringify(R0) }`);
  await run("scanFrom(route.arg)"); assert.deepEqual(j("SC.list.map(x => !!x.proxy)"), [true, false]);
});
test("A card in the collection that's really a proxy: one copy moves to My proxies, and stays in its deck as one", () => {
  const { run, j } = app([["Mox", "A-1", 1]], [["Mox", "A-1", 1, "box"], ["Opt", "X-1", 3]], []); run(`var undo; snapValue = redraw = () => {}; toastAct = (t, b, f) => { undo = f; }; proxFromItem(Store.get("items", "i0"))`);
  assert.deepEqual(j("state()"), ["Opt|X-1|nonfoil|3|"]); assert.deepEqual(j(marks), ["Mox|A-1|1|1"]); assert.deepEqual(j(`[proxHave("Mox"), proxFree("Mox")]`), [1, 0]);
  run("undo()"); assert.deepEqual(j("state()"), ["Mox|A-1|nonfoil|1|Sauron", "Opt|X-1|nonfoil|3|"]); assert.deepEqual(j(marks), ["Mox|A-1|1|0"]); assert.equal(run(`proxHave("Mox")`), 0);
  run(`proxFromItem(Store.get("items", "i1"))`); assert.ok(j("state()").includes("Opt|X-1|nonfoil|2|")); assert.equal(run(`proxFree("Opt")`), 1);
});

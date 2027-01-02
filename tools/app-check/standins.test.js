/* Stand-ins: the closest card you own for each card you're missing, without changing the deck list.  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
/** name: [type, cost, mana value, colors, text, rank] */
const C = {
  "Boss": ["Legendary Creature — Human", "{U}{B}{R}", 3, "UBR", "", 900], "Grim Monolith": ["Artifact", "{2}", 2, "", "This artifact doesn't untap during your untap step.\n{T}: Add {C}{C}{C}.\n{4}: Untap this artifact.", 668], "Basalt Monolith": ["Artifact", "{3}", 3, "", "This artifact doesn't untap during your untap step.\n{T}: Add {C}{C}{C}.\n{3}: Untap this artifact.", 800],
  "Mana Vault": ["Artifact", "{1}", 1, "", "This artifact doesn't untap during your untap step.\nAt the beginning of your upkeep, you may pay {4}. If you do, untap this artifact.\nAt the beginning of your draw step, if this artifact is tapped, it deals 1 damage to you.\n{T}: Add {C}{C}{C}.", 155],
  "Thran Dynamo": ["Artifact", "{4}", 4, "", "{T}: Add {C}{C}{C}.", 150], "Mind Stone": ["Artifact", "{2}", 2, "", "{T}: Add {C}.\n{1}, {T}, Sacrifice this artifact: Draw a card.", 40],
  "Wheel of Fortune": ["Sorcery", "{2}{R}", 3, "R", "Each player discards their hand, then draws seven cards.", 580], "Wheel of Misfortune": ["Sorcery", "{2}{R}", 3, "R", "Each player secretly chooses a number 0 or greater, then all players reveal those numbers simultaneously and determine the highest and lowest numbers revealed this way. Wheel of Misfortune deals damage equal to the highest number to each player who chose that number. Each player who didn't choose the lowest number discards their hand, then draws seven cards.", 700],
  "Naktamun Lorespinner // Wheel of Fortune": ["Creature — Jackal Wizard // Sorcery", "{2}{R} // {2}{R}", 3, "R", "At the beginning of your upkeep, if a player has one or fewer cards in hand, this creature becomes prepared. (While it's prepared, you may cast a copy of its spell. Doing so unprepares it.)\n//\nEach player discards their hand, then draws seven cards.", 3000],
  "Divination": ["Sorcery", "{2}{U}", 3, "U", "Draw two cards.", 6000], "Counterspell": ["Instant", "{U}{U}", 2, "U", "Counter target spell.", 20], "Fierce Guardianship": ["Instant", "{2}{U}", 3, "U", "If you control a commander, you may cast this spell without paying its mana cost.\nCounter target noncreature spell.", 84],
  "Hydroblast": ["Instant", "{U}", 1, "U", "Choose one —\n• Counter target spell if it's red.\n• Destroy target permanent if it's red.", 2000], "Pyroblast": ["Instant", "{R}", 1, "R", "Choose one —\n• Counter target spell if it's blue.\n• Destroy target permanent if it's blue.", 480], "Jace's Defeat": ["Instant", "{1}{U}", 2, "U", "Counter target blue spell. If it was a Jace planeswalker spell, scry 2.", 9000],
  "Badlands": ["Land — Swamp Mountain", "", 0, "BR", "({T}: Add {B} or {R}.)", 365], "Sulfurous Springs": ["Land", "", 0, "BR", "{T}: Add {C}.\n{T}: Add {B} or {R}. This land deals 1 damage to you.", 300], "Dimir Guildgate": ["Land — Gate", "", 0, "UB", "This land enters tapped.\n{T}: Add {U} or {B}.", 900],
  "Llanowar Elves": ["Creature — Elf Druid", "{G}", 1, "G", "{T}: Add {G}.", 30], "Lotus Petal": ["Artifact", "{0}", 0, "", "{T}, Sacrifice this artifact: Add one mana of any color.", 117], "Chromatic Sphere": ["Artifact", "{1}", 1, "", "{1}, {T}, Sacrifice this artifact: Add one mana of any color. Draw a card.", 3000],
  "Tainted Pact": ["Instant", "{1}{B}", 2, "B", "Exile the top card of your library. You may put that card into your hand unless it has the same name as another card exiled this way. Repeat this process until you put a card into your hand or you exile two cards with the same name, whichever comes first.", 916],
};
/** deck and items: [name, where (folder id), qty]; the deck is Boss plus the names. */
function app(deck, items) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true }), ls = new Map();
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v) }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "deck_add", "deck_build", "bracket", "power", "deck_check", "cardpop", "deck_print", "synergy", "playstyles", "deckgoals", "finetune", "winplan", "swaps", "standins", "comboplan", "views_extra"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx), j = code => { const x = run(code); return x === undefined ? x : JSON.parse(JSON.stringify(x)); };
  Object.assign(ctx, { DECK: [["Boss", "commander"], ...deck.map(n => [n, "main"])], ITEMS: items, ALL: Object.entries(C).map(([name, [typeLine, manaCost, manaValue, colorIdentity, oracleText, edhrecRank]]) => ({ id: name, name, typeLine, manaCost, manaValue, colorIdentity, colors: colorIdentity, oracleText, edhrecRank, legal: ["commander"], finishes: ["nonfoil"], prices: { usd: 2 }, setCode: "TST", number: "1" })) });
  run(`Sync.soon = () => {}; Store._put = () => {}; redraw = redrawBehind = draw = () => {}; var SAID = []; toast = t => SAID.push(t); var UNDO; toastAct = (t, l, f) => { SAID.push(t); UNDO = f; }; swCombos = async () => null; Cards.keeps = () => false;
    var BYID = new Map(ALL.map(c => [c.id, c])); Cards.getMany = async ids => new Map(ids.map(i => [i, BYID.get(i)]).filter(x => x[1])); DV.cards = BYID; DV.id = "D";
    for (const [id, name, kind] of [["obox", "Other", "deckbox"], ["bin", "Red binder", "binder"], ["wish", "Wishlist", "wishlist"]]) Store.save("folders", { id, name, kind });
    Store.save("decks", { id: "D", name: "Mine", format: "commander" }); Store.save("decks", { id: "O", name: "Other", format: "commander", box_id: "obox", built: true });
    DECK.forEach(([name, board], i) => Store.save("deck_cards", { id: "r" + i, deck_id: "D", card_id: name, name, qty: 1, board, type_line: BYID.get(name).typeLine }));
    ITEMS.forEach(([name, folder_id, qty], i) => Store.save("items", { id: "i" + i, card_id: name, name, set_code: "TST", number: "1", qty: qty || 1, finish: "nonfoil", condition: "Near Mint", folder_id: folder_id || null, colors: BYID.get(name).colors, type_line: BYID.get(name).typeLine }));
    var d = () => Store.get("decks", "D"), cs = () => deckCards("D"), line = n => cs().find(c => c.name === n), go_ = () => siTab(d(), cs()), wait = async () => { go_(); while (SI.busy) await new Promise(r => setTimeout(r, 5)); return go_(); };
    var picks = () => Object.fromEntries(SI.lines.map(l => [l.c.name, siNow(l)?.p.r.cd.name || null])), where = () => Store.rows("items").map(i => i.name + "@" + (i.folder_id ? folderName(i.folder_id) : "")).sort(), list = () => cs().map(c => c.name + c.qty + c.card_id).sort();`);
  return { run, j, picks: async () => { await run("wait()"); assert.equal(run("SI.err"), ""); return j("picks()"); } };
}

test("Eric's examples: Grim Monolith gets Basalt Monolith, Wheel of Fortune gets another wheel", async () => {
  const a = app(["Grim Monolith", "Mana Vault", "Wheel of Fortune"], [["Basalt Monolith"], ["Thran Dynamo"], ["Mind Stone"], ["Divination"], ["Wheel of Misfortune"]]);
  assert.deepEqual(await a.picks(), { "Grim Monolith": "Basalt Monolith", "Mana Vault": "Thran Dynamo", "Wheel of Fortune": "Wheel of Misfortune" });
  const b = app(["Wheel of Fortune"], [["Divination"], ["Naktamun Lorespinner // Wheel of Fortune"], ["Mind Stone"]]); assert.equal((await b.picks())["Wheel of Fortune"], "Naktamun Lorespinner // Wheel of Fortune");
});
test("What a card really does counts: no red hate for blue hate, no off-color cards, an untapped land of the right colors", async () => {
  const a = app(["Pyroblast", "Badlands", "Fierce Guardianship", "Lotus Petal"], [["Hydroblast"], ["Jace's Defeat"], ["Dimir Guildgate"], ["Sulfurous Springs"], ["Counterspell"], ["Llanowar Elves"], ["Chromatic Sphere"]]), p = await a.picks();
  assert.equal(p.Pyroblast, "Jace's Defeat"); assert.equal(p.Badlands, "Sulfurous Springs"); assert.equal(p["Fierce Guardianship"], "Counterspell"); assert.ok(!Object.values(p).includes("Llanowar Elves"));
  assert.deepEqual(a.j(`siRead(BYID.get("Chromatic Sphere")).do.map(x => x.id)`).filter(x => x === "ritual" || x === "rock"), []);
});
test("Copies in other decks and on the wishlist stay out, unless you let other decks help", async () => {
  const a = app(["Grim Monolith", "Counterspell"], [["Basalt Monolith", "obox"], ["Thran Dynamo", "wish"], ["Mind Stone"], ["Counterspell", "obox"]]), p = await a.picks();
  assert.equal(p["Grim Monolith"], "Mind Stone"); assert.ok("Counterspell" in p);                    // yours is in another deck
  a.run(`lsSet("standOthers", "1")`); assert.deepEqual(await a.picks(), { "Grim Monolith": "Basalt Monolith" });
});
test("Each card stands in once, and nothing close says so", async () => {
  const a = app(["Grim Monolith", "Mana Vault", "Tainted Pact"], [["Basalt Monolith"], ["Counterspell"]]), p = Object.values(await a.picks()).filter(Boolean);
  assert.equal(new Set(p).size, p.length); assert.equal(a.run(`siGrade(SI.lines.find(l => l.c.name === "Tainted Pact").r, siNow(SI.lines.find(l => l.c.name === "Tainted Pact")) || { s: 0 })`), "loose");
});
test("Using stand-ins never changes the deck list; undo, and the list as it's built", async () => {
  const a = app(["Grim Monolith", "Wheel of Fortune", "Mind Stone"], [["Boss"], ["Basalt Monolith"], ["Wheel of Misfortune"], ["Mind Stone"]]), was = a.j("list()"); await a.picks();
  a.run("siAll()"); assert.deepEqual(a.j("list()"), was); assert.equal(a.run(`siOf(d(), line("Grim Monolith")).name`), "Basalt Monolith");
  assert.equal(a.run("siList(d())"), "Commander\n1 Boss\n\n1 Basalt Monolith\n1 Wheel of Misfortune\n1 Mind Stone"); assert.match(a.run(`siChip(d(), line("Grim Monolith"))`), /Basalt Monolith for now/); assert.match(a.run("go_()"), /Standing in/);
  a.run("UNDO()"); assert.equal(a.run(`siOf(d(), line("Grim Monolith"))`), null);
});
test("Building the deck puts stand-ins in its box and doesn't add cards you don't have; the real card swaps back in", async () => {
  const a = app(["Grim Monolith", "Mind Stone"], [["Boss"], ["Basalt Monolith", "bin"], ["Mind Stone"]]); await a.picks(); a.run("siAll()"); const was = a.j("where()");
  a.run(`var L = buildLines("D", BYID), P = buildPlan(L, "match"), R = buildRun("D", L, P)`);
  assert.deepEqual(a.j("where()"), ["Basalt Monolith@Mine", "Boss@Mine", "Mind Stone@Mine"]); assert.deepEqual(a.j("[R.added, R.stand, R.none]"), [0, 1, 1]);
  a.run("buildUndo(R.undo)"); assert.deepEqual(a.j("where()"), was); assert.equal(a.run(`line("Grim Monolith").standin.name`), "Basalt Monolith");
  a.run(`L = buildLines("D", BYID); P = buildPlan(L, "match"); R = buildRun("D", L, P); Store.save("items", { id: "new", card_id: "Grim Monolith", name: "Grim Monolith", qty: 1, finish: "nonfoil", folder_id: null })`);
  assert.equal(a.run(`siReady(d(), line("Grim Monolith"))`), true); await a.picks(); assert.match(a.run("go_()"), /Swap back/);
  a.run(`siBack(line("Grim Monolith").id)`); assert.deepEqual(a.j("where()"), ["Basalt Monolith@Red binder", "Boss@Mine", "Grim Monolith@Mine", "Mind Stone@Mine"]); assert.equal(a.run(`line("Grim Monolith").standin`), null);
  a.run("UNDO()"); assert.ok(a.j("where()").includes("Basalt Monolith@Mine")); assert.equal(a.run(`line("Grim Monolith").standin.name`), "Basalt Monolith");
});
test("Another card, pick my own and remove", async () => {
  const a = app(["Grim Monolith"], [["Basalt Monolith"], ["Thran Dynamo"], ["Mind Stone"]]); await a.picks(); const id = a.run(`line("Grim Monolith").id`);
  a.run(`siNext("${id}")`); assert.equal(a.j("picks()")["Grim Monolith"], "Thran Dynamo"); a.run(`siUse("${id}"); siNext("${id}")`); assert.equal(a.run(`line("Grim Monolith").standin.name`), "Mind Stone");
  a.run(`siDrop("${id}")`); assert.equal(a.run(`line("Grim Monolith").standin`), null);
});
test("A proxy in the line needs no stand-in, and a spare proxy is offered first", async () => {
  const a = app(["Grim Monolith", "Mana Vault"], [["Basalt Monolith"], ["Thran Dynamo"]]); a.run(`Store.save("deck_cards", { ...line("Mana Vault"), proxies: 1 }); proxFree = n => n === "Grim Monolith" ? 1 : 0; proxUse = (id, n) => Store.save("deck_cards", { ...Store.get("deck_cards", id), proxies: n })`);
  assert.deepEqual(Object.keys(await a.picks()), ["Grim Monolith"]); assert.match(a.run("go_()"), /Use my proxy/); a.run("siAll()"); assert.equal(a.run(`line("Grim Monolith").standin || null`), null);
  a.run(`siProxy(line("Grim Monolith").id)`); assert.equal(a.run(`siNeed(d(), line("Grim Monolith"))`), 0);
});

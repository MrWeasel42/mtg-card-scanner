/* Suggest: what the deck is about (app/js/deckgoals.js): reading a deck built on many copies of a card, the user's main /
   sub picks, and the plain-words box. Made-up deck around the real Nazgûl, no network:  node --test tools/app-check/deckgoals.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app(nazgul = 9, deck = null) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ls = new Map(), ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v) }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "bracket", "power", "deck_check", "cardpop", "deck_print", "synergy", "playstyles", "deckgoals", "finetune", "winplan", "swaps", "comboplan", "views_extra"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx), json = code => JSON.parse(run(`JSON.stringify(${code})`));
  run(`redraw = draw = redrawBehind = toast = () => {}; Sync.soon = () => {}; Store._put = () => {}; goalTypes = async () => ["Goblin", "Elf", "Wall"];`);
  let n = 0; const card = (name, typeLine, manaValue, oracleText, more = {}) => ({ id: "c" + n++, name, typeLine, manaValue, oracleText, edhrecRank: 3000, colors: "B", colorIdentity: "B", legal: ["commander"], prices: { usd: 1 }, manaCost: "", power: "2", toughness: "2", ...more });
  const naz = card("Nazgûl", "Creature — Wraith Knight", 3, "Deathtouch\nWhen this creature enters, the Ring tempts you.\nWhenever the Ring tempts you, put a +1/+1 counter on each Wraith you control.\nA deck can have up to nine cards named Nazgûl.");
  const rows = [[card("Sauron, the Dark Lord", "Legendary Creature — Avatar Horror", 6, "Whenever the Ring tempts you, you may discard your hand. If you do, draw four cards."), 1, "commander"],
    ...Array.from({ length: nazgul }, () => [naz, 1, "main"]),                                                   // nine printings = nine lines of one
    ...[0, 1, 2, 3].map(k => [card(`Biter ${k}`, "Creature — Snake", 2, "Deathtouch"), 1, "main"]), [card("Arena", "Enchantment", 3, "Whenever a creature you control enters, it fights target creature."), 1, "main"],
    ...[0, 1, 2].map(k => [card(`Errand ${k}`, "Sorcery", 2, "Destroy target creature. The Ring tempts you."), 1, "main"]), [card("Wonder", "Creature — Incarnation", 4, "Flying"), 1, "main"],
    [card("Lord of the Nazgûl", "Legendary Creature — Wraith Noble", 5, "Flying\nWraiths you control have protection from Ring-bearers."), 1, "main"], [card("Swamp", "Basic Land — Swamp", 0, ""), 36, "main"]];
  if (deck) rows.splice(0, rows.length, ...deck(card));
  ctx.ROWS = rows.map(([c, qty, board], i) => ({ id: "r" + i, deck_id: "D", card_id: c.id, name: c.name, qty, board, type_line: c.typeLine, _c: c }));
  run(`Store.data.decks.set("D", { id: "D", name: "Test", format: "commander" }); DV = { ...DV, id: "D", cards: new Map(ROWS.map(r => [r.card_id, r._c])) }; for (const r of ROWS) Store.data.deck_cards.set(r.id, r); Store.ver++;`);
  const say = text => { ctx.T = text; const o = json(`goalSay(T, goalRead(), { types: ["Goblin", "Elf", "Wall"], seen: ["Chandra's Ignition"] })`); return { ...o, set: Object.fromEntries(o.set) }; };
  const picks = () => json(`(P => ({ main: P.main.map(e => e.th.id), sub: P.sub.map(e => e.th.id), auto: P.auto }))(goalPicks(goalRead()))`);
  const tell = async text => { ctx.T = text; run("GOAL.draft = T"); await run("goalTell()"); return json("GOAL.got"); };
  return { run, json, say, picks, tell, ctx };
}

test("nine Nazgûl: the deck reads as Wraiths with +1/+1 counters and the Ring, not deathtouch", () => {
  const { picks, json } = app(); assert.deepEqual(picks(), { main: ["type:Wraith", "p1"], sub: ["ring"], auto: true });
  assert.equal(json("goalRead().focus.name"), "Nazgûl");
});
test("one Nazgûl is just a card: no focus, no Wraith theme", () => {
  const { json, picks } = app(1); assert.equal(json("goalRead().focus || null"), null); assert.ok(!picks().main.includes("type:Wraith"));
});
test("Eric's own words", () => {
  const { say } = app();
  const a = say("maybe theres 2 main themes like wraiths with +1/+1 counters is the whole point because of the nazgul.").set; assert.equal(a["type:Wraith"], "main"); assert.equal(a.p1, "main");
  const b = say("this deck has 9 nazgul in it. the nazgul are probably going to be the focus here in some way. yes, theres a lot of deathtouch but thats coincidental.").set; assert.deepEqual(b, { "card:Nazgûl": "main", dt: "off" });
});
test("roles, refusals, problems and price in plain words", () => {
  const { say } = app(), set = (t, want) => assert.deepEqual(say(t).set, want, t), fix = (t, want) => assert.deepEqual(say(t).fix, want, t);
  set("Not deathtouch. The main theme is Wraiths. The sub theme is the Ring.", { dt: "off", "type:Wraith": "main", ring: "sub" });
  set("wraiths, +1/+1 counters and the ring are the main themes, tokens is a sub theme", { "type:Wraith": "main", p1: "main", ring: "main", tok: "sub" });
  set("deathtouch is not my top priority, wraiths are", { dt: "sub", "type:Wraith": "main" });
  set("Nazgul are the focus, with wraiths and +1/+1 counters", { "card:Nazgûl": "main", "type:Wraith": "main", p1: "main" });
  set("I want wraiths instead of deathtouch", { "type:Wraith": "want", dt: "off" });
  set("make lifegain a sub theme and drop tokens", { life: "sub", tok: "off" });
  set("goblins main, not wraiths", { "type:Goblin": "main", "type:Wraith": "off" });
  set("I wonder if this is any good", {});                                                                        // the card Wonder isn't meant
  fix("I run out of cards", ["draw"]); fix("my nazgul keep dying and I can't close out games", ["protect", "finish"]); fix("its too slow and i keep getting blocked", ["ramp", "evade"]);
  fix("too many expensive cards in my hand", ["curve"]); fix("I have plenty of card draw", []);
  assert.equal(say("nothing over $5").price, 5); assert.deepEqual(say("stop suggesting Chandra's Ignition").skip, ["Chandra's Ignition"]);
  assert.deepEqual(say("I love the flavor of this deck").missed, ["I love the flavor of this deck"]);
});
test("telling it saves with the deck; the first main theme named replaces the app's guess", async () => {
  const { tell, picks, json, run } = app(), got = await tell("The main theme is Nazgul. Deathtouch is coincidental. I run out of cards.");
  assert.deepEqual(got.missed, []); assert.equal(got.lines.length, 3); assert.deepEqual(picks(), { main: ["card:Nazgûl"], sub: ["ring"], auto: false });
  assert.deepEqual(json(`Store.get("decks", "D").goals.off`), ["dt"]); assert.deepEqual(json(`Store.get("decks", "D").goals.fix`), ["draw"]);
  await tell("I run out of cards"); assert.deepEqual(picks().main, ["card:Nazgûl"]);
  run("goalReset()"); assert.equal(picks().auto, true);
});
test("a problem on its own doesn't freeze the app's reading of the themes", async () => {
  const { tell, picks } = app(); await tell("its too slow"); assert.equal(picks().auto, true);
});
test("three main and three sub themes at most", () => {
  const { run, picks } = app(); run(`for (const id of ["ring", "tok", "sac"]) goalSet(id, "main")`); assert.deepEqual(picks().main, ["type:Wraith", "p1", "ring"]);
  run(`goalSet("p1", "sub")`); run(`goalSet("p1", null)`); assert.deepEqual(picks(), { main: ["type:Wraith", "ring"], sub: [], auto: false });
});
test("Fine tune ranks what feeds the picks above the rest, and the focus card is never a cut", () => {
  const { run, json } = app(); run(`goalSet("dt", "off")`);
  const pri = json(`ftRead(goalRead()).list.map(I => [I.key, I.pri])`); assert.equal(pri.find(x => x[0] === "typal|Wraith")[1], 2);
  const cuts = json(`(() => { const cs = deckCards("D"), d = Store.get("decks", "D"), R = deckRead(cs), F = ftRead(R), G = { p: 4, tags: [] }; return swPlan({ R, F, G, BAL: ftBalance(d, cs, G, 2), pool: [], target: 10, combo: new Set(), kept: new Set() }).deck.filter(x => x.safe).map(x => x.name); })()`);
  assert.ok(cuts.includes("Nazgûl"));
});
test("every theme in the Add list can be picked and shown, found in the deck or not", async () => {
  const { run, json, picks, tell } = app(), ids = json("[...THEMES, ...ASK_THEMES].map(t => t.id)");
  for (const id of [...ids, "type:Goblin", "card:Lord of the Nazgûl"]) { run("goalReset()"); run(`goalSet(${JSON.stringify(id)}, "sub")`); assert.ok(picks().sub.includes(id), id);
    assert.ok(run(`goalCard(Store.get("decks", "D"), goalRead())`).length > 100); assert.ok(json(`deckPlan(goalRead(), goalPicks(goalRead())).lines`).length > 4); assert.ok(json(`goalQs(goalPicks(goalRead()))`).length); run("ftRead(goalRead())"); }
  run("goalReset()"); assert.deepEqual((await tell("mill is the main theme")).lines, ["Main theme: Mill"]); assert.deepEqual(picks().main, ["mill"]);
});
test("every theme sits in exactly one section of the picker, and every section only names real themes", () => {
  const { json } = app(), ids = json("[...THEMES, ...ASK_THEMES].map(t => t.id)"), placed = json("THEME_GROUPS.flatMap(g => g[1])");
  assert.equal(new Set(ids).size, ids.length); assert.deepEqual([...placed].sort(), [...ids].sort());
});
test("the picker shows the big playstyles up front, takes their other names, and typal asks for a creature type", () => {
  const { run, json, picks, ctx } = app();
  let html = ""; const list = { set innerHTML(v) { html = v; }, get innerHTML() { return html; } }, input = { value: "", focus() {}, addEventListener(_, f) { this.type = v => { this.value = v; f(); }; } }; let click;
  ctx.fakeSheet = (h, onclick) => { html = h; click = d => onclick({ target: { closest: s => (s === "[data-typal]" ? d.typal : d.id) != null ? { dataset: d } : null } }); return { querySelector: s => s === "#goall" ? list : s === "#goalq" ? input : null }; };
  run("sheet = fakeSheet; closeSheet = () => {}; goalAdd('main')");
  for (const x of ["Voltron", "Typal / tribal", "Landfall", "Stax", "Group hug", "Storm", "Extra turns", "Vehicles", "Treasure", "Mill"]) assert.ok(html.includes(x), x);
  for (const [q, id] of [["aristocrats", "sac"], ["stompy", "big"], ["superfriends", "walkers"], ["spellslinger", "spell"], ["commander damage", "voltron"], ["blink", "etb"]]) { input.type(q); assert.ok(html.includes(`data-id="${id}"`), q); }
  input.type("tribal"); assert.ok(html.includes("data-typal")); click({ typal: "1" }); assert.ok(html.includes("type:Knight")); input.type("snak"); assert.ok(html.includes("type:Snake") && !html.includes("type:Knight"));
  run('goalSet("p1", null)'); click({ id: "voltron" }); assert.ok(picks().main.includes("voltron"));
});
test("playstyles in plain words", () => {
  const { say } = app();
  for (const [t, id] of [["voltron is the main theme", "voltron"], ["the main theme is group hug", "hug"], ["main theme is stax", "stax"], ["focus on storm", "storm"], ["mainly treasure", "treasure"], ["the main theme is extra turns", "turns"], ["the point of the deck is vehicles", "vehicles"], ["the main theme is equipment", "eq"], ["the main theme is self mill", "gyard"], ["mill is the main theme", "mill"]]) assert.equal(say(t).set[id], "main", t);
  assert.equal(say("I lose control of the board").set.control, undefined);
});
test("a picked playstyle the deck doesn't have yet brings in the cards that start it", () => {
  const { run, json } = app(); run('goalSet("voltron", "main")');
  const s = json(`(P => [{ typeLine: "Artifact — Equipment", oracleText: "Equipped creature gets +2/+2 and has trample.\\nEquip {2}" }, { typeLine: "Sorcery", oracleText: "Draw a card." }].map(c => goalFit(P, cardT({ name: "X", ...c }), c)))(goalPicks(goalRead()))`);
  assert.ok(s[0].seed > 0.5 && s[0].s > 1); assert.equal(s[1].seed, 0); assert.equal(run("winPlan(goalRead()).how"), "combat damage");
});

/* ---------- plain talk: nobody has to say "main" or "sub" ---------- */
const ELUGE = card => [[card("Eluge, the Shoreless Sea", "Legendary Creature — Elemental Fish", 4, "Eluge's power and toughness are each equal to the number of Islands you control.\nWhenever Eluge enters or attacks, put a flood counter on target land. It's an Island in addition to its other types for as long as it has a flood counter on it.\nThe first instant or sorcery spell you cast each turn costs {U} (or {1}) less to cast for each land you control with a flood counter on it."), 1, "commander"],
  [card("Laboratory Maniac", "Creature — Human Wizard", 3, "If you would draw a card while your library has no cards in it, you win the game instead."), 1, "main"], [card("Omniscience", "Enchantment", 10, "You may cast spells from your hand without paying their mana costs."), 1, "main"],
  ...[...Array(10).keys()].map(k => [card(`Nope ${k}`, "Instant", 3, "Counter target spell."), 1, "main"]), ...[...Array(8).keys()].map(k => [card(`Study ${k}`, "Sorcery", 5, "Draw three cards."), 1, "main"]),
  [card("Whale", "Creature — Whale", 7, "Flying"), 1, "main"], [card("Runes", "Creature — Giant Wizard", 5, "Whenever you cast an instant or sorcery spell, draw a card."), 1, "main"], [card("Island", "Basic Land — Island", 0, ""), 35, "main"]];
const told = async (a, text) => { const got = await a.tell(text), G = a.json(`Store.get("decks", "D").goals`); return { got, main: (G.main || []).slice().sort(), sub: (G.sub || []).slice().sort(), off: G.off || [], fix: G.fix || [], G }; };
test("Eric's two descriptions of Eluge: how it wins, what gets it there, and the other way to win", async () => {
  const a = await told(app(9, ELUGE), "The idea is to have eluge discount high CMC spells to control the game and wing with laboratory maniac or swing out with enough creatures during combat.");
  assert.deepEqual(a.main, ["altwin", "bigspell", "control"]); assert.deepEqual(a.sub, ["card:Eluge, the Shoreless Sea", "combat"]); assert.deepEqual(a.got.missed, []);
  const b = await told(app(9, ELUGE), "It's supposed to be a control deck (lots of counter spells) and then a lot of card draw so I can continue to find control pieces, and eventually lab man win with an empty deck. Or I can have eluge be big enough to swing for lethal commander damage in a couple turns");
  assert.deepEqual(b.main, ["altwin", "control", "counter"]); assert.ok(b.sub.includes("draw") && b.sub.includes("voltron")); assert.deepEqual(b.got.missed, []);
});
test("plain talk gets a best guess, with the words it came from", async () => {
  for (const [text, main, sub = [], off = [], fix = []] of [
    ["its a control deck but it runs out of cards and people keep killing eluge", ["control"], [], [], ["draw", "protect"]],
    ["no infinite combos please, I just like drawing cards and saying no", [], [], ["combo"]],
    ["the lab man win is just a backup, mostly im beating face with a giant fish", ["combat"], ["altwin", "card:Eluge, the Shoreless Sea"]],
    ["hold up counters til late game then win with lab man", ["altwin", "counter"]], ["I just want to cast omniscience", ["card:Omniscience"]], ["take extra turns. tokens arent important", ["turns"], [], ["tok"]]]) {
    const r = await told(app(9, ELUGE), text); for (const id of main) assert.ok(r.main.includes(id), `${text} → main ${r.main}`); for (const id of sub) assert.ok(r.sub.includes(id), `${text} → sub ${r.sub}`); assert.deepEqual(r.off, off, text); assert.deepEqual([...r.fix].sort(), fix, text); }
  const r = await told(app(), "swing nazguls with a bunch of +1/+1 counters on them and kill with combat damage. theres enough wraiths"); assert.deepEqual(r.main, ["card:Nazgûl", "combat", "p1"]); assert.ok(!r.sub.includes("type:Wraith"));
  assert.ok(r.got.read.every(x => x.guess && x.why));
});
test("the text stays, an edited text is read afresh, and hand-made picks survive it", async () => {
  const a = app(9, ELUGE); await told(a, "win with lab man. I run out of cards"); assert.equal(a.run("GOAL.draft"), "win with lab man. I run out of cards");
  let r = await told(a, "win by attacking"); assert.deepEqual(r.main, ["combat"]); assert.deepEqual(r.fix, []);
  a.run('goalSet("turns", "sub")'); r = await told(a, "win with lab man"); assert.deepEqual(r.main, ["altwin"]); assert.ok(r.sub.includes("turns"));
  a.run('GOAL.deck = null; goalCard(Store.get("decks", "D"), goalRead())'); assert.equal(a.run("GOAL.draft"), "win with lab man");
  const html = a.run(`GOAL.got = null; GOAL.draft = "win with lab man"; "x"`) && (await a.tell("win with lab man"), a.run('goalCard(Store.get("decks", "D"), goalRead())')); assert.ok(html.includes("gotrow") && html.includes("win with lab man</textarea>") && html.includes("Tap one to change it"));
  await a.tell(""); assert.deepEqual(a.json('Store.get("decks", "D").goals'), { sub: ["turns"] });
});

/* Power, salt and combos: a deck full of interchangeable combo pieces scores high even at Bracket 3, one stray combo in a
   casual deck changes nothing, and Lumra's land loops are read from the cards.
   Made-up lists around real card text, no network:  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const read = f => fs.readFileSync(path.join(__dirname, "../..", f), "utf8").replace(/^"use strict";/m, "");
let n = 0;
const card = (name, typeLine, manaValue, oracleText) => ({ id: "c" + n++, name, typeLine, manaValue, oracleText });
const LUMRA = () => card("Lumra, Bellow of the Woods", "Legendary Creature — Elemental Bear", 6, "Reach, vigilance\nLumra's power and toughness are each equal to the number of lands you control.\nWhen Lumra enters, mill four cards. Then return all land cards from your graveyard to the battlefield tapped.");
const SANCTUM = () => card("Sanctum of Eternity", "Land", 0, "{T}: Add {C}.\n{2}, {T}: Return target commander you own from the battlefield to your hand. Activate only during your turn.");
const BEACON = () => card("Command Beacon", "Land", 0, "{T}: Add {C}.\n{T}, Sacrifice this land: Put your commander into your hand from the command zone.");
const ORB = () => card("Zuran Orb", "Artifact", 0, "Sacrifice a land: You gain 2 life.");
const KEEPER = () => card("Sylvan Safekeeper", "Creature — Human Wizard", 1, "Sacrifice a land: Target creature you control gains shroud until end of turn. (It can't be the target of spells or abilities.)");
const AMULET = () => card("Amulet of Vigor", "Artifact", 1, "Whenever a permanent you control enters tapped, untap it.");
const TILLER = () => card("Tiller Engine", "Artifact Creature — Construct", 2, "Whenever a land you control enters tapped, choose one —\n• Untap that land.\n• Tap target nonland permanent an opponent controls.");
const COBRA = () => card("Lotus Cobra", "Creature — Snake", 2, "Landfall — Whenever a land you control enters, add one mana of any color.");
const NANTUKO = () => card("Springheart Nantuko", "Enchantment Creature — Insect Monk", 2, "Bestow {1}{G}\nEnchanted creature gets +1/+1.\nLandfall — Whenever a land you control enters, you may pay {1}{G} if this permanent is attached to a creature you control. If you do, create a token that's a copy of that creature. If you didn't create a token this way, create a 1/1 green Insect creature token.");
const DESERT = () => card("Sunscorched Desert", "Land — Desert", 0, "When this land enters, it deals 1 damage to target player or planeswalker.\n{T}: Add {C}.");
const MARKET = () => card("High Market", "Land", 0, "{T}: Add {C}.\n{T}, Sacrifice a creature: You gain 1 life.");
const CROP = () => card("Crop Rotation", "Instant", 1, "As an additional cost to cast this spell, sacrifice a land.\nSearch your library for a land card, put that card onto the battlefield, then shuffle.");
const SPIDER = () => card("Spitting Spider", "Creature — Spider", 5, "Reach (This creature can block creatures with flying.)\nSacrifice a land: This creature deals 1 damage to each creature with flying.");
const SPELUNK = k => card(`Spelunking ${k}`, "Enchantment", 3, "Lands you control enter untapped.");
const bear = k => card(`Bear ${k}`, "Creature — Bear", 3, "");

function look(commander, extra, combos = []) {
  const ctx = vm.createContext({ console, setTimeout, localStorage: { getItem: () => null, setItem() {} } });
  vm.runInContext(read("tools/finetune-check/pre.js") + ["bracket", "power", "synergy", "playstyles", "deckgoals", "finetune", "winplan", "swaps", "comboplan"].map(f => read(`app/js/${f}.js`)).join("\n"), ctx);
  const main = [...extra]; while (main.length < 63) main.push(bear(main.length));
  ctx.CARDS = [[commander, 1, "commander"], ...main.map(c => [c, 1, "main"]), [card("Forest", "Basic Land — Forest", 0, "({T}: Add {G}.)"), 36, "main"]];
  ctx.COMBOS = combos;
  return JSON.parse(vm.runInContext(`SALT.map = {}; var d = { id: "D" }, cs = CARDS.map(([c, q, b]) => { DV.cards.set(c.id, c); return { name: c.name, card_id: c.id, qty: q, board: b }; });
    BK.cache.D = { sig: deckSig(cs), cards: [], combos: COMBOS };
    var P = deckPower(d, cs); JSON.stringify({ P, own: P.odds.own, plan: comboPlan(d, cs), ways: winWays(deckRead(cs), comboPlan(d, cs)).map(w => w.k), plays: deckPlan(deckRead(cs), goalPicks(deckRead(cs)), comboPlan(d, cs)).lines.find(l => l.k === "Wins by").v, html: powerCard(d, cs) + cpCard(d, cs) })`, ctx));
}
const combo = (cards, results) => ({ id: "x", cards, needs: [], results, twoCard: false, arguablyTwoCard: false, speed: null, salt: null });

test("Lumra, Sanctum, Zuran Orb, Amulet: an infinite loop, and Sunscorched Desert makes it a kill", () => {
  const a = look(LUMRA(), [SANCTUM(), ORB(), AMULET()]);
  assert.equal(a.own.length, 1); assert.equal(a.own[0].hard, false); assert.match(a.own[0].results.join(), /Infinite mana/);
  const b = look(LUMRA(), [SANCTUM(), ORB(), AMULET(), DESERT()]);
  assert.equal(b.own[0].hard, true); assert.match(b.own[0].results[0], /Infinite damage with Sunscorched Desert/);
  assert.match(b.html, /Lumra \+ Sanctum of Eternity \+ Zuran Orb \+ Amulet of Vigor/);
});
test("A loop with a piece missing isn't a loop", () => {
  for (const x of [[SANCTUM(), ORB()], [SANCTUM(), AMULET()], [ORB(), AMULET(), DESERT()], [BEACON(), ORB(), AMULET()], [SANCTUM(), ORB(), COBRA()]]) assert.equal(look(LUMRA(), x).own.length, 0);
  assert.equal(look(bear("boss"), [LUMRA(), SANCTUM(), ORB(), AMULET()]).own.length, 0, "Sanctum only picks up a commander");
});
test("Safekeeper's shroud stops Sanctum, but works with Command Beacon and Springheart Nantuko", () => {
  assert.equal(look(LUMRA(), [SANCTUM(), KEEPER(), AMULET()]).own.length, 0);
  assert.equal(look(LUMRA(), [BEACON(), MARKET(), KEEPER(), AMULET()]).own.length, 1);
  assert.equal(look(LUMRA(), [NANTUKO(), KEEPER(), COBRA()]).own.length, 1);
});
test("Many interchangeable pieces raise power and salt a lot, and the page says so; the bracket stays put", () => {
  const few = look(LUMRA(), [SANCTUM(), ORB(), AMULET(), DESERT()]), many = look(LUMRA(), [SANCTUM(), BEACON(), NANTUKO(), MARKET(), ORB(), KEEPER(), AMULET(), TILLER(), COBRA(), SPIDER(), SPELUNK(1), SPELUNK(2), DESERT(), ...Array.from({ length: 6 }, (_, k) => ({ ...CROP(), name: `Crop ${k}` }))]);
  assert.ok(few.P.power - few.P.base < 1, `few: ${few.P.base} -> ${few.P.power}`);
  assert.ok(many.P.power - many.P.base >= 1.5, `many: ${many.P.base} -> ${many.P.power}`);
  assert.ok(many.P.salt > few.P.salt + 3); assert.match(many.html, /Raised from/);
  assert.equal(many.P.parts[0][1], few.P.parts[0][1]);
});
test("One stray three-card combo in a casual deck changes nothing", () => {
  const xs = [bear("a"), bear("b"), bear("c")], r = look(bear("boss"), xs, [combo(xs.map(x => x.name), ["Infinite damage"])]);
  assert.ok(r.P.odds.any < 0.02); assert.equal(r.P.lift, 0); assert.ok(r.P.comboSalt < 0.5); assert.notEqual(r.plan.verdict, "cedh"); assert.doesNotMatch(r.html, /Raised from/);
});
test("A weak loop like self-mill counts far less than a win", () => {
  const boss = bear("boss"), x = bear("x"), weak = look(boss, [x], [combo([boss.name, x.name], ["Infinite self-mill"])]), win = look(boss, [x], [combo([boss.name, x.name], ["Infinite damage"])]);
  assert.ok(Math.abs(weak.P.odds.odds * 5 - win.P.odds.odds) < 0.001); assert.equal(weak.P.odds.any, win.P.odds.any);
});
test("The same list always gets the same score", () => assert.equal(look(LUMRA(), [SANCTUM(), ORB(), AMULET()]).P.power, look(LUMRA(), [SANCTUM(), ORB(), AMULET()]).P.power));
test("No complete combo: the page says so and names the card that would finish one, owned cards first", () => {
  const ctx = vm.createContext({ console, setTimeout, localStorage: { getItem: () => null, setItem() {} } });
  vm.runInContext(read("tools/finetune-check/pre.js") + ["bracket", "power", "synergy", "playstyles", "deckgoals", "finetune", "winplan", "swaps", "comboplan"].map(f => read(`app/js/${f}.js`)).join("\n"), ctx);
  const near = (id, cards, missing, results, popularity) => ({ id, cards, missing: [missing], results, popularity, needs: [] });
  ctx.ALMOST = [near("1", ["Basalt", "Monument"], "Monument", ["Infinite colorless mana"], 9000), near("2", ["Reservoir", "Conqueror"], "Conqueror", ["Infinite damage"], 10), near("3", ["Orb", "Basalt"], "Orb", ["Infinite self-mill"], 99999)];
  const run = (combos, extra = "") => vm.runInContext(`ownedCount = n => n === "Conqueror" ? 2 : 0; var d = { id: "D" }, cs = []; BK.cache.D = { sig: deckSig(cs), cards: [], almost: ALMOST, combos: ${JSON.stringify(combos)} ${extra} }; bracketCard(d, cs)`, ctx);
  const html = run([]);
  assert.match(html, /No complete infinite combo/); assert.match(html, /Conqueror[^]*you own 2[^]*Monument/); assert.doesNotMatch(html, /Add Orb/);
  assert.doesNotMatch(run([combo(["A", "B", "C"], ["Infinite damage"])]), /No complete/);
  assert.doesNotMatch(run([], `, comboSearch: "failed"`), /No complete/, "a failed search is not a zero");
});

const DIES = "When this creature dies, return another target artifact card from your graveyard to your hand.";
const DIVER = () => card("Junk Diver", "Artifact Creature — Bird", 3, "Flying\n" + DIES), ASSIST = () => card("Workshop Assistant", "Artifact Creature — Construct", 3, DIES);
const IRON = () => card("Krark-Clan Ironworks", "Artifact", 4, "Sacrifice an artifact: Add {C}{C}."), INSPECT = () => card("Foundry Inspector", "Artifact Creature — Construct", 3, "Artifact spells you cast cost {1} less to cast.");
const ROBOTS = () => card("Ravenous Robots", "Artifact Creature — Robot", 2, "Whenever you cast an artifact spell, create a 1/1 colorless Robot artifact creature token.\n{R}, {T}: Creature tokens you control gain haste until end of turn.");
const MARIO = () => card("Marionette Apprentice", "Creature — Human Artificer", 2, "Whenever another creature or artifact you control is put into a graveyard from the battlefield, each opponent loses 1 life."), MEMNITE = () => card("Memnite", "Artifact Creature — Construct", 0, "");
test("Junk Diver can't return itself: with Marionette Apprentice, Ironworks and a 0-drop it isn't infinite, a second one makes it a kill", () => {
  const boss = bear("boss");
  assert.equal(look(boss, [MARIO(), DIVER(), MEMNITE(), IRON(), INSPECT(), ROBOTS()]).own.length, 0);
  assert.equal(look(boss, [MARIO(), DIVER(), ASSIST(), IRON()]).own.length, 0, "6 mana of casts, 4 from Ironworks");
  const a = look(boss, [MARIO(), DIVER(), ASSIST(), IRON(), INSPECT()]).own;
  assert.ok(a.some(x => x.hard && /Infinite life loss/.test(x.results[0]))); assert.ok(!a.some(x => x.results.includes("Infinite colorless mana")), "breaks even with the discount");
  assert.ok(look(boss, [DIVER(), ASSIST(), IRON(), ROBOTS()]).own.some(x => x.results.includes("Infinite colorless mana")));
});

test("How it wins and How it plays name the same wins in the same order; a stray combo is the backup, a frequent one leads", () => {
  const boss = () => card("Tide, the Sea", "Legendary Creature — Fish", 4, "Tide's power and toughness are each equal to the number of Islands you control."), man = card("Laboratory Maniac", "Creature — Human", 3, "If you would draw a card while your library has no cards in it, you win the game instead.");
  const xs = [bear("a"), bear("b"), bear("c")], r = look({ ...boss(), power: "*" }, [man, ...xs], [combo(xs.map(x => x.name), ["Infinite damage"])]);
  assert.deepEqual(r.ways.slice(0, 2), ["cmd", "altwin"]); assert.equal(r.ways.at(-1), "combo");
  assert.match(r.html, /Main win:<\/b> Commander damage with Tide[\s\S]*Also:<\/b> Drawing your whole library with Laboratory Maniac/); assert.match(r.html, /Backup combo:<\/b> Bear a/); assert.match(r.plays, /^commander damage with Tide \(its power is the number of Islands you control\); drawing your whole library with Laboratory Maniac/); assert.match(r.plays, /as a backup, the combo Bear a/);
  const l = look(boss(), [man, xs[0]], [combo(["Tide, the Sea", "Bear a"], ["Infinite damage"])]);
  assert.equal(l.ways[0], "combo"); assert.match(l.html, /Main win:<\/b> Tide \+ Bear a|Main win:<\/b> Bear a \+ Tide/); assert.match(l.plays, /^the combo /);
});

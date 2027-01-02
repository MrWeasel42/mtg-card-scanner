/* Suggest → Swaps: what comes out, what goes in, and that a swap changes the deck and can be undone.
   Runs the web app's own code with made-up cards, no network:  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ls = new Map(), ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v) }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "bracket", "power", "deck_check", "cardpop", "deck_print", "synergy", "playstyles", "deckgoals", "finetune", "winplan", "swaps", "comboplan", "views_extra"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run("redraw = draw = deckRefresh = toast = () => {}; Sync.soon = () => {}; Store._put = () => {}; Cards.standard = async c => c; Cards.get = async id => DV.cards.get(id) || EXTRA.find(c => c.id === id);");
  return { run, ctx };
}
const plain = x => JSON.parse(JSON.stringify(x));
let n = 0;
const card = (name, typeLine, manaValue, oracleText, edhrecRank = 5000, more = {}) => ({ id: "c" + n++, name, typeLine, manaValue, oracleText, edhrecRank, colors: "B", colorIdentity: "B", legal: ["commander"], prices: { usd: 1 }, manaCost: "", ...more });
const rock = k => card(`Rock ${k}`, "Artifact", 2, "{T}: Add {C}.", 50 + k);
/** A sacrifice deck: 6 payoffs, 14 outlets, plus whatever the test puts in; the rest is Swamps. */
function deck(run, ctx, extra, pool, { lands = 36, combo = [], kept = [] } = {}) {
  const pay = Array.from({ length: 6 }, (_, k) => card(`Mourner ${k}`, "Creature — Human", 3, "Whenever another creature you control dies, each opponent loses 1 life.", 900, { power: "2", toughness: "2" }));
  const out = Array.from({ length: 14 }, (_, k) => card(`Altar ${k}`, "Artifact", 2, "Sacrifice a creature: Scry 1.", 1200));
  const main = [...pay, ...out, ...extra], swamp = card("Swamp", "Basic Land — Swamp", 0, "({T}: Add {B}.)", null);
  const cmd = card("Boss", "Legendary Creature — Demon", 4, "Whenever another creature you control dies, draw a card.", 2000, { power: "4", toughness: "4" });
  ctx.EXTRA = pool; ctx.ROWS = [[cmd, 1, "commander"], ...main.map(c => [c, 1, "main"]), [swamp, lands, "main"]].map(([c, qty, board], i) => ({ id: "r" + i, deck_id: "D", card_id: c.id, name: c.name, qty, board, type_line: c.typeLine, _c: c }));
  run(`Store.data.decks.set("D", { id: "D", name: "Test", format: "commander" }); DV = { ...DV, id: "D", cards: new Map(ROWS.map(r => [r.card_id, r._c])) }; for (const r of ROWS) Store.data.deck_cards.set(r.id, r); Store.ver++;`);
  ctx.COMBO = combo; ctx.KEPT = kept;
  run(`var cs = deckCards("D"), d = Store.get("decks", "D"), R = deckRead(cs), F = ftRead(R), G = { p: 4, tags: [] }, BAL = ftBalance(d, cs, G, 2);
    var plan = swPlan({ R, F, G, BAL, pool: EXTRA, target: deckTarget(d), combo: new Set(COMBO), kept: new Set(KEPT), basic: { name: "Swamp", cd: DV.cards.get(cs.find(c => c.name === "Swamp").card_id) } });
    plan.list.forEach((s, k) => s.id = k); Object.assign(SW, { deck: "D", plan, G, BAL, done: [], ownOnly: false, combosOk: true });`);
  return plain(run(`plan.list.map(s => ({ kind: s.kind, job: s.job || null, out: s.out?.name || null, in: s.alts.map(a => a.c.name) }))`));
}
const dud = k => card(`Dud ${k}`, "Creature — Bear", 2, "", 15000, { power: "2", toughness: "2" });
const DRAW = Array.from({ length: 10 }, (_, k) => card(`Insight ${k}`, "Sorcery", 3, "Draw two cards.", 700));
const KILL = Array.from({ length: 5 }, (_, k) => card(`Kill ${k}`, "Instant", 2, "Destroy target creature.", 600));
const WIPE = Array.from({ length: 2 }, (_, k) => card(`Wipe ${k}`, "Sorcery", 4, "Destroy all creatures.", 800));

test("Short on ramp: duds go out for ramp, an owned rock before a better one you don't own", () => {
  const { run, ctx } = app(), duds = Array.from({ length: 19 }, (_, k) => dud(k)), mine = { ...rock(9), own: true };
  const list = deck(run, ctx, [...DRAW, ...KILL, ...WIPE, ...duds, ...Array.from({ length: 6 }, (_, k) => rock(k + 20)), card("Filler", "Creature", 2, "", 9000)], [rock(1), rock(2), mine, card("Kind Offer", "Instant", 2, "Counter target spell. Its controller creates two Treasure tokens. (They're artifacts with \"{T}, Sacrifice this artifact: Add one mana of any color.\")", 30)]);
  const ramp = list.filter(s => s.job === "ramp" && s.kind === "job");
  assert.ok(ramp.length >= 2, JSON.stringify(list)); assert.equal(ramp[0].in[0], mine.name); assert.ok(ramp.every(s => /^(Dud|Filler)/.test(s.out)), JSON.stringify(list));
  assert.ok(!list.some(s => s.job === "ramp" && s.in.includes("Kind Offer")));                 // Treasure for an opponent isn't ramp
});
test("Over 100 cards: plain cuts down to 100, never a combo piece or a card marked Keep", () => {
  const { run, ctx } = app(), duds = Array.from({ length: 5 }, (_, k) => dud(k)), rocks = Array.from({ length: 13 }, (_, k) => rock(k + 20));
  const list = deck(run, ctx, [...DRAW, ...KILL, ...WIPE, ...duds, ...rocks], [], { lands: 47, combo: ["Dud 0"], kept: ["Dud 1"] });
  const size = run(`BAL.size`), cuts = list.filter(s => s.kind === "cut"); assert.equal(cuts.length, size - 100);
  assert.ok(cuts.every(s => !["Dud 0", "Dud 1"].includes(s.out)) && cuts.some(s => s.out === "Swamp"));
});
test("Under 100 cards: fills the open slots without taking anything out", () => {
  const { run, ctx } = app(), list = deck(run, ctx, [...DRAW, ...KILL, ...WIPE, ...Array.from({ length: 6 }, (_, k) => rock(k + 20))], [rock(1), rock(2), rock(3)], { lands: 53 });
  const open = 100 - run(`BAL.size`); assert.ok(open > 0); const adds = list.filter(s => s.kind === "add"); assert.ok(adds.length > 0 && adds.length <= open && adds.every(s => !s.out && s.job === "ramp"));
});
test("Swap, undo, and a card can't be brought in twice", async () => {
  const { run, ctx } = app(), duds = Array.from({ length: 19 }, (_, k) => dud(k)), pool = [rock(1), rock(2), rock(3)].map(c => ({ ...c, own: true }));
  const list = deck(run, ctx, [...DRAW, ...KILL, ...WIPE, ...duds, ...Array.from({ length: 6 }, (_, k) => rock(k + 20)), card("Filler", "Creature", 2, "", 9000)], pool);
  const firsts = list.filter(s => s.in.length).map(s => s.in[0]); assert.equal(new Set(firsts).size, firsts.length);
  const k = list.findIndex(s => s.kind === "job"), names = () => plain(run(`deckCards("D").map(c => c.name + c.qty).sort()`)), before = names();
  await run(`swDo(${k})`); assert.ok(!names().includes(list[k].out + "1") && names().includes(list[k].in[0] + "1")); assert.equal(run(`swIn(SW.plan.list[${k}]).c.name`), list[k].in[0]);
  run(`swUndo(0)`); assert.deepEqual(names(), before); assert.equal(run(`SW.plan.list[${k}].gone`), false);
});
test("Blinking your own creature isn't removal, and Cyclonic Rift is both removal and a board wipe", () => {
  const { run, ctx } = app(); ctx.A = card("Flicker", "Instant", 1, "Exile target creature you control, then return that card to the battlefield under its owner's control."); ctx.B2 = card("Rift", "Instant", 2, "Return target nonland permanent you don't control to its owner's hand.\nOverload {6}{U}");
  assert.deepEqual(plain(run(`balJobs(A)`)), []); assert.deepEqual(plain(run(`balJobs(B2)`)), ["removal", "wipe"]);
});

/* ---------- the deck before and after: Eric's Nazgûl deck, Dec 30 2026, real card texts ---------- */
const T = {
  naz: ["Nazgûl", "Creature — Wraith Knight", 3, "Deathtouch\nWhen this creature enters, the Ring tempts you.\nWhenever the Ring tempts you, put a +1/+1 counter on each Wraith you control.\nA deck can have up to nine cards named Nazgûl.", 2988, { power: "1", toughness: "2" }],
  isengard: ["Isengard Unleashed", "Sorcery", 5, "Damage can't be prevented this turn. If a source you control would deal damage this turn to an opponent or a permanent an opponent controls, it deals triple that damage instead.\nFlashback {4}{R}{R}{R}", 5793],
  wonder: ["Wonder", "Creature — Incarnation", 4, "Flying\nAs long as this card is in your graveyard and you control an Island, creatures you control have flying.", 845, { power: "2", toughness: "2" }],
  relic: ["Relic of Sauron", "Artifact", 4, "{T}: Add two mana in any combination of {U}, {B}, and/or {R}.\n{3}, {T}: Draw two cards, then discard a card.", 2600],
  escape: ["Birthday Escape", "Sorcery", 1, "Draw a card. The Ring tempts you.", 4000],
  shifter: ["Graveshifter", "Creature — Shapeshifter", 4, "Changeling (This card is every creature type.)\nWhen this creature enters, you may return target creature card from your graveyard to your hand.", 3000, { power: "2", toughness: "2" }],
  core: ["Firdoch Core", "Kindred Artifact — Shapeshifter", 3, "Changeling (This card is every creature type.)\n{T}: Add one mana of any color.\n{4}: This artifact becomes a 4/4 artifact creature until end of turn.", 3000],
  heist: ["Second Charge", "Instant", 3, "Untap all creatures you control. If it's your combat phase, there is an additional combat phase after this phase.", 2500],
};
const real = (k, more) => card(...T[k].slice(0, 5), { ...(T[k][5] || {}), ...more });
/** Nine Nazgûl, a few more Wraiths, ramp, draw and removal; then the cards the test is about. */
function wraiths(run, ctx, extra, pool, { life = 3 } = {}) {
  const naz = real("naz"), cmd = card("Dark Lord", "Legendary Creature — Avatar", 6, "Whenever an opponent casts a spell, amass Orcs 1.\nWhenever an Army you control deals combat damage to a player, the Ring tempts you.", 900, { power: "7", toughness: "6" }), swamp = card("Swamp", "Basic Land — Swamp", 0, "({T}: Add {B}.)", null);
  const many = (n, f) => Array.from({ length: n }, (_, k) => f(k));
  const main = [...many(5, k => card(`Wraith ${k}`, "Creature — Wraith", 4, "Menace", 6000, { power: "3", toughness: "3" })), ...many(12, k => rock(k + 40)), ...many(9, k => card(`Study ${k}`, "Enchantment", 3, "At the beginning of your upkeep, draw a card.", 700)), ...many(6, k => card(`Kill ${k}`, "Instant", 2, "Destroy target creature.", 600)),
    ...many(2, k => card(`Wipe ${k}`, "Sorcery", 4, "Destroy all creatures.", 800)), ...many(18 - life - extra.length, k => card(`Orc ${k}`, "Creature — Orc", 3, "Menace\nWhenever this creature attacks, amass Orcs 1.", 900, { power: "4", toughness: "3" })), ...many(life, k => card(`Drain ${k}`, "Enchantment", 3, "At the beginning of your end step, you gain 2 life.", 3000)), ...extra];
  const rows = [[cmd, 1, "commander"], [naz, 9, "main"], ...main.map(c => [c, 1, "main"])]; rows.push([swamp, 100 - rows.reduce((s, r) => s + r[1], 0), "main"]);
  ctx.EXTRA = pool; ctx.ROWS = rows.map(([c, qty, board], i) => ({ id: "r" + i, deck_id: "D", card_id: c.id, name: c.name, qty, board, type_line: c.typeLine, _c: c }));
  run(`Store.data.decks.set("D", { id: "D", name: "Test", format: "commander" }); DV = { ...DV, id: "D", cards: new Map(ROWS.map(r => [r.card_id, r._c])) }; for (const r of ROWS) Store.data.deck_cards.set(r.id, r); Store.ver++;
    var cs = deckCards("D"), d = Store.get("decks", "D"), R = deckRead(cs), F = ftRead(R), G = { p: 5, tags: [] }, BAL = ftBalance(d, cs, G, 3), W = winPlan(R, G);
    var plan = swPlan({ R, F, G, BAL, pool: EXTRA, target: deckTarget(d), combo: new Set(), kept: new Set(), basic: { name: "Swamp", cd: DV.cards.get(cs.find(c => c.name === "Swamp").card_id) } });
    plan.list.forEach((s, k) => s.id = k); Object.assign(SW, { deck: "D", plan, G, BAL, done: [], ownOnly: false, combosOk: true });`);
  return plain(run(`plan.list.map(s => ({ kind: s.kind, job: s.job || null, out: s.out?.name || null, in: s.alts.map(a => a.c.name), net: s.net }))`));
}
test("A finisher, team flying and a two-job rock don't leave for a card that does less, even one you own", () => {
  const { run, ctx } = app(), own = { own: true };
  const list = wraiths(run, ctx, [real("isengard"), real("wonder"), real("relic")], [real("escape", own), real("shifter", own), real("core", own)]);
  assert.equal(run("W.how"), "combat damage");
  assert.ok(!list.some(s => ["Isengard Unleashed", "Wonder", "Relic of Sauron"].includes(s.out)), JSON.stringify(list));
});
test("The deck wins by attacking: an extra combat comes in, one more Wraith doesn't", () => {
  const { run, ctx } = app(), list = wraiths(run, ctx, [dud(1)], [real("heist"), { ...card("Bog Wraith", "Creature — Wraith", 4, "Swampwalk", 9000, { power: "3", toughness: "3" }), own: true }, real("shifter", { own: true })]);
  assert.ok(list.some(s => /^Dud/.test(s.out) && s.in[0] === "Second Charge"), JSON.stringify(list));
  assert.ok(!list.some(s => s.in[0] === "Bog Wraith" || s.in[0] === "Graveshifter"), JSON.stringify(list));
});
test("Removal isn't traded for a card draw spell when that leaves fewer than most decks run", () => {
  const { run, ctx } = app(), pool = Array.from({ length: 8 }, (_, k) => card(`Big Read ${k}`, "Sorcery", 2, "Draw three cards.", 60, { own: true })), list = wraiths(run, ctx, [], pool);
  const gone = list.filter(s => /^Kill/.test(s.out || "")).length; assert.ok(6 - gone >= 5, JSON.stringify(list)); assert.ok(!list.some(s => /^Wipe/.test(s.out || "")), JSON.stringify(list));
});
test("Each swap shows the deck's counts before and after, gains and losses", () => {
  const { run, ctx } = app(); wraiths(run, ctx, [dud(1)], [real("heist")]); ctx.K = card("Kill X", "Instant", 2, "Destroy target creature."); ctx.H = real("heist");
  const got = plain(run(`(() => { const z = c => ({ jobs: balJobs(c), w: cardWork(c) }); return swDelta(BAL.rows, workCount(R.main.concat(R.cmdRows)), z(K), z(H)); })()`));
  assert.deepEqual(got.map(x => [x.k, x.was, x.now]), [["removal", 6, 5], ["combat", 0, 1]]);
  const html = run(`SW.sig = swSig(d, cs); SW.busy = false; swTab(d, cs)`); assert.match(html, /How it wins/); assert.match(html, /Lifegain/); assert.match(html, /Extra combats 0 → <b>1<\/b>/);
});
test("Lifegain: every deck gets a small handful, cEDH is left alone, and it can be asked for", () => {
  const { run, ctx } = app(), pool = Array.from({ length: 4 }, (_, k) => card(`Leech ${k}`, "Creature — Vampire", 3, "Lifelink\nWhenever this creature attacks, each opponent loses 1 life and you gain 1 life.", 1500, { power: "3", toughness: "3" }));
  const list = wraiths(run, ctx, Array.from({ length: 5 }, (_, k) => dud(k)), pool, { life: 1 }), life = list.filter(s => s.job === "life");
  assert.equal(life.length, 2, JSON.stringify(list)); assert.ok(life.every(s => /^Dud/.test(s.out)));
  assert.equal(run(`ftBalance(d, cs, { p: 9, cedh: true }, 5).rows.find(r => r.k === "life").st`), "ok");
  assert.ok(run(`goalSay("I need more lifegain", R).fix.includes("life")`));
  const life1 = t => run(`lifeOf(${JSON.stringify(t.toLowerCase())}) >= 0.5`);
  assert.ok(life1("Exile all creature cards from target player's graveyard. You gain 3 life for each card exiled this way.") && life1("Flying, lifelink") && life1("Whenever an opponent loses life, you gain that much life."));
  assert.ok(!life1("Destroy target creature. Its controller gains 3 life.") && !life1("Draw a card. You gain 1 life."));
});
test("Read from the text: one-sided wipes, tribe-only cost cuts, mana filters, charms", () => {
  const { run } = app(), w = (type, mv, t, more = {}) => plain(run(`cardWork(${JSON.stringify({ name: "X", typeLine: type, manaValue: mv, oracleText: t, ...more })})`));
  assert.ok(w("Sorcery", 8, "This spell deals damage to each creature your opponents control equal to the total mana value of other spells you've cast this turn.").clear >= 1);
  assert.ok(!w("Sorcery", 9, "Blast deals 13 damage to each creature.").clear); assert.ok(!(w("Instant", 3, "Creatures target player controls get -2/-0 and lose all creature types until end of turn.").clear >= 0.5));
  assert.ok(w("Artifact Creature — Shapeshifter", 2, "{1}: Add one mana of any color. Activate only once each turn.", { power: "2", toughness: "1" }).ramp < 0.5);
  assert.ok(w("Artifact — Equipment", 2, "Equipped creature has hexproof and can't be blocked.").evade >= 0.5);
  const relic = w(...[T.relic[1], T.relic[2], T.relic[3]]); assert.ok(relic.ramp > 1 && relic.draw > 0.6);
  assert.ok(w("Instant", 2, "Choose one —\n• Counter target noncreature spell unless its controller pays {2}.\n• X deals 2 damage to target creature.\n• Draw two cards, then discard two cards.").removal < 0.5);
});

test("A card with several modes gets credit for each one (Season of Weaving), and mass counterspells count as counterspells", () => {
  const { run, ctx } = app(); ctx.SW1 = card("Season of Trying", "Sorcery", 6, "Choose up to five {P} worth of modes. You may choose the same mode more than once.\n{P} — Draw a card.\n{P}{P} — Choose an artifact or creature you control. Create a token that's a copy of it.\n{P}{P}{P} — Return each nonland, nontoken permanent to its owner's hand.");
  ctx.WD = card("Whirl", "Instant", 3, "For each spell and ability your opponents control, counter it unless its controller pays {4}."); ctx.HH = card("Horde", "Creature", 4, "Whenever you draw your second card each turn, create a token that's a copy of this creature."); ctx.PC = card("Grower", "Instant", 1, "Put a +1/+1 counter on target creature. It gains trample. Remove a counter that it has.");
  const jobs = plain(run(`balJobs(SW1)`)), w = plain(run(`cardWork(SW1)`)); assert.deepEqual(jobs, ["draw", "wipe"]); assert.ok(w.draw >= 0.9 && w.wipe >= 0.9 && w.copy >= 0.9, JSON.stringify(w));
  assert.ok(run(`balJobs(WD)`).includes("counter")); assert.ok(!run(`balJobs(PC)`).includes("counter")); assert.ok(!run(`cardWork(HH).copy`));
});
test("How it plays counts ramp, draw and the rest the same way the balance table does", () => {
  const { run, ctx } = app(); deck(run, ctx, [...DRAW, ...KILL, ...WIPE, rock(1), card("Saver", "Creature", 2, "Instant and sorcery spells you cast cost {1} less to cast.")], []);
  for (const k of ["ramp", "draw", "removal", "wipe", "counter"]) assert.equal(run(`R.roles.${k}.length`), run(`BAL.n.${k} - R.cmdRows.filter(r => balJobs(r.cd).includes("${k}")).length`), k);
});

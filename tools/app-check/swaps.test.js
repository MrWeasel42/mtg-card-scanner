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
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "own_mark", "views_decks", "bracket", "power", "deck_check", "cardpop", "deck_print", "synergy", "deckgoals", "finetune", "swaps", "comboplan", "views_extra"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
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

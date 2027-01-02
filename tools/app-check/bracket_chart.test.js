/* The bracket check follows Wizards' December 14, 2026 chart, line by line, and the server function reads Commander
   Spellbook's answer (or says it can't, instead of finding nothing).
   No network:  node --test tools/app-check/bracket_chart.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path"), mod = require("node:module");
const read = f => fs.readFileSync(path.join(__dirname, "../..", f), "utf8").replace(/^"use strict";/m, "");
const TEXT = { "Time Warp": "Target player takes an extra turn after this one.", "Nexus of Fate": "Take an extra turn after this one.\nIf Nexus of Fate would be put into a graveyard from anywhere, reveal it and shuffle it into its owner's library instead.",
  "Emrakul, the Promised End": "When you cast this spell, you gain control of target opponent during that player's next turn. After that turn, that player takes an extra turn." };
function look(names, { combos = [], cards = [], ...sb } = {}) {
  const ctx = vm.createContext({ console, setTimeout, localStorage: { getItem: () => null, setItem() {} } });
  vm.runInContext(read("tools/finetune-check/pre.js") + ["bracket", "power", "synergy", "playstyles", "deckgoals", "finetune", "winplan", "swaps", "comboplan"].map(f => read(`app/js/${f}.js`)).join("\n"), ctx);
  const all = [...names]; while (all.length < 64) all.push(`Bear ${all.length}`);
  ctx.CARDS = [...all.map((name, i) => ({ id: "c" + i, name, typeLine: "Creature — Bear", manaValue: 3, oracleText: TEXT[name] || "" })), { id: "f", name: "Forest", typeLine: "Basic Land — Forest", manaValue: 0, oracleText: "" }];
  ctx.R = { cards, combos, comboSearch: "ok", ...sb };
  return JSON.parse(vm.runInContext(`SALT.map = {}; var d = { id: "D" }, cs = CARDS.map((c, i) => { DV.cards.set(c.id, c); return { name: c.name, card_id: c.id, qty: c.id === "f" ? 36 : 1, board: i ? "main" : "commander" }; });
    BK.cache.D = { sig: deckSig(cs), ...R }; JSON.stringify({ e: bracketEstimate(d, cs, BK.cache.D), P: deckPower(d, cs), html: bracketCard(d, cs) })`, ctx));
}
const combo = (cards, results, more) => ({ id: cards.join(), cards, needs: [], results, setup: null, twoCard: false, arguablyTwoCard: false, lock: false, mld: false, ...more });
const b = (...a) => look(...a).e.b, GC = ["Cyclonic Rift", "Force of Will", "Farewell", "Rhystic Study", "Humility", "Notion Thief", "Griselbrand"], FAST = ["Mox Opal", "Mana Vault", "Ancient Tomb", "Chrome Mox"];

test("Game Changers: none through 2, 3 in Clash, 6 in High-Power", () => { assert.deepEqual([0, 1, 3, 4, 6, 7].map(n => b(GC.slice(0, n))), [1, 3, 3, 4, 4, 5]); });
test("Permanent Fast Mana: none through Clash, 3 in High-Power", () => { assert.deepEqual([1, 3, 4].map(n => b(FAST.slice(0, n))), [4, 4, 5]); });
test("Two-card combos that loop, lock or win end Brackets 1-3, whatever Spellbook calls them", () => {
  const A = ["Exquisite Blood", "Sanguine Bond"], M = ["Maralen", "Opposition"];
  assert.equal(b(A, { combos: [combo(A, ["Infinite lifeloss", "Infinite lifegain"], { arguablyTwoCard: true, setup: "You have a way to gain life." })] }), 4);
  assert.equal(b(M, { combos: [combo(M, ["Players can't draw cards", "Lock"])] }), 4);
  assert.equal(b(A, { combos: [combo(A, ["Win the game"])] }), 4); assert.equal(b(A, { combos: [combo(A, ["Infinite lifegain"])] }), 4);
  assert.equal(b(A, { combos: [combo(A, ["Draw four cards each turn"])] }), 1); assert.equal(b(A, { combos: [combo(A, ["Creatures can't block"])] }), 1);
});
test("A third piece, or a small loop that needs extra setup, is shown as borderline and doesn't set the bracket", () => {
  const A = ["Hullbreaker", "Sol Ring"], G = ["Gitrog", "Dakmor Salvage"];
  for (const c of [combo(A, ["Infinite storm count"], { needs: ["Permanent castable for {C}"] }), combo(G, ["Infinite self-mill"], { arguablyTwoCard: true, setup: "More cards in hand than your maximum hand size." })]) { const r = look(c.cards, { combos: [c] }); assert.equal(r.e.b, 1); assert.equal(r.e.maybeTwo.length, 1); assert.match(r.html, /Borderline/); }
  assert.equal(b(A, { combos: [combo([...A, "Third"], ["Win the game"])] }), 1);
});
test("A combo whose extra piece isn't in the deck doesn't count anywhere, and the page says it's missing", () => {
  const A = ["Hullbreaker", "Sol Ring"], need = "Permanent Castable for {C}", short = look(A, { combos: [combo(A, ["Infinite colorless mana"], { needs: [need], lacks: [need] })] }), none = look(A);
  assert.equal(short.e.b, 1); assert.equal(short.e.maybeTwo.length, 0); assert.equal(short.P.power, none.P.power); assert.match(short.html, /Combos missing a piece/); assert.doesNotMatch(short.html, /Borderline/);
});
test("Extra turns: one is fine, two aren't, and a turn for the opponent isn't yours", () => {
  const X = n => ({ name: n, extraTurn: true });
  assert.equal(b(["Time Warp"]), 1); assert.equal(b(["Time Warp", "Nexus of Fate"]), 4);
  assert.equal(b(["Time Warp", "Emrakul, the Promised End"], { cards: [X("Time Warp"), X("Emrakul, the Promised End")] }), 1);
  assert.equal(b([], { combos: [combo(["Bear 1", "Bear 2", "Bear 3"], ["Infinite turns"])] }), 4);
});
test("Mass land denial is for Unlimited only, and the page says where the deck would be without it", () => {
  const A = ["Exquisite Blood", "Sanguine Bond"], r = look([...A, "Infernal Darkness"], { cards: [{ name: "Infernal Darkness", mld: true }], combos: [combo(A, ["Infinite lifeloss"])] });
  assert.equal(r.e.b, 5); assert.match(r.html, /Without the mass land denial it would be 4 High-Power/);
  assert.equal(b(["Bear 1"], { cards: [{ name: "Bear 1", maybeMld: true }] }), 1);
});
test("Setup turns are a question, and a failed check shows ? instead of zero", () => {
  const r = look([]); assert.match(r.html, /around 8 turns of setup/); assert.match(r.html, /a question for you/);
  const bad = look([], { error: "down" }); assert.equal(bad.e.rules.filter(x => !x.known).length, 3); assert.match(bad.html, /<b>\?<\/b>/);
});
test("A two-card lock raises the power score", () => {
  const M = ["Maralen", "Opposition"], x = look(M), y = look(M, { combos: [combo(M, ["Lock"])] });
  assert.ok(y.P.power >= x.P.power + 1, `${x.P.power} -> ${y.P.power}`);
});

const FN = (() => { let h; return (est, fmc, found) => { const src = mod.stripTypeScriptTypes(read("supabase/functions/bracket-check/index.ts").replace(/^import .*$/m, ""));
  const res = (x, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => x, text: async () => "" });
  new Function("Deno", "fetch", src)({ serve: f => h = f }, async u => u.includes("scryfall") ? (found ? { ...res({ data: found.map(name => ({ name })) }, found.length > 0), status: found.length ? 200 : 404 } : res({}, false)) : u.includes("estimate") ? res(est) : u.includes("find-my") ? (fmc ? res({ results: { included: fmc, almostIncluded: [] } }) : res({}, false)) : res(V(u.match(/variants\/([^/]+)/)[1])));
  return h(new Request("http://x/", { method: "POST", body: JSON.stringify({ main: ["A", "B"], commanders: [] }) })).then(r => r.json()); }; })();
const V = id => ({ id, uses: [{ card: { name: "A" } }, { card: { name: "B" } }], requires: [], produces: [{ feature: { name: "Lock" } }], notablePrerequisites: "", bracket: 4 });
const why = (rule, x) => ({ rule, notAllowed: [1], judgementCall: [], cards: [], variants: [], ...x });
test("The server function reads Spellbook's reasons", async () => {
  const est = { bracket: 5, verdicts: [], reasons: [why("two_card_combo", { variants: ["1-2"] }), why("lock", { variants: ["1-2"] }), why("mass_land_denial", { cards: ["A"] }), why("extra_turn_cards", { cards: ["B"] })] };
  for (const fmc of [[V("1-2"), V("3-4")], null]) { const r = await FN(est, fmc); const c = r.combos.find(c => c.id === "1-2");
    assert.equal(c.twoCard, true); assert.equal(c.lock, true); assert.deepEqual(r.cards.map(c => [c.name, c.mld, c.extraTurn]), [["A", true, false], ["B", false, true]]); assert.equal(r.comboSearch, fmc ? "ok" : "failed"); }
});
test("An answer it can't read is an error, never 'no combos'", async () => { assert.match((await FN({ cards: [], combos: [] }, [])).error, /changed how it answers/); });

test("The server function checks a combo's extra piece against the deck's own cards", async () => {
  const v = { ...V("1-2"), requires: [{ quantity: 1, template: { name: "One-drop", scryfallQuery: "mv<=1" } }] }, used = "A";
  const run = async found => (await FN({ bracket: 2, reasons: [] }, [v], found)).combos[0].lacks;
  assert.deepEqual(await run([used]), ["One-drop"]);               // the combo's own card can't be its own extra piece
  assert.deepEqual(await run([used, "Other"]), []); assert.deepEqual(await run([]), ["One-drop"]);
  assert.deepEqual(await run(null), []);                           // couldn't look it up: no claim either way
});

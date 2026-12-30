/* Deck links: what a link holds, what's trusted from one, and that a saved copy matches the deck.  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js"), plain = x => JSON.parse(JSON.stringify(x));
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true }), mem = {};
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: k => mem[k] ?? null, setItem(k, v) { mem[k] = String(v); }, removeItem(k) { delete mem[k]; } }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "own_mark", "graded", "binder", "views_decks", "deck_add", "deck_share", "cardpop"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx); run("Sync.soon = () => {}; Store._put = () => {};"); return run;
}
const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", T = "a".repeat(32);
const DECK = `Store.save("decks", { id: "D", name: "Sauron", format: "commander", description: "SECRET note", folder_id: "F", box_id: "BX", built: true, goals: { x: "SECRET goal" } });
  Store.save("deck_cards", { id: "r1", deck_id: "D", card_id: "${A}", name: "Sauron, the Dark Lord", qty: 1, board: "commander", finish: "foil", type_line: "Legendary Creature", colors: "UBR", mana_value: 6, category: "Ramp,Staple" });
  Store.save("deck_cards", { id: "r2", deck_id: "D", card_id: "${B}", name: "Opt", qty: 3, board: "main", type_line: "Instant", colors: "U", mana_value: 1 });
  Store.save("deck_cards", { id: "r3", deck_id: "D", card_id: "${B}", name: "Opt", qty: 1, board: "main", finish: "foil", type_line: "Instant", colors: "U", mana_value: 1 });`;
test("a link holds the list and nothing else of yours", () => {
  const run = app(); run(DECK); const p = plain(run(`sharePack(Store.get("decks", "D"))`));
  assert.deepEqual(Object.keys(p).sort(), ["cards", "cover_card_id", "deck_id", "format", "name"]);
  assert.deepEqual(Object.keys(p.cards[0]).sort(), ["b", "c", "ci", "f", "id", "mv", "n", "q", "t"]);
  assert(!/SECRET|BX|user/.test(JSON.stringify(p)));
});
test("a saved copy has the same printings, foils, commander, tags and quantities, on lines of its own", () => {
  const run = app(); run(DECK);
  run(`var S = shareClean(JSON.parse(JSON.stringify(sharePack(Store.get("decks", "D"))))); Store.save("decks", { id: "N", name: S.name }); shareInto("N", S);`);
  const rows = id => plain(run(`deckCards("${id}")`)).map(({ card_id, name, qty, board, finish, category, type_line, colors, mana_value }) => ({ card_id, name, qty, board, finish: finish || null, category: category || "", type_line, colors, mana_value }));
  assert.equal(rows("N").length, 3); assert.deepEqual(rows("N"), rows("D"));
  run(`shareInto("N", S)`); assert.deepEqual(rows("N").map(r => r.qty), [2, 6, 2]);
});
test("a link made to do harm: odd ids dropped, odd values made safe, markup shown as text", () => {
  const run = app(); run(`var S = shareClean({ name: "<img src=x onerror=1>", format: "<b>", cover: "x')", mine: "x')", cards: [null, { id: "x');alert(1)", n: "Bad", q: 1 }, { id: "${A}", n: "<script>1</script>", q: "9e9", b: "zzz", f: "zzz", ci: "<U>", t: 5, c: {} }] });
    SH = { id: "${T}", s: S, err: "", busy: false, cards: new Map() }; route = { v: "shared", arg: "${T}" };`);
  assert.deepEqual(plain(run("S.cards")), [{ card_id: A, name: "<script>1</script>", qty: 999, board: "main", finish: null, category: "", mana_value: null, type_line: "", colors: "U" }]);
  assert.equal(run("S.format"), "casual"); assert.equal(run("S.cover"), null); assert.equal(run("S.mine"), null);
  assert(!/<img src=x|<script/.test(run(`V.shared("${T}")`)));
});
test("only this app's links are read as one", () => {
  const run = app(), id = s => run(`shareId(${JSON.stringify(s)})`);
  assert.equal(id(` https://schmidt-tcg.vercel.app/#shared/${T} `), T); assert.equal(id(run(`shareUrl("${T}")`)), T); assert.equal(id("schmidt-tcg.vercel.app#shared/" + T), T);
  for (const s of ["", "https://moxfield.com/decks/x", `https://evil.com/#shared/${T}`, `https://schmidt-tcg.vercel.app.evil.com/#shared/${T}`, "https://schmidt-tcg.vercel.app/#shared/abc"]) assert.equal(id(s), null);
});
test("signing in goes back to the shared deck once", () => {
  const run = app(); run(`go = () => {}; SH.id = "${T}"; shareSignIn();`); assert.equal(run("shareWaiting()"), T); assert.equal(run("shareWaiting()"), null);
});

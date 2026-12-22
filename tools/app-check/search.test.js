/* Every card search box puts the best match first ("fear" -> Fear, not Akiri, Fearless Voyager).
   Runs the web app's own code with a fake page and fake card data, no network:  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");

/** The app's scripts in one context. Anything on the page is a stand-in that accepts every call. */
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: () => null, setItem() {} },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "views_search", "views_decks"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run("redraw = draw = deckRefresh = () => {}; Sync.soon = () => {}; Store._put = () => {};");
  return { run, ctx };
}
const NAMES = [["Akiri, Fearless Voyager", 1.05], ["Fear of the Dark", 0.32], ["Fearsome Goblin Pair", 0.28], ["Fear", 0.25], ["Fear of Falling", 0.27], ["Primal Fear", 0.9], ["Fear", 0.17], ["Fearless Skald", 0.12], ["Afearia", 5]];
const BEST = ["Fear", "Fear", "Fear of the Dark", "Fear of Falling", "Fearsome Goblin Pair", "Fearless Skald", "Primal Fear", "Akiri, Fearless Voyager", "Afearia"];
const card = ([name, usd], i) => ({ id: "c" + i, name, prices: { usd }, setCode: "TST", number: String(i), typeLine: "Creature", colors: "B", legal: ["commander"], finishes: [] });
const plain = x => JSON.parse(JSON.stringify(x));

test("Library search: best match first, the sort (price) orders equal matches", () => {
  const { run, ctx } = app(); ctx.LINES = NAMES.map(([name, price], i) => ({ id: "i" + i, card_id: "c" + i, name, price, qty: 1, set_code: "TST", number: String(i), type_line: "Creature" }));
  run(`for (const l of LINES) Store.data.items.set(l.id, l); Store.ver++; IB.q = "fear"; IB.sort = "price"; IB.dir = "desc";`);
  assert.deepEqual(plain(run(`ibRows("all").map(i => i.name)`)), BEST);
  assert.deepEqual(plain(run(`ibRows("all").slice(0, 2).map(i => i.price)`)), [0.25, 0.17]);
  assert.equal(run(`IB.q = ""; ibRows("all")[0].name`), "Afearia");                    // no search text: the sort alone
});
test("Library and set searches ignore punctuation and accents", () => {
  const { run } = app();
  assert.ok(run(`nameHas("Witch-king of Angmar", "witch king") && nameHas("Éowyn, Lady of Rohan", "eowyn") && !nameHas("Fear", "!")`));
});
test("Search page: best match first under any sort", async () => {
  const { run, ctx } = app(); ctx.CARDS = NAMES.map(card);
  run(`Cards.search = async () => CARDS; Cards.named = async () => null; SR.q = "fear"; FS.sort = "usd"; FS.dir = "desc";`);
  await run("runSearch()"); const got = plain(run("SR.res.map(c => c.name)"));
  assert.equal(got[0], "Fear"); assert.deepEqual(got.slice(-3), BEST.slice(-3));
});
test("Set page search: best match first", () => {
  const { run, ctx } = app(); ctx.CARDS = NAMES.map(card);
  run(`SETS_LIST = [{ code: "TST", name: "Test", n: 9 }]; SV = { code: "TST", res: CARDS, q: "fear", owned: false, sort: "usd" };`);
  const at = n => run(`V.set("TST")`).indexOf(`<div class="nm">${n}</div>`);
  assert.ok(at("Fear") < at("Fear of the Dark") && at("Fear of the Dark") < at("Akiri, Fearless Voyager"));
});
test("Card pickers and deck search: a full page of results still gets the best matches", async () => {
  const { run, ctx } = app(); ctx.CARDS = NAMES.map(card);
  ctx.PAGE = Array.from({ length: 175 }, (_, i) => card([`Aa ${i} Fear`, 1], 1000 + i));
  run(`Cards.search = async q => q.startsWith("name:/^fear/") ? CARDS.filter(c => /^fear/i.test(c.name) && c.name !== "Fear") : PAGE; Cards.named = async () => CARDS[3];`);
  const got = plain(await run(`cardNameSearch("fear", 40, "commander")`)).map(c => c.name);
  assert.deepEqual(got.slice(0, 3), ["Fear", "Fear of the Dark", "Fear of Falling"]); assert.equal(got.length, 40);
});
test("Phone's offline search understands 'names starting with'", () => {
  const { run, ctx } = app(); run(`Cards.sql = (q, a) => { globalThis.SQL = [q, a]; return []; }; Cards.searchOffline("name:/^witch[^a-z0-9]+king/", true, 10)`);
  assert.ok(ctx.SQL[1].includes("witch%king%"));
});

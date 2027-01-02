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
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "badges", "views_decks"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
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

const PRINTS = [["TRK", "Star Trek", "562"], ["TRK", "Star Trek", "56"], ["LTR", "The Lord of the Rings: Tales of Middle-earth", "262"], ["10E", "Tenth Edition", "364"], ["ELD", "Throne of Eldraine", "254"], ["EMN", "Eldritch Moon", "56"]]
  .map(([setCode, setName, number]) => ({ id: setCode + number, setCode, setName, number, name: "Island" }));
const SETS = PRINTS.map(p => ({ code: p.setCode, name: p.setName })).concat({ code: "M10", name: "Magic 2010" }).filter((s, i, a) => a.findIndex(x => x.code === s.code) === i);
test("Choose a printing: narrows by set name, code or number", () => {
  const { run, ctx } = app(); ctx.PS = PRINTS; const f = q => { ctx.Q = q; return plain(run("filterPrints(Q, PS).map(p => p.id)")); };
  assert.deepEqual(f("ltr"), ["LTR262"]); assert.deepEqual(f("lord of the"), ["LTR262"]); assert.deepEqual(f("star tr"), ["TRK562", "TRK56"]);
  assert.deepEqual(f("trk 562"), ["TRK562"]); assert.deepEqual(f("#56"), ["TRK56", "EMN56", "TRK562"]);
  assert.deepEqual(f("eld"), ["ELD254", "EMN56"]); assert.deepEqual(f("zzz"), []); assert.equal(f("").length, PRINTS.length);
});
test("Add-card search: a set or number after the name finds that printing", async () => {
  const { run, ctx } = app(); ctx.SETS = SETS; const asked = [];
  ctx.FIND = q => { asked.push(q); return q === "island (set:trk) cn:562" ? [PRINTS[0]] : q === "island (set:ltr)" ? [PRINTS[2]] : []; };
  run("Cards.sets = async () => SETS; Cards.search = async q => FIND(q); Cards.named = async () => null; Cards.standard = async () => ({ id: 'standard' });");
  for (const [q, id] of [["island trk 562", "TRK562"], ["island ltr", "LTR262"], ["island lord of the rings", "LTR262"]]) {
    ctx.Q = q; assert.equal((await run("cardNameSearch(Q).then(r => pickPrint(r[0], Q))")).id, id, q);
  }
  ctx.Q = "island magic 2010"; assert.equal(plain(run("setReadings(Q, SETS)"))[0].sets[0], "M10");
});
test("Add-card search: a real card name is never read as a set", async () => {
  const { run, ctx } = app(); ctx.SETS = [{ code: "DRK", name: "The Dark" }]; const asked = [];
  ctx.FIND = q => { asked.push(q); return [{ id: "x", name: "Fear of the Dark" }]; };
  run("Cards.sets = async () => SETS; Cards.search = async q => FIND(q);");
  assert.equal((await run(`cardNameSearch("fear of the dark")`)).length, 1); assert.deepEqual(asked, ["fear of the dark"]);
});
test("Choose a printing: a land's printings past the first page are loaded too", async () => {
  const { run } = app();
  run(`let page = 0; Cards.fromScryfall = c => c; Cards.api = async () => (++page, { data: [{ id: page, name: "Island" }], has_more: page < 5, next_page: SCRY + "/p" + page });`);
  assert.equal(await run(`Cards.printings("Island").then(async ps => { await Cards.morePrintings(ps); return ps.length; })`), 5);
});

test("A card that shares its name with half of a two-part card (Wheel of Fortune)", async () => {
  const { run, ctx } = app(); const asked = [];
  const wheel = (set, usd, id = "w") => ({ id: set, oracle_id: id, name: id === "w" ? "Wheel of Fortune" : "Naktamun Lorespinner // Wheel of Fortune", set, collector_number: "1", prices: { usd } });
  ctx.NET = p => { const q = new URLSearchParams(p.split("?")[1]).get("q"); asked.push(q); const all = [wheel("soc", "1.85", "n"), wheel("3ed", "400.01"), wheel("lea", "3850")];
    return { data: q.startsWith("oracleid:w") ? all.slice(1) : q.startsWith('!"') ? all : [] }; };
  run("Cards.api = async p => NET(p); W = { id: 'vma', oracleId: 'w', name: 'Wheel of Fortune' };");
  assert.equal((await run("Cards.standard(W)")).id, "3ed");
  assert.deepEqual(plain(await run("Cards.printings(W)")).map(c => c.id), ["3ed", "lea"]);
  assert.deepEqual(plain(await run("Cards.printings('Wheel of Fortune')")).map(c => c.id), ["3ed", "lea"]);      // only a name to go by
  assert.equal(run(`rankByName("wheel of fortune", [{ name: "Naktamun Lorespinner // Wheel of Fortune" }, { name: "Wheel of Fortune" }])[0].name`), "Wheel of Fortune");
});

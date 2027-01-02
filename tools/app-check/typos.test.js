/* Searches forgive a missing apostrophe or accent and small typing mistakes ("gaeas youch" -> Gaea's Touch).
   Runs the web app's own code with a fake page, no network:  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const JS = path.join(__dirname, "../../app/js"), CASES = JSON.parse(fs.readFileSync(path.join(__dirname, "typo_cases.json"), "utf8"));

function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: () => null, setItem() {} },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx); ctx.NAMES = CASES.names;
  run("redraw = draw = deckRefresh = () => {}; Sync.soon = () => {}; Store._put = () => {};");
  return { run, ctx };
}
const plain = x => JSON.parse(JSON.stringify(x));
const card = name => ({ id: "id " + name, name, prices: { usd: 1 }, setCode: "TST", number: "1", typeLine: "Enchantment", colors: "G", legal: ["commander"], finishes: [] });

test("Names as typed: apostrophes, accents and spaces don't matter", () => {
  const { run, ctx } = app();
  for (const [q, name, rank] of CASES.ranks) { ctx.Q = q; ctx.N = name; assert.equal(run("nameRank(Q, N)"), CASES.webRanks[rank], `${q} / ${name}`); }
});
test("Close names: the shared cases (the Windows app and the sorter run the same ones)", () => {
  const { run, ctx } = app();
  for (const [q, want] of CASES.close) { ctx.Q = q; assert.deepEqual(plain(run("closeNames(Q, NAMES)")).slice(0, Math.max(1, want.length)), want, q); }
});
test("Search page: a misspelled name shows the closest cards and says so, with one extra lookup", async () => {
  const { run, ctx } = app(); const asked = []; ctx.CARD = card;
  ctx.FIND = q => { asked.push(q); return q.includes('!"Gaeas Touch"') || q.includes(`!"Gaea's Touch"`) ? [card("Gaea's Touch")] : []; };
  run(`Cards._names = NAMES; Cards.search = async q => FIND(q); Cards.named = async () => { throw new Error("no need to ask"); }; SR.q = "Gaeas youch";`);
  await run("runSearch()");
  assert.deepEqual(plain(run("SR.res.map(c => c.name)")), ["Gaea's Touch"]); assert.equal(asked.length, 2);
  assert.match(run("resultsBlock()"), /Nothing matches &quot;Gaeas youch&quot;|Nothing matches "Gaeas youch"/);
  assert.equal(plain(await run(`cardNameSearch("gaeas youch").then(r => [r.close, r[0].name])`))[1], "Gaea's Touch");
});
test("Search page: no guesses when the search itself failed, or for search syntax", async () => {
  const { run } = app();
  run(`Cards._names = NAMES; toast = () => {}; Cards.search = async () => { throw new Error("429"); }; Cards.named = async () => null; Cards.byNames = async () => { throw new Error("guessed"); }; SR.q = "gaeas youch";`);
  await run("runSearch()"); assert.equal(run("SR.res.length"), 0);
  run(`Cards.search = async () => []; SR.q = "t:youch";`); await run("runSearch()"); assert.equal(run("SR.res.length"), 0);
});
test("Library search: close names only when nothing matches as typed", () => {
  const { run, ctx } = app(); ctx.LINES = ["Gaea's Touch", "Gaea's Cradle", "Opt"].map((name, i) => ({ id: "i" + i, card_id: "c" + i, name, price: i, qty: 1, set_code: "TST", number: "1", type_line: "Instant" }));
  run(`for (const l of LINES) Store.data.items.set(l.id, l); Store.ver++;`);
  const find = q => { ctx.Q = q; return plain(run(`IB.q = Q; [ibRows("all").map(i => i.name), IB.close]`)); };
  assert.deepEqual(find("gaeas"), [["Gaea's Cradle", "Gaea's Touch"], false]);
  assert.deepEqual(find("gaeas youch"), [["Gaea's Touch"], true]);
  assert.deepEqual(find("zzzz"), [[], false]);
});
test("The phone's offline catalog: missing apostrophes, accents and typos", async () => {
  const { run, ctx } = app(), db = new DatabaseSync(":memory:");
  const cols = "id, name, lang, layout, set_code, collector_number, released_at, price_usd, legal, colors, type_line, promo_types, cmc, oracle_id, set_type, border_color, full_art, frame, frame_effects".split(", ");
  db.exec(`CREATE TABLE cards (${cols.join(", ")})`);
  const put = db.prepare(`INSERT INTO cards VALUES (${cols.map(() => "?").join(",")})`);
  CASES.names.forEach((n, i) => put.run("c" + i, n, "en", "normal", "tst", String(i), "2020-01-01", 1, "commander", "G", "Enchantment", "", 2, "o" + i, "expansion", "black", 0, "2015", ""));
  ctx.SQL = (q, a) => db.prepare(q).all(...a).map(r => ({ ...r }));
  run(`Cards.offline = () => true; Cards.sql = (q, a = []) => SQL(q, a); Cards.api = async () => null; Cards.sets = async () => [];`);
  const find = async q => { ctx.Q = q; await run("SR.q = Q; runSearch()"); return plain(run("SR.res.map(c => c.name)")); };
  assert.deepEqual((await find("Gaeas")).length, CASES.names.filter(n => n.startsWith("Gaea's")).length);
  assert.deepEqual(await find("gaeas youch"), ["Gaea's Touch"]); assert.deepEqual(await find("limduls vault"), ["Lim-Dûl's Vault"]);
  assert.equal((await find("eowyn"))[0], "Éowyn, Lady of Rohan");
  assert.equal((await run(`Cards.named("gaeas touch")`)).name, "Gaea's Touch");
  run(`FS.legal = ["modern"]`); assert.deepEqual(await find("gaeas youch"), []);                       // the other filters still count
});

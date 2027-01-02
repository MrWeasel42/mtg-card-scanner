/* Filter tags: several values in one filter, each "is" or "not", joined by "and" / "or". Checked three ways on the same cards:
   the query text, the card database search and the collection filter (cardMatches).
   With a real database too: CATALOG=path/to/catalog.sqlite node --test tools/app-check/tags.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const JS = path.join(__dirname, "../../app/js");
const COLS = "id oracle_id name set_code set_name set_type collector_number released_at rarity layout type_line colors color_identity border_color full_art finishes promo_types price_usd price_usd_foil price_usd_etched image_url lang tcgplayer_id cmc reserved legal game_changer banned frame frame_effects mana_cost oracle_text power toughness loyalty tokens edhrec_rank flavor_name artist".split(" ");
const CARDS = [
  { name: "Frog Noble", type_line: "Legendary Creature — Frog Noble", oracle_text: "Flying", mana_cost: "{1}{G}", power: "2", price_usd: 3, rarity: "rare", set_code: "aaa", artist: "Ann Lee" },
  { name: "Plain Frog", type_line: "Creature — Frog", oracle_text: "Draw a card.", mana_cost: "{G}", power: "1", price_usd: 1, rarity: "common", set_code: "bbb", artist: "Bo Ray" },
  { name: "Human Noble", type_line: "Legendary Creature — Human Noble", oracle_text: "", mana_cost: "{W}", power: "4", price_usd: 9, rarity: "mythic", set_code: "aaa", artist: "Ann Lee" },
  { name: "Sea Pirate", type_line: "Creature — Human Pirate", oracle_text: "Flying", mana_cost: "{U}", power: "3", price_usd: null, rarity: "uncommon", set_code: "ccc", artist: "Cy Fox" },
  { name: "Sewer Rat", type_line: "Creature — Rat", oracle_text: "", mana_cost: "{B}", power: "1", price_usd: 0.2, rarity: "common", set_code: "ccc", artist: "Bo Ray" },
  { name: "Old Box", type_line: "Artifact", oracle_text: "{T}: Draw a card.", mana_cost: "{2}", power: null, price_usd: 20, rarity: "rare", set_code: "bbb", artist: "Cy Fox" }];
function app(file) {
  const db = file ? new DatabaseSync(file, { readOnly: true }) : new DatabaseSync(":memory:");
  if (!file) { db.exec(`CREATE TABLE cards (${COLS.join(",")})`); const put = db.prepare(`INSERT INTO cards VALUES (${COLS.map(() => "?").join(",")})`);
    CARDS.forEach((x, i) => { const c = { id: "c" + i, oracle_id: "o" + i, set_name: "", set_type: "expansion", collector_number: String(i), released_at: "2020-01-01", layout: "normal", colors: "", color_identity: "", border_color: "black", full_art: 0, finishes: "nonfoil", promo_types: "", image_url: "x", lang: "en", cmc: 1, reserved: 0, legal: "commander", game_changer: 0, banned: "", frame_effects: "", edhrec_rank: 5, ...x }; put.run(...COLS.map(k => c[k] ?? null)); }); }
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, structuredClone, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0, PcCatalog: { sql: (q, a) => JSON.stringify(db.prepare(q).all(...JSON.parse(a))) }, WINAPP: true,
    fetch: async () => { throw new Error("no network in tests"); } });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "types_list", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "badges", "views_decks"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx); run("redraw = draw = () => {}; Store.cacheGet = async () => null; Store.cacheSet = () => {}; Cards._alts = []; Cards._newer = []");
  return { run };
}
const plain = x => JSON.parse(JSON.stringify(x));
/** Set the filters, then search the database and filter the same cards by hand: both must agree, and never need Scryfall. */
function found(run, set) {
  run(`FS = FS_DEFAULT(); ${set}; pendAll()`); const q = run("searchQuery(FS, '')");
  assert.equal(run(`Cards.local(${JSON.stringify(q)})`), true, q);
  const got = plain(run(`Cards.searchOffline(${JSON.stringify(q)}, true, 50).map(c => c.name)`)).sort();
  assert.deepEqual(plain(run(`Cards.searchOffline("", true, 50).filter(c => cardMatches(c, ${JSON.stringify(q)})).map(c => c.name)`)).sort(), got, "collection filter: " + q);
  return got;
}
const type = t => `FS.pend.type = "${t}"`;

test("Type line: and, or, not", () => {
  const { run } = app();
  assert.deepEqual(found(run, type("frog noble")), ["Frog Noble"]); assert.equal(run("searchQuery(FS, '')"), "t:frog t:noble");
  assert.deepEqual(found(run, type("frog noble") + "; FS.join['type:sub'] = 'or'"), ["Frog Noble", "Human Noble", "Plain Frog"]);
  assert.deepEqual(found(run, type("frog, noble") + "; pendAll(); FS.added[1].not = true"), ["Plain Frog"]);
  assert.deepEqual(found(run, type("frog noble") + "; FS.join['type:sub'] = 'or'; pendAll(); FS.added[1].not = true"), ["Frog Noble", "Old Box", "Plain Frog", "Sea Pirate", "Sewer Rat"]);
  assert.deepEqual(plain(run("tagWords(FS)")), ["Frog or not Noble"]);
  assert.deepEqual(found(run, type("legendary frog noble") + "; FS.join['type:sub'] = 'or'"), ["Frog Noble", "Human Noble"]);      // groups always go together
});
test("A type is a whole word: Rat isn't Pirate, and words that aren't types still match a part", () => {
  const { run } = app();
  assert.deepEqual(found(run, type("rat")), ["Sewer Rat"]); assert.deepEqual(found(run, type("pirat")), ["Sea Pirate"]);
  assert.deepEqual(plain(run(`typeWords("Legendary time lord, creature").map(x => x[0])`)), ["Legendary", "Time Lord", "Creature"]);
  assert.deepEqual(plain(run(`typeHits("ins").slice(0, 2)`)).map(x => x.slice(0, 2)), [["Instant", "Type"], ["Insect", "Subtype"]]);
});
test("The other filters take several values too", () => {
  const { run } = app();
  assert.deepEqual(found(run, "addFilter('rarity', 'Rare', 'r:rare'); addFilter('rarity', 'Mythic', 'r:mythic')"), ["Frog Noble", "Human Noble", "Old Box"]);
  assert.deepEqual(found(run, "addFilter('rarity', 'Rare', 'r:rare'); FS.added[0].not = true"), ["Human Noble", "Plain Frog", "Sea Pirate", "Sewer Rat"]);
  assert.deepEqual(found(run, "addFilter('set', 'A', 's:aaa'); addFilter('set', 'B', 's:bbb')"), ["Frog Noble", "Human Noble", "Old Box", "Plain Frog"]);
  assert.deepEqual(found(run, "FS.pend.oracle = 'Flying'; pendAll(); FS.pend.oracle = 'Draw a card'; FS.join.oracle = 'or'"), ["Frog Noble", "Old Box", "Plain Frog", "Sea Pirate"]);
  assert.deepEqual(found(run, "FS.pend.oracle = 'Flying'; pendAll(); FS.added[0].not = true"), ["Human Noble", "Old Box", "Plain Frog", "Sewer Rat"]);      // cards without text too
  assert.deepEqual(found(run, "FS.pend.artist = 'Ann Lee'; pendAll(); FS.pend.artist = 'Bo'"), ["Frog Noble", "Human Noble", "Plain Frog", "Sewer Rat"]);
  assert.deepEqual(found(run, "FS.pend.mana = '1g'"), ["Frog Noble"]);
});
test("Price and stats: ranges, either one, and not", () => {
  const { run } = app(), stat = v => `FS.stat = 'pow'; FS.pend.stat = '${v}'; pendAll()`;
  assert.deepEqual(found(run, stat("2-3")), ["Frog Noble", "Sea Pirate"]);
  assert.deepEqual(found(run, stat("2-3") + "; FS.added[0].not = true"), ["Human Noble", "Old Box", "Plain Frog", "Sewer Rat"]);
  assert.deepEqual(found(run, stat("2") + ";" + stat("4")), ["Frog Noble", "Human Noble"]);                          // can't be both, so "or"
  assert.deepEqual(found(run, stat("2-3") + ";" + stat("4+") + "; FS.join.stat = 'or'"), ["Frog Noble", "Human Noble", "Sea Pirate"]);
  assert.deepEqual(found(run, "FS.pend.price = '2-10'; pendAll(); FS.added[0].not = true"), ["Old Box", "Plain Frog", "Sea Pirate", "Sewer Rat"]);
});
test("Your own tags on your copies", () => {
  const { run } = app(); run("FS = FS_DEFAULT(); FS.pend.mytag = 'traded, foil'; pendAll()"); const fit = (...t) => run(`myTagsFit(FS, ${JSON.stringify(t)})`);
  assert.equal(run("searchQuery(FS, '')"), ""); assert.deepEqual([fit("traded"), fit("Traded", "foil")], [false, true]);
  run("tagJoinFlip('mytag')"); assert.deepEqual([fit("traded"), fit("other"), fit()], [true, false, false]);
  run("FS.added = [FS.added[0]]; tagNot(0)"); assert.deepEqual([fit("traded"), fit()], [false, true]);
});
test("Filters saved before there were tags still load", () => {
  const { run } = app(); run(`FS = oldFilters({ type: "Legendary frog", artist: "Ann Lee", added: [{ sec: "set", label: "Not Set B", q: "-s:bbb" }] })`);
  assert.equal(run("searchQuery(FS, '')"), '-s:bbb t:legendary t:frog a:"Ann Lee"'); assert.deepEqual(plain(run("tagWords(FS)")).sort(), ["Ann Lee", "Frog", "Legendary", "not Set B"]);
});
test("Reprint sets inside a group are looked up for the collection", () => {
  const { run } = app(); run("IB.fs = FS = FS_DEFAULT(); addFilter('set', 'A', 'in:aaa'); addFilter('set', 'B', 'in:bbb'); tagJoinFlip('set:in')");
  assert.equal(run("ibQuery()"), "(in:aaa or in:bbb)"); assert.deepEqual(plain(run("ibInSets()")), ["aaa", "bbb"]);
});
test("Clear filters empties everything but the sort", () => {
  const { run } = app(); run("route = { v: 'search' }; FS = FS_DEFAULT()"); assert.equal(run("anyFilters()"), false);
  for (const set of ["FS.pend.oracle = 'fly'", "FS.ncol = [2, 5]", "FS.legal = ['modern']", "FS.adv = 'otag:ramp'", "addFilter('rarity', 'Rare', 'r:rare')"]) {
    run(`FS.sort = 'usd'; FS.dir = 'desc'; ${set}`); assert.equal(run("anyFilters()"), true, set); run("clearFilters()"); assert.equal(run("anyFilters()"), false, set); assert.equal(run("searchQuery(FS, '') + FS.sort + FS.dir"), "usddesc"); }
  run("route = { v: 'cfilter' }; IB.f.cond = ['Damaged']"); assert.equal(run("anyFilters()"), true); run("clearFilters()"); assert.equal(run("anyFilters() || IB.f.cond.length > 0"), false);
});
test("The filter button works with a name typed, and the name and filters go together", async () => {
  const { run } = app(); run("route = { v: 'search' }; FS = SEARCH_FS = FS_DEFAULT(); SR.q = 'noble'; var toasts = []; toast = t => toasts.push(t); Cards.named = async () => null"); await run("runSearch()");
  const names = () => plain(run("SR.res.map(c => c.name)")).sort(); assert.deepEqual(names(), ["Frog Noble", "Human Noble"]); assert.equal(run("showingResults()"), true);
  run("toggleFilters()"); assert.equal(run("showingResults()"), false); assert.match(run("V.search()"), /Type line/);
  run("FS.pend.type = 'frog'; applyFilters()"); await new Promise(r => setTimeout(r, 30)); assert.deepEqual(names(), ["Frog Noble"]); assert.equal(run("showingResults()"), true); assert.match(run("V.search()"), /Frog <span class="x">/);
  run("toggleFilters(); SR.q = ''; clearFilters(); applyFilters()"); assert.match(run("toasts.pop()"), /Pick a filter/); assert.equal(run("showingResults()"), false);
  run("SR.q = 'noble'; FS.pend.type = 'rat'; applyFilters()"); await new Promise(r => setTimeout(r, 30)); assert.match(run("V.search()"), /none of them fit your filters/);
  run("chipOff(0)"); await new Promise(r => setTimeout(r, 30)); assert.deepEqual(names(), ["Frog Noble", "Human Noble"]);
  run("FS.pend.type = 'frog'; pendAll(); clearName()"); await new Promise(r => setTimeout(r, 30)); assert.deepEqual(names(), ["Frog Noble", "Plain Frog"]);      // the X leaves the filters on
});
test("Numbers that can't be read stay in the box, and ranges can be typed any way round", () => {
  const { run } = app(); run("toast = () => {}; FS = FS_DEFAULT(); FS.pend.price = 'cheap'"); assert.equal(run("pendAll()"), false); assert.equal(run("FS.pend.price + FS.added.length"), "cheap0");
  const q = (v, op = "=") => run(`FS = FS_DEFAULT(); FS.op.price = "${op}"; FS.pend.price = "${v}"; pendAll(); searchQuery(FS, "")`);
  assert.deepEqual([q("$2 - $10"), q("10-2"), q("2 to 10", "<"), q("5+"), q("<=3"), q("1,000"), q("2-10", "!=")], ["usd>=2 usd<=10", "usd>=2 usd<=10", "usd>=2 usd<=10", "usd>=5", "usd<=3", "usd=1000", "(-usd>=2 or -usd<=10)"]);
});
test("Mana costs: any order, and at least that much generic mana; number of colors is part of the search", () => {
  const { run } = app(), fits = (cost, v) => run(`cardMatches({ manaCost: "${cost}" }, "m:${v}")`);
  assert.deepEqual([fits("{3}{G}{W}", "{W}{G}"), fits("{3}{G}{W}", "{2}{G}"), fits("{1}{G}", "{2}"), fits("{G}", "{G}{G}"), fits("{G}{G}", "2GG")], [true, true, false, false, false]);
  assert.deepEqual(found(run, "FS.pend.mana = '{G}{1}'"), ["Frog Noble"]);
  assert.equal(run("FS = FS_DEFAULT(); FS.ncol = [2, 5]; searchQuery(FS, '')"), "c>=2"); assert.equal(run("FS.ncol = [1, 1]; fsColor('W'); fsColor('C'); searchQuery(FS, '')"), "c=c c=1");
  assert.equal(found(run, "FS.ncol = [0, 0]").length, 6); assert.equal(found(run, "FS.ncol = [1, 5]").length, 0);
  assert.deepEqual(plain(run("Cards.searchOffline('in:bbb', true, 9).map(c => c.name)")).sort(), ["Old Box", "Plain Frog"]);
});
test("The real database: counts add up", { skip: !process.env.CATALOG && "no CATALOG" }, () => {
  const { run } = app(process.env.CATALOG), n = q => run(`Cards.searchOffline(${JSON.stringify(q)}, true, 99999).length`);
  const [f, o, both, any, not] = ["t:frog", "t:noble", "t:frog t:noble", "(t:frog or t:noble)", "t:frog -t:noble"].map(n); console.log({ f, o, both, any, not });
  // Scryfall's own counts for finished sets, Jan 2 2027
  const sets = Object.fromEntries(["s:blb c>=2", "s:blb c=2", "s:blb c<=1", "s:blb m:{1}{G}", "s:blb m:{W}{G}", "s:blb pow=0", "s:blb c=c", "s:blb o:flying"].map(q => [q, n(q)])); console.log(sets);
  assert.deepEqual(Object.values(sets), [41, 38, 238, 41, 5, 4, 27, 32]);
  assert.equal(any, f + o - both); assert.equal(not, f - both); assert.ok(n("t:rat") < n("t:pirat") + n("t:rat"));
});

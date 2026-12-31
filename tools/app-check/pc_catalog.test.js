/* The web pages inside the Windows app search the card database on that PC, and ask Scryfall only for what it can't know.
   With a real database too: CATALOG=path/to/catalog.sqlite node --test tools/app-check/pc_catalog.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const JS = path.join(__dirname, "../../app/js");
const COLS = "id oracle_id name set_code set_name set_type collector_number released_at rarity layout type_line colors color_identity border_color full_art finishes promo_types price_usd price_usd_foil price_usd_etched image_url lang tcgplayer_id cmc reserved legal game_changer banned frame frame_effects mana_cost oracle_text power toughness loyalty tokens edhrec_rank flavor_name".split(" ");
const card = x => ({ oracle_id: "o-" + x.name, set_code: "aaa", set_name: "Set A", set_type: "expansion", collector_number: "1", released_at: "2020-01-01", rarity: "rare", layout: "normal", type_line: "Creature", colors: "", color_identity: "", border_color: "black", full_art: 0,
  finishes: "nonfoil,foil", promo_types: "", price_usd: 1, image_url: "x", lang: "en", cmc: 1, reserved: 0, legal: "commander,legacy", game_changer: 0, banned: "", frame_effects: "", oracle_text: "", edhrec_rank: 5, ...x });
function small() {
  const db = new DatabaseSync(":memory:"); db.exec(`CREATE TABLE cards (${COLS.join(",")})`);
  const put = db.prepare(`INSERT INTO cards VALUES (${COLS.map(() => "?").join(",")})`);
  for (const x of [{ id: "sw", name: "Street Wraith", color_identity: "B", cmc: 5 }, { id: "sw2", name: "Street Wraith", color_identity: "B", cmc: 5, border_color: "borderless", price_usd: 0.1, released_at: "2024-01-01", collector_number: "2" },
    { id: "ice", name: "Sword of Fire and Ice", type_line: "Artifact" }, { id: "g", name: "Street Goblin", color_identity: "R", finishes: "nonfoil" }]) { const c = card(x); put.run(...COLS.map(k => c[k] ?? null)); }
  return db;
}
function app(db, { names = [], answer = () => ({ data: [] }) } = {}) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const sent = [], pc = { down: false, asked: 0, sql(q, args) { pc.asked++; if (pc.down) throw new Error("503"); return JSON.stringify(db.prepare(q).all(...JSON.parse(args))); } };
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0, PcCatalog: pc, WINAPP: true,
    fetch: async (u, o) => { u = decodeURIComponent(u); if (!u.includes("api.scryfall.com")) return { ok: false, status: 404 }; if (!u.includes("/catalog/")) sent.push(u + (o?.body || "")); return { ok: true, status: 200, json: async () => u.includes("/catalog/") ? { data: names } : answer(u) }; } });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx); run("Store.cacheGet = async () => null; Store.cacheSet = () => {}; Cards._alts = []; Cards.sets = async () => []");
  return { run, sent, pc };
}
const deck = q => `cardNameSearch(${JSON.stringify(q)}, 60, "commander", "id<=ubr")`, names = cs => Array.from(cs, c => c.name);
test("Deck search, printings and the standard printing never ask Scryfall", async () => {
  const { run, sent } = app(small());
  assert.deepEqual(names(await run(deck("street"))), ["Street Goblin", "Street Wraith"]);
  assert.deepEqual(names(await run(deck("sword of fire and ice"))), ["Sword of Fire and Ice"]);
  assert.deepEqual(names(await run(deck("stret wraith"))), ["Street Wraith"]);      // misspelled
  assert.equal((await run(`Cards.standard({ name: "Street Wraith" })`)).id, "sw");       // not the cheaper borderless one
  assert.equal((await run(`Cards.printings("Street Wraith")`)).length, 2); assert.equal((await run(`Cards.get("sw")`)).edhrecRank, 5);
  assert.deepEqual(sent, []);
});
test("A card newer than the database is found on Scryfall, once", async () => {
  const { run, sent } = app(small(), { names: ["Street Wraith", "Brand New Dragon"], answer: () => ({ data: [{ id: "n", name: "Brand New Dragon", color_identity: ["R"], legalities: { commander: "legal" } }] }) });
  await run("Cards.loadNewer()"); assert.deepEqual(names(await run(deck("brand new"))), ["Brand New Dragon"]); await run(deck("brand new d")); await run(deck("street"));
  assert.equal(sent.length, 1);
});
test("Searches the database can't do go to Scryfall", async () => {
  const { run, sent } = app(small());
  for (const q of ["otag:ramp", "t:elf or t:goblin", "f:brawl", "lang:ja", "o:/draw .* card/", "a:guay", "c:red"]) assert.equal(run(`Cards.local(${JSON.stringify(q)})`), false, q);
  for (const q of ["t:elf c>=g mv<=3", "is:foil", "f:commander id<=ubr", "s:ltr", "r>=rare usd<=5", "fire and ice"]) assert.equal(run(`Cards.local(${JSON.stringify(q)})`), true, q);
  await run(`Cards.search("otag:ramp")`); assert.equal(sent.length, 1);
  assert.deepEqual(names(await run(`Cards.search("street is:foil")`)), ["Street Wraith"]);
});
test("If the PC's database can't be read, the search says so and the next one asks Scryfall", async () => {
  const { run, sent, pc } = app(small(), { answer: () => ({ data: [{ id: "sw", name: "Street Wraith" }] }) });
  await run(deck("street")); pc.down = true; assert.equal((await run(deck("wraith"))).lost, true);
  assert.deepEqual(names(await run(deck("wraith"))), ["Street Wraith"]); assert.ok(sent.length > 0);
});
test("The collection's daily prices still come from Scryfall", async () => {
  const { run, sent } = app(small(), { answer: () => ({ data: [{ id: "sw", name: "Street Wraith", prices: { usd: "9.00" } }] }) });
  assert.equal((await run(`Cards.getMany(["sw"])`)).get("sw").prices.usd, 1); assert.equal(sent.length, 0);
  assert.equal((await run(`Cards.getMany(["sw"], { today: true })`)).get("sw").prices.usd, 9);
});
test("Legal in Brawl isn't guessed from a database that doesn't have it", async () => {
  const { run } = app(small());
  assert.equal(run(`legalIn(Cards.fromRow({ legal: "commander" }), "brawl")`), true); assert.equal(run(`legalIn(Cards.fromRow({ legal: "commander" }), "modern")`), false);
  assert.equal(run(`legalIn(Cards.fromRow({ legal: "commander", legal_more: "" }), "brawl")`), false);
});
if (process.env.CATALOG) test("Real database: speed", async () => {
  const { run, sent, pc } = app(new DatabaseSync(process.env.CATALOG, { readOnly: true })); await run("Cards.names()");
  for (const q of ["st", "street", "street wraith", "badlands", "sol ring", "a", "lightnig bolt", "sword of fire and ice"]) {
    const t = performance.now(), n = pc.asked, r = await run(deck(q)), t2 = performance.now(); await run(`Cards.standards(${JSON.stringify(r)})`);
    console.log(q.padEnd(24), r.length, "cards", Math.round(t2 - t), "ms,", pc.asked - n, "lookups, standard printings", Math.round(performance.now() - t2), "ms:", names(r).slice(0, 3).join("; "));
  }
  assert.deepEqual(sent, []);
});
test("One result per card, its newest regular printing, also with card data that names a two-sided printing twice", async () => {
  const db = small(), put = db.prepare(`INSERT INTO cards VALUES (${COLS.map(() => "?").join(",")})`), T = "Overgrown Tomb";
  for (const x of [{ id: "two", name: `${T} // ${T}`, layout: "reversible_card", border_color: "borderless", released_at: "2026-01-23", oracle_text: "Pay 2 life.\n//\nPay 2 life." }, { id: "new", name: T, released_at: "2026-11-13", collector_number: "289", promo_types: "universesbeyond" },
    { id: "show", name: T, released_at: "2026-11-13", collector_number: "100", full_art: 1, frame_effects: "showcase", price_usd: 9 }, { id: "old", name: T, released_at: "2012-10-05" }]) { const c = card({ ...x, oracle_id: "tomb" }); put.run(...COLS.map(k => c[k] ?? null)); }
  const { run } = app(db);
  for (const sort of ["name", "usd"]) assert.deepEqual(Array.from(await run(`Cards.search("overgrown tomb", { sort: "${sort}", dir: "desc" })`), c => c.id), ["new"]);
  const ps = Array.from(await run(`Cards.printings({ name: "${T}", oracleId: "tomb" })`)), two = ps.find(c => c.id === "two");
  assert.equal(ps.length, 4); assert.deepEqual([two.name, two.oracleText], [T, "Pay 2 life."]);
});

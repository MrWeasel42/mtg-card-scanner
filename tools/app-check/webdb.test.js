/* The website's small card database gives the pages the same rows as the full one. Needs `npm ci` in app/.  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const APP = path.join(__dirname, "../../app"), lib = path.join(APP, "node_modules/sql.js");
test("Every column comes back as it was, and a card is found by its id", { skip: !fs.existsSync(lib) && "sql.js isn't installed" }, async () => {
  const SQL = await require(lib)(), { makeWebDb } = await import(path.join(APP, "webdb.mjs")), full = new SQL.Database();
  const cols = "id oracle_id name type_line colors color_identity cmc reserved legal legal_more game_changer banned mana_cost oracle_text power toughness loyalty edhrec_rank layout set_name set_type released_at rarity finishes promo_types frame border_color frame_effects lang artist tokens flavor_name set_code collector_number full_art price_usd price_usd_foil price_usd_etched price_eur price_eur_foil tcgplayer_id image_url".split(" ");
  full.run(`CREATE TABLE cards (${cols.join(", ")}); CREATE TABLE meta (key, value); INSERT INTO meta VALUES ('scryfall_updated_at', '2026-12-31')`);
  const id = n => `9aeb44e0-2257-444a-b805-7e939ca5f6f${n}`, base = Object.fromEntries(cols.map(c => [c, null]));
  const rows = [{ ...base, id: id(1), oracle_id: id(9), name: "Sol Ring", cmc: 1, legal: "commander", oracle_text: "{T}: Add {C}{C}.", colors: "", lang: "en", artist: "7", set_code: "ltc", collector_number: "0284", price_usd: 1.5, image_url: `https://cards.scryfall.io/normal/front/9/a/${id(1)}.jpg?1790002213` },
    { ...base, id: id(2), oracle_id: id(9), name: "Sol Ring", cmc: 1, legal: "commander", oracle_text: "{T}: Add {C}{C}.", colors: "", lang: "en", set_code: "c21", collector_number: "263", image_url: `https://cards.scryfall.io/normal/back/9/a/${id(2)}.jpg` }, { ...base, id: id(3), name: "No picture", lang: "ja" }];
  for (const r of rows) full.run(`INSERT INTO cards VALUES (${cols.map(() => "?")})`, cols.map(c => r[c]));
  const ctx = vm.createContext({ console, WebAssembly, setTimeout, PCCAT: null, Cards: { loadNewer() {} } });
  vm.runInContext(fs.readFileSync(path.join(APP, "js/webcat.js"), "utf8") + ";globalThis.WebCat = WebCat", ctx); ctx.WebCat.use(new SQL.Database(makeWebDb(SQL, full).bytes));
  const ask = (q, ...a) => JSON.parse(ctx.PCCAT.sql(q, JSON.stringify(a)));
  for (const r of rows) assert.deepEqual(ask("SELECT * FROM cards WHERE id = ?", r.id).map(x => Object.fromEntries(cols.map(c => [c, x[c]]))), [r]);
  assert.equal(ask("SELECT * FROM cards WHERE id IN (?,?)", id(1), id(3)).length, 2);
  assert.equal(ask("SELECT name FROM cards WHERE rowid IN (SELECT rid FROM (SELECT rowid AS rid, MIN(cmc) FROM cards WHERE oracle_id = ? GROUP BY oracle_id))", id(9)).length, 1);
});

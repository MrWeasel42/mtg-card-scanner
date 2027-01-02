/* Importing a collection: a sample of each app's file ends up as the right printings.  node --test tools/app-check/
   LIVE=1 looks the cards up on Scryfall for real instead of in the few cards below. */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js"), LIVE = !!process.env.LIVE;
// [id, name, set, set name, number, finishes, language, tcgplayer id]
const DB = [["ulg60", "Phyrexian Defiler", "ulg", "Urza's Legacy", "60", ["nonfoil", "foil"], "en", 6359], ["bolt2x2", "Lightning Bolt", "2x2", "Double Masters 2022", "117", ["nonfoil", "foil"]], ["bolta", "Lightning Bolt", "lea", "Limited Edition Alpha", "161", ["nonfoil"]],
  ["umara", "Umara Wizard // Umara Skyfalls", "znr", "Zendikar Rising", "86", ["nonfoil", "foil"]], ["ncc", "Sol Ring", "ncc", "New Capenna Commander", "379", ["nonfoil"]], ["solc21", "Sol Ring", "c21", "Commander 2021", "263", ["nonfoil"]],
  ["ring", "The One Ring", "ltr", "The Lord of the Rings: Tales of Middle-earth", "246", ["nonfoil", "foil"]], ["lim", "Lim-Dûl's Vault", "all", "Alliances", "107", ["nonfoil"]], ["snc", "Raffine, Scheming Seer", "snc", "Streets of New Capenna", "213", ["nonfoil", "foil"]]]
  .map(([id, name, set, set_name, collector_number, finishes, lang = "en", tcgplayer_id]) => ({ id: id.padEnd(8, "0").replace(/[^0-9a-f]/g, "a") + "-0000-0000-0000-000000000000", oracle_id: "o" + name, name, set, set_name, collector_number, finishes, lang, tcgplayer_id, prices: { usd: "1.00", usd_foil: "2.00" } }));
const ID = n => DB.find(c => c.set === n).id;
let asked = 0;
async function fake(url, opts) {
  const u = new URL(url), ok = d => ({ ok: true, status: 200, json: async () => d }), none = { ok: false, status: 404 }, lc = s => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");      // Scryfall ignores accents too
  asked++;
  if (u.pathname === "/sets") return ok({ data: [...new Map(DB.map(c => [c.set, { code: c.set, name: c.set_name, card_count: 9, set_type: "x" }])).values()] });
  if (u.pathname === "/cards/collection") { const data = [], not_found = []; const ids = JSON.parse(opts.body).identifiers; assert.ok(ids.length <= 75);
    for (const i of ids) { const c = DB.find(c => i.id ? c.id === i.id : i.name ? c.name.split(" // ").some(n => lc(n) === lc(i.name)) && (!i.set || c.set === i.set) : c.set === i.set && c.collector_number === i.collector_number); c ? data.push(c) : not_found.push(i); }
    return ok({ data, not_found }); }
  if (u.pathname.startsWith("/cards/tcgplayer/")) { const c = DB.find(c => c.tcgplayer_id === +u.pathname.split("/").pop()); return c ? ok(c) : none; }
  if (u.pathname === "/cards/named") { const c = DB.find(c => lc(c.name).startsWith(lc(u.searchParams.get("fuzzy")).slice(0, 8))); return c ? ok(c) : none; }
  if (u.pathname === "/cards/search") return none;
  throw new Error("unexpected " + url);
}
function app(net = LIVE ? (u, o) => fetch(u, { ...o, headers: { ...o?.headers, "User-Agent": "card-import-test/1.0", Accept: "application/json" } }) : fake) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true }), ls = new Map();
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v) },
    crypto: globalThis.crypto, setTimeout: (f, ms) => setTimeout(f, LIVE ? ms : 0), clearTimeout, setInterval() {}, fetch: net, URL, TextDecoder, addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "wish_got", "import", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "views_extra", "opened"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`redraw = draw = () => {}; Sync.soon = Sync.run = () => {}; Store._put = () => {}; Store.cacheSetMany = () => {}; closeSheet = () => {}; toast = () => {}; snapValue = () => {}; var shown = "", tap;
    sheet = (h, on) => { shown = h; tap = a => on({ target: { closest: s => s.includes("data-a") ? { dataset: { a } } : null } }); }; ${LIVE ? "" : "Cards.turn = async () => {};"}`);
  return { ctx, run, async load(text) { ctx.T = text; const r = await run(`(async () => { const r = importRead(T); r.key = "k"; if (!r.fatal) { await importFind(r); r.n = await importAdd(r); } return r; })()`); return r; },
    rows: () => JSON.parse(run(`JSON.stringify(Store.rows("items"))`)).map(i => [i.qty, i.name, i.set_code, i.number, i.finish, i.condition, i.lang]) };
}
const BOLT = ["Lightning Bolt", "2X2", "117"], DEF = ["Phyrexian Defiler", "ULG", "60"];
const FILES = {
  Moxfield: [`"Count","Tradelist Count","Name","Edition","Condition","Language","Foil","Tags","Last Modified","Collector Number","Alter","Proxy","Purchase Price"
"2","2","Lightning Bolt","2x2","Good (Lightly Played)","Japanese","foil","","2025-01-05 10:00:00.000000","117","False","False","1.50"
"1","1","Umara Wizard // Umara Skyfalls","znr","Near Mint","English","","","2025-01-05 10:00:00.000000","86","False","False",""
"1","1","Sol Ring","c21","Near Mint","English","","","2025-01-05 10:00:00.000000","263","False","True",""`,
    [[2, ...BOLT, "foil", "Lightly Played", "ja"], [1, "Umara Wizard // Umara Skyfalls", "ZNR", "86", "nonfoil", "Near Mint", "en"]], 1],
  "Dragon Shield": [`"sep=,"
Folder Name,Quantity,Trade Quantity,Card Name,Set Code,Set Name,Card Number,Condition,Printing,Language,Price Bought,Date Bought,LOW,MID,MARKET
Red stuff,3,0,Lightning Bolt,2X2,Double Masters 2022,117,LightPlayed,Foil,English,0.00,2024-02-03,1,2,3
Red stuff,1,0,Phyrexian Defiler,ULG,Urza's Legacy,60,NearMint,Normal,English,2.25,2024-02-03,1,2,3`,
    [[3, ...BOLT, "foil", "Lightly Played", "en"], [1, ...DEF, "nonfoil", "Near Mint", "en"]], 0],
  TCGplayer: [`Quantity,Name,Simple Name,Set,Card Number,Set Code,Printing,Condition,Language,Rarity,Product ID,SKU
1,Phyrexian Defiler,Phyrexian Defiler,Urza's Legacy,60,XXX,Normal,Near Mint,English,Uncommon,6359,19855
2,Lightning Bolt (0117),Lightning Bolt,Double Masters 2022,117,2X2,Foil,Moderately Played Foil,English,Uncommon,1,1`,
    [[1, ...DEF, "nonfoil", "Near Mint", "en"], [2, ...BOLT, "foil", "Moderately Played", "en"]], 0],
  Deckbox: [`Count,Tradelist Count,Name,Edition,Edition Code,Card Number,Condition,Language,Foil,Signed,Artist Proof,Altered Art,Misprint,Promo,Textless,Printing Id,Printing Note,Tags,My Price
4,0,Lightning Bolt,Double Masters 2022,2x2,117,Played,English,,,,,,,,,,,$0.00
1,0,Sol Ring,Commander: Streets of New Capenna,,379,Near Mint,English,,,,,,,,,,,$0.00`,
    [[4, ...BOLT, "nonfoil", "Moderately Played", "en"], [1, "Sol Ring", "NCC", "379", "nonfoil", "Near Mint", "en"]], 0],
  Archidekt: [`Quantity,Name,Finish,Condition,Date Added,Language,Purchase Price,Tags,Edition Name,Edition Code,Multiverse Id,Scryfall ID,Collector Number
1,Lightning Bolt,Foil,NM,2024-02-03,EN,,,Double Masters 2022,2x2,1,,117`, [[1, ...BOLT, "foil", "Near Mint", "en"]], 0],
  "Delver Lens": [`Name,Edition code,Collector's number,Foil,QuantityX,Scryfall ID
Lightning Bolt,2X2,117,Foil,2x,
Phyrexian Defiler,ULG,060,,1x,`, [[2, ...BOLT, "foil", "Near Mint", "en"], [1, ...DEF, "nonfoil", "Near Mint", "en"]], 0],
  EchoMTG: [`Reg Qty,Foil Qty,Name,Set,Acquired,Language\n2,1,Lightning Bolt,Double Masters 2022,01/02/2024,EN`, [[2, ...BOLT, "nonfoil", "Near Mint", "en"], [1, ...BOLT, "foil", "Near Mint", "en"]], 0],
  MTGGoldfish: [`Card,Set ID,Set Name,Quantity,Foil,Variation\nLightning Bolt,2X2,Double Masters 2022,2,REGULAR,""`, [[2, ...BOLT, "nonfoil", "Near Mint", "en"]], 0],
  "": [`export_type;scryfall_uuid;set_code;quantity;foil_quantity;card_name;set_name;cardMarketId;english_card_name;lang;collector_number\r\ncard;;znr;2;0;Umara Wizard // Umara Skyfalls;Zendikar Rising;495049;Umara Wizard // Umara Skyfalls;EN;86\r\n`,
    [[2, "Umara Wizard // Umara Skyfalls", "ZNR", "86", "nonfoil", "Near Mint", "en"]], 0],
  list: [`Deck\n4 Lightning Bolt (2X2) 117 *F*\n\nSideboard\n1x Phyrexian Defiler [ULG] 60`, [[4, ...BOLT, "foil", "Near Mint", "en"], [1, ...DEF, "nonfoil", "Near Mint", "en"]], 0],
};
for (const [name, [text, want, skips]] of Object.entries(FILES)) test(`a ${name || "semicolon"} file`, async () => {
  const a = app(), r = await a.load(text); assert.equal(r.fatal, ""); assert.equal(r.app, name); assert.deepEqual(a.rows(), want); assert.equal(r.skipped.length, skips); assert.ok(r.rows.every(x => !x.guess));
});
if (!LIVE) {
  test("ManaBox: by Scryfall ID, into its binders, prices and all", async () => {
    const a = app(); await a.load(`Name,Set code,Set name,Collector number,Foil,Rarity,Quantity,ManaBox ID,Scryfall ID,Purchase price,Misprint,Altered,Condition,Language,Purchase price currency,Binder Name,Binder Type
"Raffine, Scheming Seer",SNC,Streets of New Capenna,213,foil,rare,1,1,${ID("snc")},3.5,false,false,near_mint,en,USD,Esper,binder
Lightning Bolt,2X2,,117,normal,rare,1,1,${ID("2x2")},3.5,false,true,light_played,de,EUR,Want,wishlist`);
    const r = JSON.parse(a.run(`JSON.stringify(Store.rows("items").map(i => [i.name, i.finish, i.purchase_price, i.lang, i.altered, i.condition, folderName(i.folder_id), isWish(i)]))`));
    assert.deepEqual(r, [["Raffine, Scheming Seer", "foil", 3.5, "en", false, "Near Mint", "Esper", false], ["Lightning Bolt", "nonfoil", null, "de", true, "Lightly Played", "Want", true]]);
  });
  test("our own export comes back the same", async () => {
    const a = app(); await a.load(FILES.Moxfield[0]); const before = a.rows();
    const csv = a.run(`(() => { let t; const d = download; download = (n, x) => t = x; exportRows(Store.rows("items")); download = d; for (const i of Store.rows("items")) Store.remove("items", i.id); return t; })()`);
    const r = await a.load(csv); assert.equal(r.app, "Schmidt TCG"); assert.deepEqual(a.rows(), before);
  });
  test("a copy with a price never changes the copies you have, and undo takes back only what came in", async () => {
    const a = app(), csv = p => `Name,Set code,Collector number,Quantity,Purchase price,Binder name\nSol Ring,C21,263,2,${p},New one`;
    await a.load("4 Sol Ring (C21) 263"); await a.load(csv(9)); const get = () => JSON.parse(a.run(`JSON.stringify(Store.rows("items").map(i => [i.qty, i.purchase_price]))`));
    assert.deepEqual(get(), [[4, null], [2, 9]]); await a.load("3 Sol Ring (C21) 263"); assert.deepEqual(get(), [[7, null], [2, 9]]);
    assert.equal(a.run("importUndo()"), 3); assert.deepEqual(get(), [[4, null], [2, 9]]); assert.equal(a.run("importUndo()"), 0);
    await a.load(csv(5).replace("New one", "Other")); a.run("importUndo()"); assert.deepEqual(a.run(`folders().map(f => f.name).join()`), "New one");
  });
  test("a wrong number or an unknown set still finds the card, and says it's a guess", async () => {
    const a = app(), r = await a.load(`Name,Set,Number,Quantity\nLightning Bolt,LEA,117,1\nLim-Dul's Vault,Made up set,3,1\nPhyrexian Defiler,Double Masters 2022,117,1\nPhyrexian Defilr,,,1\nQwertyuiop,ZZZ,1,1`);
    assert.deepEqual(r.rows.map(x => [x.c.name, x.c.setCode, x.guess]), [["Lightning Bolt", "LEA", "number"], ["Lim-Dûl's Vault", "ALL", "set"], ["Phyrexian Defiler", "ULG", "set"], ["Phyrexian Defiler", "ULG", "none"]]);
    assert.equal(r.skipped[0].line, 6); assert.match(r.skipped[0].reason, /ZZZ #1/);
  });
  test("TCGplayer without its header line, other games' cards, and odd quantities", async () => {
    const a = app(); await a.load("1,Phyrexian Defiler,Phyrexian Defiler,Urza's Legacy,60,ULG,Normal,Near Mint,English,Uncommon,6359,19855"); assert.equal(a.rows().length, 1);
    const r = await app().load("Product Line,Name,Set Code,Collector Number,Quantity\nPokemon,Pikachu,BS,58,1\nMagic: The Gathering,Sol Ring,C21,263,0\nMagic: The Gathering,Sol Ring,C21,263,2.0"); assert.deepEqual(r.skipped.map(x => x.line), [2, 3]); assert.equal(r.n, 2);
  });
  test("files that aren't a card list say so", () => {
    const a = app(), f = t => { a.ctx.T = t; return a.run("importRead(T).fatal"); };
    for (const t of ["", "Name,Quantity", "Dear diary,\nnothing", "<!DOCTYPE html><html>", "a,b,c\n1,2,3"]) assert.ok(f(t), t);
    a.ctx.B = new Uint8Array([0x50, 0x4b, 3, 4]).buffer; assert.throws(() => a.run("importText(B)"), /Excel/);
    a.ctx.B = new Uint8Array([0xff, 0xfe, 0x41, 0]).buffer; assert.equal(a.run("importRead(importText(B)).fatal").includes("A"), true);
    a.ctx.B = new Uint8Array([0x4c, 0xfb, 0x6c]).buffer; assert.equal(a.run("importText(B)"), "Lûl");
  });
  test("5,000 different lines take 75 to a request", async () => {
    asked = 0; const a = app(); await a.run("Cards.sets()"); a.ctx.T = "Name,Set code,Collector number\n" + Array.from({ length: 5000 }, (_, i) => `Sol Ring,C21,${i + 1}`).join("\n");
    await a.run("(async () => { const r = importRead(T); await importFind(r); })()"); assert.ok(asked < 80, asked + " requests");
  });
  test("no connection: nothing is added", async () => {
    const a = app(() => Promise.reject(new Error("offline"))); a.run("navigator.onLine = false"); await a.run(`importStart("1 Sol Ring (C21) 263")`);
    assert.match(a.run("shown"), /Nothing was imported/); assert.equal(a.rows().length, 0);
  });
  test("the preview comes first, and warns about a file you've already imported", async () => {
    const a = app(); const go = async tapIt => { const p = a.run(`importStart("2 Sol Ring (C21) 263")`); for (let k = 0; k < 200 && !a.run(`shown.includes("Ready to import")`); k++) await new Promise(r => setTimeout(r, 5)); const h = a.run("shown"); if (tapIt) { a.run(`tap("go")`); await p; } return h; };
    const h = await go(false); assert.match(h, /2 cards/); assert.equal(a.rows().length, 0);
    a.run(`shown = ""`); await go(true); assert.match(a.run("shown"), /2 cards added/); assert.equal(a.rows()[0][0], 2);
    a.run(`shown = ""`); assert.match(await go(false), /already imported this file/);
    a.run("importUndo(); shown = ''"); assert.doesNotMatch(await go(false), /already imported/);
  });
}

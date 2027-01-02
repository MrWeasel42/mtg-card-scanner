/* Searching the name printed on a special version ("Barrow-Downs" on the LTC Bojuka Bog) finds that printing.
   node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js"), ALTS = JSON.parse(fs.readFileSync(path.join(__dirname, "../../app/data/altnames.json"), "utf8"));
const plain = x => JSON.parse(JSON.stringify(x));
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0,
    fetch: async u => u === "data/altnames.json" ? { ok: true, json: async () => ALTS } : Promise.reject(new Error("no network in tests")) });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "deck_print"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`Sync.soon = () => {}; Store._put = () => {}; legalityBarRefresh = deckRefresh = redraw = () => {}; toast = () => {};
    var asked = [], C = (id, name, setCode, number, altName = "") => ({ id, oracleId: "o" + name, name, setCode, number, altName, prices: { usd: 1 }, finishes: ["nonfoil"], legal: ["commander"], colorIdentity: "B" });
    var ALL = [C("p358", "Bojuka Bog", "LTC", "358", "Barrow-Downs"), C("p388", "Bojuka Bog", "LTC", "388", "Barrow-Downs"), C("p388z", "Bojuka Bog", "LTC", "388z", "Barrow-Downs"), C("fdc", "Bojuka Bog", "FDC", "296"), C("fog", "Fog on the Barrow-Downs", "LTR", "16")];
    Cards.search = async q => { asked.push(q);
      if (q.includes("cn:")) return ALL.filter(c => q.includes("(s:" + c.setCode.toLowerCase() + ' cn:"' + c.number + '")')).map(c => ({ ...c }));
      if (q.startsWith("(!")) return ALL.filter(c => c.id !== "p358" && q.includes('"' + c.name + '"')).map(c => ({ ...c }));
      return /^barrow.dow/i.test(q) ? [{ ...ALL[0] }, { ...ALL[4] }] : /^boj/.test(q) ? [{ ...ALL[3] }] : []; };
    Cards.named = async () => null; Cards.sets = async () => []; Cards.names = async () => ["Bojuka Bog", "Fog on the Barrow-Downs"]; Cards.standard = async () => ALL[3]; Cards.getMany = async ids => new Map(ALL.filter(c => ids.includes(c.id)).map(c => [c.id, c]));
    Cards._std = new Map([["oBojuka Bog", ALL[3]]]); Store.save("decks", { id: "D", name: "Sauron", format: "commander" }); route = { v: "deck", arg: "D" }; DV.id = "D"; DV.cards = new Map();`);
  return { run, ids: async q => plain(await run(`cardNameSearch(${JSON.stringify(q)}, 60, "commander").then(r => r.map(c => c.id))`)) };
}
test("The alternate name, whole or half typed, lists its printings first", async () => {
  const { run, ids } = app();
  for (const q of ["barrow dow", "barrow-downs", "barrow downs", "Barrow-Downs"]) assert.deepEqual(await ids(q), ["p358", "p388", "p388z", "fog"], q);
  assert.ok(run("asked.filter(q => q.includes('cn:')).every(q => q.includes('f:commander'))"));      // still only what the deck may play
});
test("A misspelled alternate name still finds them", async () => { const { ids } = app(); assert.deepEqual((await ids("barow downs")).slice(0, 3), ["p358", "p388", "p388z"]); });
test("The real name still gives the standard printing", async () => {
  const { run, ids } = app(); assert.deepEqual(await ids("bojuka"), ["fdc"]); assert.equal(run("asked.length"), 1);
});
test("Deck search shows and adds the alternate printing, not the standard one", async () => {
  const { run } = app(); await run(`DV.q = "barrow dow"; deckSearch()`);
  assert.equal(run("resCard(DV.res[0]).id"), "p358"); assert.match(run("resPrint(DV.res[0])"), /Printed as <b>Barrow-Downs/);
  await run("resQty('p388', 1)"); assert.equal(run(`deckCards("D").map(c => c.card_id).join()`), "p388");
  assert.equal(run("resRow(DV.res[0])"), undefined);                    // the other printings' rows stay at +
});
test("Search page: that printing too, filters or not", async () => {
  const { run } = app(); await run(`SR.q = "barrow dow"; runSearch()`); assert.deepEqual(plain(run("SR.res.map(c => c.id)")), ["p358", "p388", "p388z", "fog"]);
  assert.ok(run("ASKED.has(SR.res[0])"));
});
test("Collection searches find the copy with that name on it, and only that copy", async () => {
  const { run } = app(); await run("Cards.alts()");
  run(`for (const c of ALL.slice(0, 4).filter(c => c.id !== "p388z")) Store.data.items.set(c.id, { id: c.id, card_id: c.id, name: c.name, set_code: c.setCode, number: c.number, qty: 1, price: 1, finish: "nonfoil" }); Store.ver++;`);
  for (const q of ["barrow dow", "barow downs"]) { run(`IB.q = "${q}"`); assert.deepEqual(plain(run(`ibRows("all").map(i => i.id).sort()`)), ["p358", "p388"], q);
    await run(`DV.fromColl = true; DV.q = "${q}"; deckSearch()`); assert.deepEqual(plain(run("DV.res.map(c => c.id)")).sort(), ["p358", "p388"], q); }
  run(`IB.q = "bojuka"`); assert.equal(run(`ibRows("all").length`), 3);
});
test("Phone's offline search looks the printings up by id", async () => {
  const { run } = app(); run(`Cards.offline = () => true; Cards.sql = (q, a) => { globalThis.SQL = [q, a]; return []; };`);
  await run(`Cards.byAlts([{ id: "x1" }, { id: "x2" }], "f:commander")`); assert.match(run("SQL[0]"), /id IN \(\?,\?\)/); assert.deepEqual(plain(run("SQL[1].slice(0, 3)")), ["%,commander,%", "x1", "x2"]);
});
test("Choose a printing can be narrowed by the alternate name", () => { const { run } = app(); assert.equal(run(`filterPrints("barrow", ALL.slice(0, 4)).length`), 3); });

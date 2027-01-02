/* Cheap basic lands stay out of the collection.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js"), CASES = require("./basics_cases.json");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, ls = new Map();
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v) },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "basics_list", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "proxies", "cardpop", "views_game", "scan_log", "scan_deck", "views_extra", "opened", "import"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`var said = [], html = ""; redraw = draw = redrawBehind = () => {}; Sync.soon = Sync.run = () => {}; Store._put = () => {}; closeSheet = () => {}; toast = t => said.push(t); scanLeave = () => {}; go = () => {};
    sheet = h => { html = h; return { querySelector: () => ({ scrollTop: 0 }), addEventListener() {}, isConnected: false }; };
    var card = (name, setCode, number, usd, foil = null) => ({ id: setCode + number, name, setCode, number, typeLine: "Basic Land", finishes: ["nonfoil", "foil"], prices: { usd, usd_foil: foil } });
    var ISL = card("Island", "DMU", "265", 0.15, 0.9), UST = card("Island", "UST", "213", 4.35), OPT = card("Opt", "DMU", "60", 0.1);
    var scans = () => { SC.list = [{ c: ISL, qty: 30, finish: "nonfoil" }, { c: ISL, qty: 6, finish: "nonfoil" }, { c: UST, qty: 27, finish: "nonfoil" }, { c: OPT, qty: 36, finish: "nonfoil" }, { c: ISL, qty: 1, finish: "foil" }]; SC.folder = ""; SC.dest = "collection"; };
    var total = () => Store.rows("items").filter(inColl).reduce((t, i) => t + i.qty, 0), all = () => Store.rows("items").reduce((t, i) => t + i.qty, 0);`);
  return { run };
}
const RULE = (over, art) => `Store.save("logs", { ...(basicRuleRow() || {}), kind: "basicsrule", data: ${JSON.stringify({ over, art })} })`;
test("which basics stay out (the same cases in all apps)", () => {
  const { run } = app();
  for (const [what, name, set_code, number, price, signed, over, art, want] of CASES) { run(RULE(over, art)); for (const finish of ["nonfoil", "foil"]) assert.equal(run(`offBasic(${JSON.stringify({ name, set_code, number, finish, price, signed })})`), want, what); }
});
test("normal ones start at $0.50 and full arts at $0; Settings changes one amount, and the list follows", () => {
  const { run } = app(); assert.equal(run("JSON.stringify(basicRule())"), '{"over":0.5,"art":0}');
  run(`addCopies(ISL, { qty: 10 }); addCopies(UST, { qty: 27 }); addCopies(OPT, { qty: 1 })`); assert.equal(run("total()"), 28);
  assert.match(run("basicsPanel()"), /10 of your 10 left out/); assert.match(run("basicsPanel()"), /0 of your 27 left out/);
  run(`basicRuleSave({ over: "0.1" })`); assert.equal(run("total()"), 38); assert.equal(run(`logs("value")[0].data.cards`), 38);
  run(`basicRuleSave({ art: "$5" })`); assert.equal(run("total()"), 11); assert.match(run("said.at(-1)"), /Normal basics worth \$0.10 or less and full art basics worth \$5.00 or less stay out/);
  run(`basicRuleSave({ over: "-3" })`); assert.equal(run("JSON.stringify(basicRule())"), '{"over":0.1,"art":5}');
  run(`basicRuleSave({ over: "", art: "0" })`); assert.equal(run("total()"), 38); assert.match(run("said.at(-1)"), /Every basic land counts/);
  assert.equal(run(`logs("basicsrule").length`), 1); assert.equal(run("all()"), 38);
});
test("100 scans with 36 cheap basics add 64, and say so before and after", async () => {
  const { run } = app(); run("scans(); scanCommitSheet()");
  assert.match(run("html"), /Add 64 cards to/); assert.match(run("html"), /Adding 64 of 100 scanned cards<\/b> \(minus 36 basic lands\)/); assert.match(run("html"), /Add 64<\/button>/);
  await run("scanCommit()"); assert.equal(run("all()"), 64); assert.equal(run("SC.list.length"), 0); assert.equal(run("said.at(-1)"), "Added 64 cards (minus 36 basic lands).");
});
test("only basics: nothing is added and the scan list is done", async () => {
  const { run } = app(); run(`scans(); SC.list = SC.list.slice(0, 2); scanCommitSheet()`); assert.match(run("html"), /nothing to add/);
  await run("scanCommit()"); assert.equal(run("all()"), 0); assert.equal(run("SC.list.length"), 0); assert.match(run("said.at(-1)"), /Nothing added/);
});
test("a deck's box, a wishlist and a binder for that set take every card; other binders don't", async () => {
  for (const [f, n] of [[{ kind: "deckbox" }, 100], [{ kind: "binder", page_opts: { layout: "set", set: "DMU" } }, 100], [{ kind: "binder", page_opts: { layout: "set", set: "LTR" } }, 64], [{ kind: "box" }, 64]]) {
    const { run } = app(); run(`scans(); SC.folder = Store.save("folders", ${JSON.stringify({ name: "F", ...f })}).id`); await run("scanCommit()"); assert.equal(run("all()"), n, JSON.stringify(f)); assert.equal(run("total()"), 64);
  }
  const { run } = app(); run(`scans(); SC.dest = "wishlist"; scanCommitSheet()`); assert.doesNotMatch(run("html"), /minus/); await run("scanCommit()"); assert.equal(run("all()"), 100);
});
test("the setting counts them like any card", async () => {
  const { run } = app(); run(`${RULE(0, 0)}; scans(); scanCommitSheet()`); assert.doesNotMatch(run("html"), /minus/); await run("scanCommit()"); assert.equal(run("total()"), 100);
});
test("basics in a deck's box are kept but not counted, and the value history agrees", () => {
  const { run } = app(); run(`Sync.partial = () => false; var b = Store.save("folders", { name: "Eluge", kind: "deckbox" }).id; addCopies(ISL, { qty: 10, folder_id: b }); addCopies(UST, { qty: 27, folder_id: b }); snapValue();`);
  assert.equal(run("total()"), 27); assert.equal(run(`logs("value")[0].data.cards`), 27); assert.equal(run(`ibRows(b).length`), 2);
});
test("no deck says you're missing cheap basics, but it does for the others", () => {
  const { run } = app();
  run(`var d = Store.save("decks", { name: "D", format: "commander" }); for (const c of [ISL, UST, OPT]) Store.save("deck_cards", { deck_id: d.id, card_id: c.id, name: c.name, qty: 5, board: "main", type_line: c.typeLine });
    DV.cards = new Map([ISL, UST, OPT].map(c => [c.id, c])); var miss = id => lineMiss(d, deckCards(d.id).find(c => c.card_id === id));`);
  assert.equal(run("miss(ISL.id)"), 0); assert.equal(run("miss(UST.id)"), 5); assert.equal(run("miss(OPT.id)"), 5);
});
test("an import leaves them out, and lists in the file keep them", () => {
  const { run } = app(); run(`var row = (c, binder = "", btype = "") => ({ c, qty: 1, finish: "nonfoil", condition: "Near Mint", binder, btype, marks: {} }); var read = { rows: [row(ISL), row(UST), row(ISL, "Box A", "binder"), row(ISL, "Want", "wishlist")] };`);
  assert.equal(run("JSON.stringify(imBasics(read, null).map(x => read.rows.indexOf(x)))"), "[0,2]");
});

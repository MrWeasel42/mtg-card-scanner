/* "Add to: Collection" on the card page: opens the add screen for that printing, in no binder or box.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "deck_print"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`Sync.soon = () => {}; Store._put = () => {}; var said = ""; toast = t => { said = t; }; redraw = () => {}; pick = () => { throw new Error("asked something"); };
    var SLD = { id: "s", name: "Thassa's Oracle", setCode: "SLD", number: "1280", finishes: ["nonfoil", "foil"], prices: { usd: 109.63 }, legal: [], banned: [], tokens: [] };`);
  return run;
}
const opened = run => run(`var sheets = []; addSheet = (c, o = {}) => { sheets.push([c.id, o.dest || "collection", o.folder || ""]); };`);
test("Collection opens the add screen, and nothing is added until you say so", async () => {
  const run = app(); opened(run); await run(`quickAdd(SLD, "coll")`);
  assert.equal(run("JSON.stringify(sheets)"), '[["s","collection",""]]'); assert.equal(run(`Store.rows("items").length`), 0);
});
test("Binder and Box ask which one, then open the add screen on it", async () => {
  const run = app(); opened(run); run(`Store.save("folders", { id: "b", name: "Blue", kind: "binder" }); pick = async () => "b";`);
  await run(`quickAdd(SLD, "binder")`); assert.equal(run("JSON.stringify(sheets)"), '[["s","collection","b"]]'); assert.equal(run(`Store.rows("items").length`), 0);
});
test("The dots on a version: its collection line opens the add screen too", async () => {
  const run = app(); opened(run); run(`menu = async () => "coll"`); await run("quickMenu(SLD)"); assert.equal(run("sheets.length"), 1);
});
test("Wishlist still takes one copy in one tap, foil-only as foil", async () => {
  const run = app(); await run(`quickAdd({ ...SLD, finishes: ["foil"] }, "wish")`);
  const [i] = run(`Store.rows("items")`); assert.equal(i.finish, "foil"); assert.equal(i.qty, 1); assert.match(run("said"), /to Wishlist$/);
});
test("The button comes first on the card page", () => { const run = app(); run("CP.c = SLD"); assert.match(run("quickBar()"), /Add to<\/span><button[^>]*'coll'/); });

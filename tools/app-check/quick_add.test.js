/* "Add to: Collection" on the card page: one tap, one copy of that printing, in no binder or box.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "views_search", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "deck_print"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`Sync.soon = () => {}; Store._put = () => {}; var said = ""; toast = t => { said = t; }; redraw = () => {}; pick = () => { throw new Error("asked something"); };
    var SLD = { id: "s", name: "Thassa's Oracle", setCode: "SLD", number: "1280", finishes: ["nonfoil", "foil"], prices: { usd: 109.63 }, legal: [], banned: [], tokens: [] };`);
  return run;
}
test("Collection adds one copy with no binder, and asks nothing", async () => {
  const run = app(); await run(`quickAdd(SLD, "coll")`);
  const r = run(`Store.rows("items")`); assert.equal(r.length, 1);
  assert.equal(r[0].card_id, "s"); assert.equal(r[0].qty, 1); assert.equal(r[0].finish, "nonfoil"); assert.equal(r[0].folder_id || null, null);
  assert.equal(run("ownPrint(SLD).state"), "same"); assert.match(run("said"), /SLD #1280\) to your collection$/);
});
test("A second tap makes it two on the same line; a copy in a binder is left alone", async () => {
  const run = app(); run(`Store.save("folders", { id: "b", name: "Blue", kind: "binder" }); addCopies(SLD, { folder_id: "b" })`);
  await run(`quickAdd(SLD, "coll")`); await run(`quickAdd(SLD, "coll")`);
  assert.deepEqual([...run(`Store.rows("items").map(i => (i.folder_id || "none") + i.qty).sort()`)], ["b1", "none2"]); assert.match(run("said"), /now ×2$/);
});
test("A foil-only printing goes in as foil", async () => { const run = app(); await run(`quickAdd({ ...SLD, finishes: ["foil"] }, "coll")`); assert.equal(run(`Store.rows("items")[0].finish`), "foil"); });
test("The button comes first on the card page", () => { const run = app(); run("CP.c = SLD"); assert.match(run("quickBar()"), /Add to<\/span><button[^>]*'coll'/); });

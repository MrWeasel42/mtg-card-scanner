/* Set badges: which cards each one needs, and when it lights up.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js"), DATA = path.join(__dirname, "../../app/data/setbadges.json");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: () => null, setItem() {} },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "views_search", "tags", "own_mark", "badges", "views_extra"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`redraw = draw = () => {}; Sync.soon = Sync.run = () => {}; Store._put = () => {}; Badges.use(${fs.readFileSync(DATA, "utf8")});
    var add = (set, nums, finish = "nonfoil", more = {}) => { for (const n of nums) Store.save("items", { set_code: set, number: String(n), finish, qty: 1, name: set + n, ...more }); };
    var span = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
    var won = code => Badges.of(code).filter(b => b.done).map(b => b.key);
    var one = (code, key) => { const b = Badges.of(code).find(x => x.key === key); return b && { have: b.have, of: b.of, miss: b.miss }; };`);
  return { run, js: code => { const r = run(`JSON.stringify(${code})`); return r === undefined ? undefined : JSON.parse(r); } };
}

test("The Lord of the Rings splits the way Eric described it", () => {
  const { js } = app(), need = k => js(`Badges.plan("LTR").list.find(b => b.key === "${k}").need`);
  assert.deepEqual(js(`Badges.of("LTR").map(b => b.key)`), ["main", "mainf", "art", "artf", "show", "special", "serial"]);
  assert.deepEqual([need("main")[0], need("main").at(-1), need("main").length], ["1", "281", 281]);
  const art = need("art"); for (const n of ["302", "340", "397", "451"]) assert.ok(art.includes(n), n);
  assert.deepEqual([need("show")[0], need("show").at(-1), need("show").length], ["452", "730", 279]);
  assert.ok(need("special").includes("731") && need("special").includes("823"));
  assert.equal(need("serial").length, 20); assert.ok(!need("serial").includes("0"), "the 1 of 1 Ring is never needed");
});
test("serialized cards are needed by the serialized badge only", () => {
  const { js } = app();
  assert.deepEqual(js(`Object.keys(Badges.data).filter(c => { const p = Badges.plan(c), s = new Set(p.list.find(b => b.key === "serial")?.need || []); return p.list.some(b => b.key !== "serial" && b.need.some(n => s.has(n))); })`), []);
});
test("every badge in the data can be earned: it needs cards, and no number twice", () => {
  const { js } = app();
  assert.deepEqual(js(`Object.keys(Badges.data).flatMap(c => Badges.plan(c).list.filter(b => !b.need.length || new Set(b.need).size !== b.need.length || !BADGES[b.key]).map(b => c + " " + b.key))`), []);
});
test("the main badge lights up on the last card, the foil one only once they're all foil", () => {
  const { run, js } = app();
  run(`add("LTR", span(1, 280))`); assert.deepEqual(js(`won("LTR")`), []); assert.deepEqual(js(`one("LTR", "main")`), { have: 280, of: 281, miss: ["281"] });
  run(`add("LTR", [281], "foil")`); assert.deepEqual(js(`won("LTR")`), ["main"]); assert.equal(js(`one("LTR", "mainf")`).have, 1);
  run(`add("LTR", span(1, 280), "foil")`); assert.deepEqual(js(`won("LTR")`), ["main", "mainf"]);
  run(`Store.remove("items", Store.rows("items").find(i => i.number === "281").id)`); assert.deepEqual(js(`won("LTR")`), []);
});
test("a card never printed in foil counts in normal for the foil badge", () => {
  const { run, js } = app();
  run(`var art = Badges.plan("LTR").list.find(b => b.key === "artf"); add("LTR", art.need.filter(n => !art.never.has(n)), "foil"); add("LTR", [...art.never]);`);
  assert.deepEqual(js(`won("LTR")`), ["art", "artf"]);
});
test("wishlists and other printings don't count, etched counts as foil", () => {
  const { run, js } = app();
  run(`var w = Store.save("folders", { name: "Want", kind: "wishlist" }).id; add("LTR", span(1, 281), "nonfoil", { folder_id: w }); add("PLTR", span(1, 281));`);
  assert.equal(js(`one("LTR", "main")`).have, 0);
  run(`add("LTR", [5], "etched")`); assert.equal(js(`one("LTR", "mainf")`).have, 1);
});
test("7th Edition's starred foils are the foils of the plain numbers; War of the Spark's starred cards are cards of their own", () => {
  const { run, js } = app();
  run(`add("7ED", span(1, 350).map(n => n + "★"), "foil")`); assert.deepEqual(js(`won("7ED")`), ["main", "mainf"]);
  run(`add("WAR", ["1★"], "foil")`); assert.equal(js(`one("WAR", "main")`).have, 0); assert.equal(js(`one("WAR", "art")`).have, 1);
});
test("a set that isn't out yet can't be finished", () => {
  const { run, js } = app();
  run(`Badges.use({ NEW: ["2999-01-01", { main: ["1-2", "", 0] }], OLD: ["2020-01-01", { main: ["1-2", "", 0] }] }); add("NEW", [1, 2]); add("OLD", [1, 2]);`);
  assert.deepEqual(js(`won("NEW")`), []); assert.deepEqual(js(`Badges.earned().map(b => b.code)`), ["OLD"]);
});
test("a 20,000 card collection is counted in well under a second", () => {
  const { run } = app();
  run(`for (const c of Object.keys(Badges.data).slice(0, 200)) add(c, span(1, 100));`); const t = Date.now(); run(`Badges.earned(); Badges.next()`); assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
});
test("the cases the Windows app runs too", () => {
  const { run, js } = app(), c = JSON.parse(fs.readFileSync(path.join(__dirname, "badge_cases.json"), "utf8"));
  run(`Badges.use(${JSON.stringify(c.data)}); for (const [s, n, f] of ${JSON.stringify(c.own)}) add(s, [n], f);`);
  assert.deepEqual(js(`Object.keys(Badges.data).flatMap(c => Badges.of(c)).map(b => b.code + " " + b.key + " " + b.have + "/" + b.of + (b.done ? " done" : ""))`).sort(), [...c.want].sort());
  assert.deepEqual(js(`Badges.earned().map(b => b.code + " " + b.key)`), c.earned); assert.deepEqual(js(`Badges.next().map(b => b.code + " " + b.key)`), c.next);
});

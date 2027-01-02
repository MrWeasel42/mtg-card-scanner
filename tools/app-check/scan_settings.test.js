/* The scan settings go to the phone's camera screen and come back with the cards.  node --test tools/app-check/scan_settings.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 400, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "deck_add", "deck_build", "cardpop", "views_game", "scan_deck"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = c => vm.runInContext(c, ctx);
  run(`redraw = () => {}; go = () => {}; Cards.getMany = async ids => new Map(ids.map(id => [id, { id, name: id, finishes: ["nonfoil", "foil"], prices: {} }]));`);
  return { run, j: c => JSON.parse(JSON.stringify(run(c))) };
}
test("The camera screen gets the settings and the choices", () => {
  const { run } = app(); run(`SC.condition = "Lightly Played"; SC.opt.preferFoil = true`);
  const o = JSON.parse(run("scanSettingsOut()"));
  assert.equal(o.condition, "Lightly Played"); assert.equal(o.preferFoil, true);
  assert.deepEqual(o.conditions[1], ["Lightly Played", "LP"]); assert.ok(o.langs.some(l => l[0] === "ja") && !o.langs.some(l => l[0] === "any"));
});
test("Each card keeps the settings it was scanned with, and the last ones stay", async () => {
  const { run, j } = app();
  run(`onNative("scanSettings", JSON.stringify({ finish: "nonfoil", condition: "Damaged", lang: "ja", preferFoil: false, showValue: false, ignoreLow: true }))`);
  await run(`scanResults([{ id: "a", sure: true, foil: true, finish: "foil", finSure: true, condition: "Near Mint", lang: "en" }, { id: "b", sure: false, foil: false, finish: "nonfoil", finSure: false, condition: "Damaged", lang: "ja" }])`);
  assert.deepEqual(j("SC.list.map(x => [x.c.id, x.finish, x.finSure, x.condition, x.lang, x.sure])"), [["b", "nonfoil", false, "Damaged", "ja", false], ["a", "foil", true, "Near Mint", "en", true]]);
  assert.deepEqual(j("[SC.condition, SC.lang, SC.opt.showValue, SC.opt.ignoreLow]"), ["Damaged", "ja", false, true]);
});
test("An older phone app still works", async () => {
  const { run, j } = app(); run(`SC.condition = "Lightly Played"`);
  await run(`scanResults([{ id: "a", sure: true, foil: true }, { id: "b", sure: true, foil: false }])`);
  assert.deepEqual(j("SC.list.map(x => [x.c.id, x.finish, x.finSure, x.condition])"), [["b", "nonfoil", false, "Lightly Played"], ["a", "foil", true, "Lightly Played"]]);
});
test("Scan on the phone or on the PC: the choice goes along and comes back", () => {
  const { run } = app();
  assert.equal(JSON.parse(run("scanSettingsOut('pc')")).to, "pc"); assert.equal(JSON.parse(run("scanSettingsOut()")).to, "");
  run(`var kept = {}; localStorage.setItem = (k, v) => { kept[k] = v; }; scanSettingsBack({ to: "pc" })`);
  assert.equal(run("kept.scanTo"), "pc");
});
test("The scan page says whether the PC is there", () => {
  const { run } = app();
  run(`var asked = 0, at = "10.0.0.5"; NativeBridge = { openPcLink() {}, scanToPc() {} }`);
  assert.match(run("scanPcTip()"), /Tap Scan to connect/);                       // older phone app
  run(`NativeBridge.pcCheck = () => { asked++; }; NativeBridge.pcAddress = () => at`);
  assert.match(run("scanPcTip()"), /Looking/);
  run(`onNative("pc", JSON.stringify({ found: false, name: "", vpn: true }))`);
  assert.match(run("scanPcTip()"), /10\.0\.0\.5[^]*VPN[^]*Change its address/);
  run(`onNative("pc", JSON.stringify({ found: true, name: "<PC>", vpn: true }))`);
  assert.match(run("scanPcTip()"), /Connected to &lt;PC&gt;/);
});
test("The PC's address comes from the account", async () => {
  const { run } = app();
  run(`var got = null, rows = [{ address: "10.0.0.7,172.20.0.1" }, { address: "10.0.0.9" }], q = { then: ok => ok({ data: rows }) };
    for (const k of ["select", "eq", "neq", "order", "limit"]) q[k] = () => q;
    NativeBridge = { setPcKnown: a => { got = a; } }; Sync.user = { id: "u" }; Sync.sb = { from: () => q }`);
  await run("pcLookUp()"); assert.equal(run("got"), "10.0.0.7,172.20.0.1,10.0.0.9");
  run(`got = "kept"; Sync.sb = { from() { throw new Error("offline"); } }`); await run("pcLookUp()"); assert.equal(run("got"), "kept");
});
test("Wrong card: search for the right one, for one copy only, and its printing is asked next", () => {
  const { run, j } = app();
  run(`var find = null, fixed = null; cardFind = o => { find = o; }; scanFix = (i, back) => { fixed = [i, back]; };
    SC.list = [{ c: { id: "sym", name: "Scheming Symmetry", finishes: ["nonfoil", "foil"] }, qty: 2, finish: "foil", sure: true, condition: "Near Mint" }, { c: { id: "b", name: "B", finishes: ["nonfoil"] }, qty: 1, finish: "nonfoil", sure: true }];
    scanSwap(SC.list[0], "back"); find.onPick({ id: "cc", name: "Cryptic Command", finishes: ["nonfoil"] })`);
  assert.match(run("find.title"), /Scheming Symmetry/);
  assert.deepEqual(j("SC.list.map(x => [x.c.id, x.qty, x.finish, x.sure])"), [["sym", 1, "foil", true], ["cc", 1, "nonfoil", false], ["b", 1, "nonfoil", true]]);
  assert.deepEqual(j("fixed"), [1, "back"]);
});

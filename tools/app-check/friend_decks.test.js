/* Friends' decks: which of mine are shared, and what comes from a friend is checked. Who may see what is tested in friend_decks.sql.
   node --test tools/app-check/friend_decks.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js"), plain = x => JSON.parse(JSON.stringify(x)), ID = n => `0000000${n}-0000-4000-8000-000000000000`;
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "own_mark", "graded", "binder", "views_decks", "deck_share", "cardpop", "views_search", "tags", "views_game", "views_extra", "opened", "badges", "friends", "friend_decks", "friend_trades"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`Sync.soon = () => {}; Sync.settled = async () => { SYNCED++; }; SYNCED = 0; Store._put = () => {}; redraw = redrawBehind = () => {}; go = (v, a) => { WENT = [v, a]; }; SAID = []; toast = t => SAID.push(t); Sync.user = { id: "me" }; RPC = []; KNOWN = true;
    friendRpc = async (f, a) => { RPC.push([f, a]); return f === "friend_decks_choose" ? (KNOWN ? a.ids.length : 0) : f === "friend_list" ? FR.d : null; };
    FR = { user: "me", at: Date.now(), busy: false, err: "", d: { name: "Me", decks: "off", decks_built: "off", decks_ideas: "off", deck_ids: [], friends: [{ id: "${ID(9)}", name: "<b>Al", decks: false, decks_open: 2 }] } };
    for (const [id, built] of [["${ID(1)}", true], ["${ID(2)}", true], ["${ID(3)}", false]]) Store.save("decks", { id, name: "D" + id[7], built, format: "commander" });`);
  return run;
}
const seen = (run, o) => plain(run(`fdSeen({ ...FR.d, ...${JSON.stringify(o)} }).map(d => d.name)`)).sort();

test("built decks and ideas are picked apart, all of them or the chosen ones", () => {
  const run = app(); assert.deepEqual(seen(run, {}), []); assert.deepEqual(seen(run, { decks_built: "all" }), ["D1", "D2"]); assert.deepEqual(seen(run, { decks_ideas: "all" }), ["D3"]);
  assert.deepEqual(seen(run, { decks_built: "some", decks_ideas: "all", deck_ids: [ID(2)] }), ["D2", "D3"]); assert.deepEqual(seen(run, { decks_built: "some", deck_ids: [ID(3)] }), []);
});
test("the Friends page has the switches, and only shows which decks once someone may see them", () => {
  const run = app(); assert.doesNotMatch(run("V.friends()"), /fdShare/); run(`FR.d.decks = "all"`); const h = run("V.friends()");
  assert.match(h, /fdShare\('decks_built','some'\)/); assert.match(h, /nobody sees any/); assert.match(h, /Sharing 2 decks with you/); assert.match(h, /go\('fdecks'/); assert.doesNotMatch(h, /Look through/); assert.doesNotMatch(h, /<b>Al/);
});
test("a deck the cloud doesn't know yet syncs first, and nothing is marked when that fails", async () => {
  const run = app(); await run(`fdChoose(["${ID(1)}"], true)`); assert.deepEqual(plain(run("FR.d.deck_ids")), [ID(1)]); assert.equal(run("SYNCED"), 0);
  run("KNOWN = false"); await assert.rejects(run(`fdChoose(["${ID(2)}"], true)`)); assert.equal(run("SYNCED"), 1); assert.deepEqual(plain(run("FR.d.deck_ids")), [ID(1)]);
});
test("sharing one deck from its menu opens only that one, and warns about older picks", async () => {
  const run = app(); run(`sheet = (h, f) => { HTML = h; TAP = f; }; closeSheet = () => {}; tap = a => TAP({ target: { closest: () => ({ dataset: { a } }) } })`);
  await run(`fdDeckSheet("${ID(1)}")`); assert.doesNotMatch(run("HTML"), /also opens/); await run(`tap("on")`);
  assert.deepEqual(seen(run, {}), ["D1"]); assert.equal(run("FR.d.decks"), "all"); await run(`fdDeckSheet("${ID(1)}")`); assert.match(run("HTML"), /Stop sharing/);
  run(`FR.d.decks = "off"`); await run(`fdDeckSheet("${ID(2)}")`); assert.match(run("HTML"), /also opens what you had picked before: D1/);
});
test("what a friend's decks say is checked, and shown as text", async () => {
  const run = app(), F = ID(9); assert.equal(run("fdClean(null)"), null); assert.equal(run(`fdClean({ id: "x');alert(1)" })`), null);
  run(`friendRpc = async f => f === "friend_deck" ? { name: "<i>x", format: "<i>", built: true, cards: [{ id: "${ID(5)}", n: "<i>Opt", q: 2, b: "main" }, { id: "');alert(1)", n: "bad" }] } : [{ id: "${ID(4)}", name: "<i>x", format: "<i>", cmd: "<i>", art: "');alert(1)", ci: "U<W", n: "<i>", built: true }]; Cards.getMany = async () => new Map(); route = { v: "fdecks", arg: "${F}" }`);
  await run(`fdLoad("${F}")`); const l = run(`V.fdecks("${F}")`); assert.match(l, /&lt;i&gt;x/); assert.match(l, new RegExp(`go\\('fdeck','${F}~${ID(4)}'\\)`));
  await run(`fdOpen("${F}~${ID(4)}")`); const d = run(`V.fdeck("${F}~${ID(4)}")`); assert.match(d, /built deck/); assert.match(d, /&lt;i&gt;Opt/); assert.match(d, /fdCard\(0\)/); assert.doesNotMatch(l + d, /<i>|alert\(1|<b>Al/);
  run("shareSave(FDD.s)"); assert.deepEqual(plain(run(`deckCards(WENT[1]).map(c => [c.name, c.qty])`)), [["<i>Opt", 2]]);
});
test("a deck that gets closed while it's open goes away", async () => {
  const run = app(), key = `${ID(9)}~${ID(4)}`; run(`OPEN = true; friendRpc = async f => f === "friend_deck" ? { name: "x", cards: [] } : OPEN ? [{ id: "${ID(4)}", name: "x", at: "1" }] : []; Cards.getMany = async () => new Map(); cardPopClose = () => {}; route = { v: "fdeck", arg: "${key}" }`);
  await run(`fdOpen("${key}")`); await run("fdCheck()"); assert.ok(run("!!FDD.s")); run("OPEN = false"); await run("fdCheck()"); assert.match(run(`V.fdeck("${key}")`), /isn't shared with you anymore/);
});

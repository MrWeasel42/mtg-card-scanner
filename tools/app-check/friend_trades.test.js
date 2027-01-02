/* Trades with friends: which ones are suggested, putting one together, and what finishing one does to my own collection. Who may see and ask for
   what is tested in friend_trades.sql.   node --test tools/app-check/friend_trades.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js"), plain = x => JSON.parse(JSON.stringify(x));
const id = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`, ME = id("a", 1), BOB = id("b", 1), CAT = id("c", 1);
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true }), mem = {};
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: k => mem[k] ?? null, setItem(k, v) { mem[k] = String(v); }, removeItem(k) { delete mem[k]; } }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "wish_got", "own_mark", "graded", "binder", "views_decks", "deck_share", "cardpop", "views_search", "tags", "views_game", "views_extra", "opened", "badges", "friends", "friend_decks", "friend_trades"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`Sync.soon = () => {}; Sync.settled = async () => {}; Store._put = () => {}; Store.meta.since_items = "x"; redraw = () => {}; go = (v, a) => { route = { v, arg: a }; }; SAID = []; toast = toastAct = t => SAID.push(t); confirmBox = async () => true; snapValue = () => {}; Sync.user = { id: "${ME}" };
    FR = { user: "${ME}", at: Date.now(), busy: false, err: "", d: { name: "Me", library: "all", friends: [{ id: "${BOB}", name: "<b>Bob", open: "both", badges: [] }, { id: "${CAT}", name: "Cat", open: "both", badges: [] }] } };
    FTR = { user: "${ME}", at: Date.now(), busy: null, err: "", list: [] }; FM = { user: "${ME}", at: Date.now(), tell: true, hits: [] }; CALLS = []; friendRpc = async (f, a) => { CALLS.push([f, a]); return f === "friend_trade_done" ? true : f === "friend_trades_mine" ? [] : f === "friend_matches" ? { hits: [] } : null; };
    var card = (n, name, o = {}) => ({ id: "d0000000-0000-4000-8000-" + String(n).padStart(12, "0"), card_id: "e0000000-0000-4000-8000-" + String(n).padStart(12, "0"), name, finish: "nonfoil", condition: "Near Mint", qty: 1, price: 1, set_code: "TST", ...o });
    var hit = (from, to, c) => { const i = flClean(c); FM.hits.push({ from, to, why: "wish", i: { ...i, ids: [i.id], qs: [i.qty] } }); };`); return run;
}
const legs = x => plain(x).lines.map(l => `${l.from[0]}>${l.to[0]} ${l.i.name}`).sort().join(", ");

test("a circle of three is suggested, and only when it closes", () => {
  const run = app(); run(`hit("${ME}", "${BOB}", card(1, "X", { price: 10 })); hit("${CAT}", "${ME}", card(2, "Z", { price: 11 }))`); assert.equal(run("ftrIdeas().length"), 0);
  run(`hit("${BOB}", "${CAT}", card(3, "Y", { price: 9 }))`); assert.equal(run("ftrIdeas().length"), 1); assert.equal(legs(run("ftrIdeas()[0]")), "a>b X, b>c Y, c>a Z"); assert.deepEqual(plain(run("ftrIdeas()[0].others")), [BOB, CAT]);
  run(`FTR.list = [{ status: "open", people: [{ id: "${CAT}" }, { id: "${ME}" }, { id: "${BOB}" }] }]`); assert.equal(run("ftrIdeas().length"), 0);      // that one is already being talked about
});
test("a suggestion is about even, one copy each, and leaves decks alone when it can", () => {
  const run = app(); run(`hit("${ME}", "${BOB}", card(1, "Big", { price: 50 })); hit("${ME}", "${BOB}", card(2, "Mid", { price: 9 })); hit("${ME}", "${BOB}", card(3, "Small", { price: 3 })); hit("${ME}", "${BOB}", card(4, "Decked", { price: 10, dk: true })); hit("${BOB}", "${ME}", card(5, "Theirs", { price: 10, qty: 4 }))`);
  assert.equal(legs(run("ftrIdeas()[0]")), "a>b Mid, b>a Theirs"); assert.ok(run("ftrIdeas()[0].lines.every(l => l.qty === 1)"));
  run(`FM.hits = []; hit("${ME}", "${BOB}", card(4, "Decked", { price: 4, dk: true })); hit("${BOB}", "${ME}", card(6, "No price", { price: null }))`); assert.equal(legs(run("ftrIdeas()[0]")), "a>b Decked, b>a No price");
});
test("never more copies than someone has, and look-alike lines are sent as the lines they are", () => {
  const run = app(); run(`FB = { others: ["${BOB}"], lines: [], cash: {}, note: "", old: null }; var g = flGroup([card(1, "Opt", { qty: 1 }), card(2, "Opt", { qty: 2 })].map(c => flClean({ ...c, card_id: card(1).card_id })))[0]`);
  assert.deepEqual(plain(run(`[1, 2, 3, 4].map(() => ftrPut(ftrLine("${BOB}", "${ME}", g)))`)), [true, true, true, false]);
  assert.deepEqual(plain(run("ftrSpread(FB.lines[0])")).map(x => [x.id.slice(-1), x.qty]), [["1", 1], ["2", 2]]); run("ftrQty(0, -1)"); assert.deepEqual(plain(run("ftrSpread(FB.lines[0])")).map(x => x.qty), [1, 1]);
});
const DEAL = `var deal = lines => { FTR.list = [ftrClean({ id: "${id("f", 1)}", maker: "${BOB}", status: "agreed", at: "2026-12-31", cash: { "${BOB}": 5 }, lines, people: [{ id: "${ME}", name: "Me", yes: true }, { id: "${BOB}", name: "Bob", yes: true }] })]; }; pick = async () => "update"; Cards.getMany = async ids => new Map(ids.map(i => [i, { id: i, name: "Got", setCode: "TST", number: "1", prices: { usd: 3 } }]));
  Store.save("folders", { id: "W", name: "Wishlist", kind: "wishlist" }); Store.save("folders", { id: "BX", name: "Box", kind: "box" });`;
test("finishing a trade: that very copy leaves, the others stay, what I got comes in once, and another finish than I wanted is asked about", async () => {
  const run = app(); run(DEAL + `Store.save("items", card(1, "Gave", { qty: 3, folder_id: "BX" })); Store.save("items", card(2, "Gave", { card_id: card(1).card_id, qty: 1, for_trade: true })); Store.save("items", card(9, "Got", { folder_id: "W", qty: 2 }));
    deal([{ from: "${ME}", to: "${BOB}", qty: 1, card: card(1, "Gave") }, { from: "${BOB}", to: "${ME}", qty: 1, card: card(3, "Got", { condition: "Lightly Played", finish: "foil", price: 7 }) }])`);
  await run(`ftrDone("${id("f", 1)}")`); const items = plain(run(`Store.rows("items").map(i => [i.name, i.qty, i.folder_id || "", i.condition, i.finish, i.purchase_price ?? "", i.acquired_how || ""].join("|")).sort()`));
  assert.deepEqual(items, ["Gave|1||Near Mint|nonfoil||", "Gave|2|BX|Near Mint|nonfoil||", "Got|1||Lightly Played|foil|7|traded", "Got|2|W|Near Mint|nonfoil||"]); assert.deepEqual(plain(run(`wlFlush(); wishAsks().map(r => [r.a.name, r.a.finish, r.n])`)), [["Got", "foil", 1]]);
  const log = plain(run(`logs("trade")[0].data`)); assert.equal(log.get_total, 12); assert.equal(log.give_total, 1); assert.deepEqual(log.cash, [0, 5]); assert.equal(log.give[0].lots.length, 1);
  run(`friendRpc = async f => f === "friend_trade_done" ? false : []; deal([{ from: "${ME}", to: "${BOB}", qty: 1, card: card(1, "Gave") }])`); await run(`ftrDone("${id("f", 1)}")`); assert.equal(run(`Store.byName("Gave").reduce((t, i) => t + i.qty, 0)`), 3);      // the cloud says it was done already
});
test("a card I don't have anymore: no other printing is taken for it", async () => {
  const run = app(); run(DEAL + `Store.save("items", card(1, "Gave", { finish: "foil" })); Store.save("items", card(2, "Gave", { finish: "nonfoil" })); deal([{ from: "${ME}", to: "${BOB}", qty: 1, card: card(1, "Gave") }])`);
  await run(`ftrDone("${id("f", 1)}")`); assert.equal(run(`Store.byName("Gave").length`), 2); assert.match(run("SAID.at(-1)"), /didn't have Gave/);
});
test("nothing is touched when the cards can't be looked up", async () => {
  const run = app(); run(DEAL + `Store.save("items", card(1, "Gave")); deal([{ from: "${ME}", to: "${BOB}", qty: 1, card: card(1, "Gave") }, { from: "${BOB}", to: "${ME}", qty: 1, card: card(3, "Got") }]); Cards.getMany = async () => new Map()`);
  await run(`ftrDone("${id("f", 1)}")`); assert.equal(run("CALLS.length"), 0); assert.equal(run(`Store.byName("Gave").length`), 1);
});
test("news is said once", () => {
  const run = app(); run(`route.v = "home"; hit("${BOB}", "${ME}", card(1, "X"))`); run("ftrNews(); ftrNews()"); assert.equal(run("SAID.length"), 1); assert.match(run("SAID[0]"), /has X, which you want/);
  run(`FTR.list = [ftrClean({ id: "${id("f", 2)}", maker: "${BOB}", status: "open", lines: [], people: [{ id: "${ME}", yes: null }, { id: "${BOB}", yes: true }] })]; ftrNews(); ftrNews()`); assert.equal(run("SAID.length"), 2); assert.match(run("SAID[1]"), /sent you a trade/); assert.equal(run("ftrTodo()"), 1);
});
test("what comes from the cloud is shown as text", () => {
  const run = app(), bad = { id: id("f", 3), maker: BOB, status: "<b>", note: "<b>hi", cash: { [BOB]: "<b>" }, lines: [{ from: BOB, to: ME, qty: "<b>", card: { id: id("d", 1), card_id: "x');alert(1)", name: "<b>card", number: "<b>" } }, { from: "x", to: ME, card: {} }], people: [{ id: ME, name: "Me", yes: null }, { id: BOB, name: "<b>", yes: true }] };
  run(`FTR.list = [ftrClean(${JSON.stringify(bad)}), ftrClean(${JSON.stringify({ ...bad, id: id("f", 4), status: "open" })})]; hit("${BOB}", "${ME}", ${JSON.stringify(bad.lines[0].card)}); hit("${ME}", "${BOB}", card(1, "<b>mine")); FB = { others: ["${BOB}"], lines: FTR.list[0].lines, cash: {}, note: "<b>", old: null }`);
  const h = run(`V.ftrades() + V.ftrade("${id("f", 4)}") + V.ftnew() + V.ftnew.title() + ftrDoor() + V.trade()`); assert.match(h, /&lt;b&gt;card/); assert.doesNotMatch(h, /<b>(card|mine|hi|Bob)|alert\(1/);
});

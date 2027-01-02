/* Friends: the Up for trade list is about single copies, and what comes from a friend is checked. Who may see what is tested in friends.sql.
   node --test tools/app-check/friends.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js"), plain = x => JSON.parse(JSON.stringify(x));
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true }), mem = {};
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: k => mem[k] ?? null, setItem(k, v) { mem[k] = String(v); }, removeItem(k) { delete mem[k]; } }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "own_mark", "graded", "binder", "views_decks", "deck_share", "cardpop", "views_search", "tags", "views_game", "views_extra", "opened", "badges", "friends", "friend_decks", "friend_trades"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx); run("Sync.soon = () => {}; Store._put = () => {}; redraw = () => {}; go = () => {}; toast = toastAct = () => {};"); return run;
}
const A = "11111111-1111-4111-8111-111111111111", T = "a".repeat(32);
const LINE = `Store.save("folders", { id: "BX", name: "Box", kind: "box" }); Store.save("folders", { id: "TB", name: "Trades", kind: "trade" }); Store.save("folders", { id: "W", name: "Wishlist", kind: "wishlist" });
  Store.save("items", { id: "i", card_id: "${A}", name: "Opt", finish: "nonfoil", condition: "Near Mint", qty: 4, folder_id: "BX", price: 1 });`;
const lines = run => plain(run(`Store.rows("items").map(i => [i.qty, !!i.for_trade, i.folder_id])`)).sort();

test("putting 1 of 4 up for trade leaves the other 3 off the list, and all of them in the box", async () => {
  const run = app(); run(LINE); run(`ibSelOne = async () => true; IB.sel = new Set(["i"])`); await run("ibSelTrade()");
  assert.deepEqual(lines(run), [[1, true, "BX"], [3, false, "BX"]]); assert.equal(run("upTradeRows().reduce((t, i) => t + i.qty, 0)"), 1);
  run(`addCopies({ id: "${A}", name: "Opt", prices: {} }, { folder_id: "BX" })`); assert.deepEqual(lines(run), [[1, true, "BX"], [4, false, "BX"]]);      // a new copy doesn't join the list
  run(`IB.sel = new Set([upTradeRows()[0].id])`); await run("ibSelTrade()"); assert.deepEqual(lines(run), [[5, false, "BX"]]);      // off the list: back with the others
});
test("a trade binder counts by itself, a wishlist never does, and a copy moved elsewhere stays on the list", () => {
  const run = app(); run(LINE); run(`itemSet(Store.get("items", "i"), { for_trade: true }, 1); moveQty(upTradeRows()[0], 1, null)`); assert.deepEqual(lines(run), [[1, true, null], [3, false, "BX"]]);
  run(`moveQty(Store.get("items", "i"), 1, "TB")`); assert.equal(run("upTradeRows().length"), 2); run(`moveQty(upTradeRows().find(i => i.for_trade), 1, "W")`); assert.equal(run("upTradeRows().length"), 1);
});
test("a trade takes the copy that was up for trade", () => {
  const run = app(); run(LINE); run(`itemSet(Store.get("items", "i"), { for_trade: true }, 1); tradeTake({ c: { id: "${A}", name: "Opt" }, qty: 1, finish: "nonfoil", condition: "Near Mint" })`); assert.deepEqual(lines(run), [[3, false, "BX"]]);
});
test("the card form has the chip, and says why a card in a trade binder is on the list", () => {
  const run = app(); run(LINE); assert.match(run(`tradeHtml({ folder_id: "BX" })`), /data-uptrade/); assert.match(run(`tradeHtml({ folder_id: "TB" })`), /trade binder/); assert.equal(run(`tradeHtml({ folder_id: "W" })`), "");
});
test("what a friend's library says is checked, and shown as text", () => {
  const run = app(); const bad = `{ id: "${A}", card_id: "x');alert(1)", name: "<img src=x onerror=1>", set_code: "\\"><b>", set_name: "<b>", number: "<i>", type_line: "<u>", rarity: "<b>", colors: "<W>", finish: "<b>", condition: "<b>", lang: "<b>", qty: "9", price: "1", grade: { co: "<b>", g: "<b>" }, signed: "yes" }`;
  run(`FL = { id: "f", user: undefined, at: Date.now(), busy: false, err: "", open: "both", wanted: new Set(), rows: flGroup([flClean(${bad})]) }; FR.d = { friends: [{ id: "f", name: "<b>x" }] }`);
  assert.equal(run("flClean(null)"), null); assert.equal(run(`flClean({ id: "x", name: "A" })`), null);
  const h = run(`V.flib("f")`) + run(`V.flib.title("f")`); assert.match(h, /&lt;img/); assert.doesNotMatch(h, /<img src=x|<b>|<u>|<i>|alert\(1/);
});
test("same copies are one tile, and marking any of them marks the tile", () => {
  const run = app(), B = A.replace(/^1/, "2"); run(`var j = id => flClean({ id, card_id: "${A}", name: "Opt", finish: "foil", condition: "Near Mint", qty: 2, price: 1 }); var g = flGroup([j("${A}"), j("${B}"), { ...j("${B}"), condition: "Damaged" }]); FL = { wanted: new Set(["${B}"]) }`);
  assert.deepEqual(plain(run("g.map(i => [i.qty, i.ids.length, flWanted(i)])")), [[4, 2, true], [2, 1, true]]);
});
test("only this app's friend links are read as one, and signing in comes back to it once", () => {
  const run = app(), id = s => run(`friendCode(${JSON.stringify(s)})`); assert.equal(id(run(`friendUrl("${T}")`)), T);
  for (const s of ["", `https://evil.com/#friend/${T}`, `https://schmidt-tcg.vercel.app/#shared/${T}`, "https://schmidt-tcg.vercel.app/#friend/abc"]) assert.equal(id(s), null);
  run(`FI.id = "${T}"; friendSignIn()`); assert.equal(run("friendWaiting()"), T); assert.equal(run("friendWaiting()"), null);
});
test("a friend's title and badges are checked, and shown as text", () => {
  const run = app(); run(`Sync.user = { id: "me" }; FR = { user: "me", at: Date.now(), busy: false, err: "", d: { friends: [{ id: "f", name: "Al", title: "<b>King", badges: ["LTR~serial", "LTR~nope", "<b>~main", "LTR~constructor", 7] }] } }`);
  assert.deepEqual(plain(run(`flairBadges(friendOf("f")).map(b => b.code + b.key)`)), ["LTRserial"]); const h = run(`V.friends()`) + run(`V.fbadges("f")`); assert.match(h, /&lt;b&gt;King/); assert.match(h, /1 badge</); assert.doesNotMatch(h, /<b>King/);
});
test("badges go up only when they changed, and never from half a library", async () => {
  const run = app(); run(`SENT = []; RANKED = 0; friendRpc = async (f, a) => { a.list ? SENT.push(a.list.join()) : RANKED++; }; Store.setMeta = (k, v) => { Store.meta[k] = v; }; Badges.use({ TST: ["2020-01-01", { main: ["1-2", "", false] }] }); Sync.user = { id: "me" }; Store.meta.lastSync = "2026-01-01";
    for (const n of ["1", "2"]) Store.save("items", { id: "x" + n, name: "A", set_code: "TST", number: n, qty: 1, finish: "nonfoil" });`);
  await run("flairSend()"); assert.equal(run("SENT.length"), 0); run(`Store.meta.since_items = "x"`); await run("flairSend()"); await run("flairSend()"); assert.deepEqual(plain(run("SENT")), ["TST~main"]);
  run(`Store.del?.("items", "x2") ?? Store.remove("items", "x2")`); await run("flairSend()"); assert.deepEqual(plain(run("SENT")), ["TST~main", ""]); assert.equal(run("RANKED"), 1);
  run(`itemSet(Store.get("items", "x1"), { price: 700 }, 1)`); await run("flairSend()"); assert.equal(run("RANKED"), 2);      // now a Peasant
});
test("the value titles are the ones the cloud gives out, and the switch is only there without a title of your own", () => {
  const run = app(), sql = fs.readFileSync(path.join(__dirname, "../../supabase/migrations/20261231160000_friend_rank_titles.sql"), "utf8");
  assert.deepEqual([...sql.matchAll(/when v >= (\d+) then '([^']+)'/g)].map(m => [+m[1], m[2]]), plain(run("RANKS.slice(0, -1)"))); assert.ok(sql.includes(`else '${run("RANKS.at(-1)[1]")}'`));
  assert.deepEqual(plain(run("[0, 499.99, 500, 1000, 2e6].map(rankOf)")), ["Filthy Peasant", "Filthy Peasant", "Peasant", "Squire", "God-Pharaoh of Cardboard"]);
  const page = d => run(`Sync.user = { id: "me" }; FR = { user: "me", at: Date.now(), busy: false, err: "", d: { friends: [], ...${JSON.stringify(d)} } }; V.friends()`);
  assert.match(page({}), /type="checkbox"  onchange="rankTurn/); assert.match(page({ ranked: true, title: "Squire" }), /checked onchange="rankTurn/); assert.doesNotMatch(page({ given: true, title: "Founder" }), /rankTurn/);
});

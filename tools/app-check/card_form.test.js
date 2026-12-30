/* Adding a card and editing one use the same form, and a gift counts as $0 paid.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: () => null, setItem() {} },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "deck_print", "views_game", "views_extra", "opened"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  // F = what's typed in the boxes. Only boxes the form is showing can be read, like on the page.
  run(`redraw = draw = redrawBehind = () => {}; Sync.soon = Sync.run = () => {}; Store._put = () => {}; Store.cacheSetMany = () => {}; closeSheet = () => {}; toast = () => {}; sheetAgain = () => {};
    var card = (id, usd, number = "1") => ({ id, name: "Leaf", setCode: "FDN", setName: "Foundations", number, finishes: ["nonfoil", "foil"], prices: { usd, usd_foil: usd * 2 } }), A = card("a", 10), B = card("b", 25, "2");
    Cards.printings = async () => [A, B]; Cards.get = async id => id === "a" ? A : B; Cards.getMany = async ids => new Map(ids.map(id => [id, id === "a" ? A : B]));
    var F = {}, box = {}, tap, form = (html, on) => { box.innerHTML = html; tap = d => on({ target: { closest: () => ({ dataset: d }) } }); return { querySelector: () => box }; }; sheet = form;
    document.querySelector = s => { const id = s.slice(1), m = (box.innerHTML || "").match(new RegExp('<(?:input|select) id="' + id + '"[^>]*')); if (!m) return null;
      return { value: id in F ? F[id] : (m[0].match(/ value="([^"]*)"/) || [])[1] || "" }; };
    document.body = { contains: () => true, appendChild() {} };`);
  return { run, html: () => run("box.innerHTML"), rows: () => JSON.parse(run(`JSON.stringify(Store.rows("items"))`)) };
}
const LABELS = ["How I got it", "Paid (each)", "Date I got it", "Tags (comma separated)", "Language", "Note", "Signed", "Choose a different printing"];

test("adding a card shows everything the edit screen does", () => {
  const { run, html } = app();
  run("addSheet(A)"); for (const l of LABELS) assert.ok(html().includes(l), "add: " + l);
  run(`editItem(addCopies(A).id)`); for (const l of LABELS) assert.ok(html().includes(l), "edit: " + l);
});
test("what you fill in while adding is saved on the card", async () => {
  const { run, rows } = app();
  run("addSheet(A)"); await run(`tap({ how: "bought" })`); await run(`tap({ cond: "Lightly Played" })`);
  run(`F = { ei_pp: "$1,234.50", ei_got: "2026-12-20", ei_t: "trade bait, blue", ei_n: "from Dave" }`); await run(`tap({ q: "1" })`); await run(`tap({ a: "add" })`);
  const [i] = rows(); assert.deepEqual([i.qty, i.condition, i.acquired_how, i.purchase_price, i.acquired_at, i.tags, i.note], [2, "Lightly Played", "bought", 1234.5, "2026-12-20", ["trade bait", "blue"], "from Dave"]);
});
test("nothing filled in: joins the plain line you have, never one with a price", async () => {
  const { run, rows } = app();
  const add = async f => { run(`F = ${JSON.stringify(f)}; addSheet(A)`); await run(`tap({ a: "add" })`); };
  await add({}); await add({}); await add({ ei_pp: "5" }); await add({}); await add({ ei_pp: "5" }); await add({ ei_pp: "6" });
  assert.deepEqual(rows().map(i => [i.qty, i.purchase_price]), [[3, null], [2, 5], [1, 6]]);
});
test("a gift: no price to fill in, and it starts at $0 in the value history", async () => {
  const { run, html, rows } = app();
  run("addSheet(A)"); run(`F = { ei_pp: "9" }`); await run(`tap({ how: "gift" })`); assert.ok(!html().includes("ei_pp"));
  run(`F = { ei_got: "2026-01-05" }`); await run(`tap({ a: "add" })`);
  const [i] = rows(); assert.equal(i.purchase_price, null); assert.equal(i.acquired_how, "gift");
  run(`Store.save("items", { ...Store.rows("items")[0], added_at: "2026-02-05T15:00:00Z", acquired_value: 10 })`);
  const s = JSON.parse(run("JSON.stringify(valueSeries())")); assert.equal(s[0].day, "2026-01-05"); assert.equal(s[0].v, 0); assert.ok(s.at(-1).v > 0 && s.at(-1).v <= 10);
  assert.doesNotMatch(run(`gotLine(Store.rows("items")[0])`), /\$/);
});
test("wishlist and deck tabs, scans and trades don't ask how you got it", async () => {
  const { run, html, rows } = app();
  run(`addSheet(A, { dest: "wishlist" })`); assert.ok(html().includes("Alert me") && !html().includes("How I got it"));
  run(`F = { ei_al: "7" }`); await run(`tap({ a: "add" })`); assert.equal(rows()[0].alert_price, 7);
  run(`addSheet(A, { dest: "deck" })`); assert.ok(html().includes("ei_d") && !html().includes("How I got it"));
  run(`var got; addSheet(A, { noDest: true, done: (c, st) => { got = [c.id, st.qty, st.finish]; } })`); assert.ok(!html().includes("How I got it") && !html().includes("ei_f"));
  await run(`tap({ fin: "foil" })`); await run(`tap({ a: "add" })`); assert.equal(run("got.join()"), "a,1,foil");
});
test("a wrong printing can be fixed on the edit screen, and takes that printing's price", async () => {
  const { run, rows } = app();
  run(`IBC.set("a", A); pickPrinting = async () => "b"; editItem(addCopies(A, { qty: 3 }).id)`); await run(`tap({ a: "print" })`); await run(`tap({ a: "save" })`);
  const one = () => rows().filter(i => !i.deleted).map(i => [i.card_id, i.number, i.price, i.qty]);
  assert.deepEqual(one(), [["a", "1", 10, 2], ["b", "2", 25, 1]]);                       // just the one copy
  run(`editItem(Store.rows("items").find(i => i.card_id === "a").id)`); await run(`tap({ copies: "all" })`); await run(`tap({ a: "print" })`); await run(`tap({ a: "save" })`);
  assert.deepEqual(one(), [["b", "2", 25, 3]]);                                          // the rest, when asked: they stack again
});
test("a new binder made while adding; cancelling its name keeps the form open", async () => {
  const { run, rows } = app();
  run(`F = { ei_f: "new" }; ask = async () => null; addSheet(A)`); await run(`tap({ a: "add" })`); assert.equal(rows().length, 0);
  run(`ask = async () => "Blue"`); await run(`tap({ a: "add" })`); assert.equal(run("folderName(Store.rows('items')[0].folder_id)"), "Blue");
});
test("tapping a card you have opens its edit screen, with the cards on screen before and after it", () => {
  const { run, html } = app();
  run(`var a = addCopies(A), b = addCopies(B); document.querySelectorAll = () => [a, b].map(i => ({ dataset: { item: i.id } })); route = { v: "folder", arg: "all" }; IB.sel = null; itemTap({ dataset: { item: a.id } })`);
  assert.match(html(), /1 of 2/); for (const l of ["Save", "Delete", "Add to a deck", "Select", "Binder / list", 'data-a="card"']) assert.ok(html().includes(l), l);
});
test("next with changes not saved asks first; saving keeps them and moves on", async () => {
  const { run, html, rows } = app();
  run(`var a = addCopies(A), b = addCopies(B), asked = 0; pick = async () => { asked++; return "save"; }; editItem(a.id, [a.id, b.id]); F = { ei_n: "hi" }`);
  await run(`tap({ step: b.id })`); assert.equal(run("asked"), 1); assert.deepEqual(rows().map(i => i.note || ""), ["hi", ""]); assert.match(html(), /2 of 2/);
  run("F = {}; editItem(b.id, [a.id, b.id])"); await run(`tap({ step: a.id })`); assert.equal(run("asked"), 1);
});
test("the picture goes to the card page", async () => {
  const { run } = app(); run(`var went; go = (v, a) => { went = v + a; }; editItem(addCopies(A).id)`); await run(`tap({ a: "card" })`); assert.equal(run("went"), "carda");
});
test("a card in a deck: same form, with commander, sideboard and considering, and nothing about price paid", async () => {
  const { run, html } = app();
  run(`var d = Store.save("decks", { name: "D", format: "commander" }); DV.id = d.id; DV.cards = new Map([["a", A], ["b", B]]); route = { v: "home" }; deckAdd(d.id, A); addCopies(A); deckEdit(deckCards(d.id)[0].id)`);
  for (const l of ["Commander", "Mainboard", "Sideboard", "Considering", "Edit my copy", "Add to collection", "Add to wishlist", "Use as deck image", "Remove", 'data-a="card"']) assert.ok(html().includes(l), l);
  assert.ok(!html().includes("How I got it"));
  await run(`tap({ board: "side" })`); await run(`tap({ fin: "foil" })`); run(`F = { ei_t: "ramp" }`); await run(`tap({ a: "save" })`);
  assert.equal(run(`deckCards(d.id).map(c => [c.board, c.finish, c.category, c.qty].join()).join("|")`), "side,foil,ramp,1");
});
test("several copies: the count is for all of them, an edit is for one unless you say all", async () => {
  const { run, html, rows } = app(), see = () => rows().map(i => i.qty + (i.note || "")).sort();
  run(`IBC.set("a", A); editItem(addCopies(A, { qty: 3 }).id)`); await run(`tap({ q: "1" })`); await run(`tap({ a: "save" })`); assert.deepEqual(see(), ["4"]);
  run(`F = { ei_n: "x" }; editItem(Store.rows("items")[0].id)`); assert.match(html(), /Change just 1 copy/); await run(`tap({ a: "save" })`); assert.deepEqual(see(), ["1x", "3"]);
  run(`F = {}; var big = Store.rows("items").find(i => i.qty === 3).id; confirmBox = async () => true; editItem(big)`); await run(`tap({ a: "del" })`); assert.deepEqual(see(), ["1x", "2"]);
  run(`editItem(big)`); await run(`tap({ copies: "all" })`); await run(`tap({ a: "del" })`); assert.deepEqual(see(), ["1x"]);
});
test("several copies in a deck: one moves to the sideboard, or all of them", async () => {
  const { run } = app(), see = () => run(`deckCards(d.id).map(c => c.qty + c.board).sort().join()`);
  run(`var d = Store.save("decks", { name: "D", format: "modern" }); DV.id = d.id; DV.cards = new Map([["a", A]]); route = { v: "home" }; deckAdd(d.id, A, 4); var id = deckCards(d.id)[0].id; deckEdit(id)`);
  await run(`tap({ board: "side" })`); await run(`tap({ a: "save" })`); assert.equal(see(), "1side,3main");
  run("deckEdit(id)"); await run(`tap({ copies: "all" })`); await run(`tap({ board: "side" })`); await run(`tap({ a: "save" })`); assert.equal(see(), "4side");
});

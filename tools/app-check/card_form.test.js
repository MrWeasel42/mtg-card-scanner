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
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "deck_print", "views_game", "views_extra", "opened"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  // F = what's typed in the boxes. Only boxes the form is showing can be read, like on the page.
  run(`redraw = draw = redrawBehind = () => {}; Sync.soon = Sync.run = () => {}; Store._put = () => {}; Store.cacheSetMany = () => {}; closeSheet = () => {}; toast = toastAct = () => {}; sheetAgain = () => {};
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
  run(`F = { ei_pp: "$1,234.50", ei_got: "2026-12-20", ei_t: "trade bait, blue", ei_n: "from Dave" }`); await run(`tap({ q: "1" })`); await run(`tap({ q: "1" })`); await run(`tap({ a: "add" })`);
  const [i] = rows(); assert.deepEqual([i.qty, i.condition, i.acquired_how, i.purchase_price, i.acquired_at, i.tags, i.note], [2, "Lightly Played", "bought", 1234.5, "2026-12-20", ["trade bait", "blue"], "from Dave"]);
});
test("nothing filled in: joins the plain line you have, never one with a price", async () => {
  const { run, rows } = app();
  const add = async f => { run(`F = ${JSON.stringify(f)}; addSheet(A)`); await run(`tap({ q: "1" })`); await run(`tap({ a: "add" })`); };
  await add({}); await add({}); await add({ ei_pp: "5" }); await add({}); await add({ ei_pp: "5" }); await add({ ei_pp: "6" });
  assert.deepEqual(rows().map(i => [i.qty, i.purchase_price]), [[3, null], [2, 5], [1, 6]]);
});
test("a gift: no price to fill in, and it starts at $0 in the value history", async () => {
  const { run, html, rows } = app();
  run("addSheet(A)"); run(`F = { ei_pp: "9" }`); await run(`tap({ how: "gift" })`); assert.ok(!html().includes("ei_pp"));
  run(`F = { ei_got: "2026-01-05" }`); await run(`tap({ q: "1" })`); await run(`tap({ a: "add" })`);
  const [i] = rows(); assert.equal(i.purchase_price, null); assert.equal(i.acquired_how, "gift");
  run(`Store.save("items", { ...Store.rows("items")[0], added_at: "2026-02-05T15:00:00Z", acquired_value: 10 })`);
  const s = JSON.parse(run("JSON.stringify(valueSeries())")); assert.equal(s[0].day, "2026-01-05"); assert.equal(s[0].v, 0); assert.ok(s.at(-1).v > 0 && s.at(-1).v <= 10);
  assert.doesNotMatch(run(`gotLine(Store.rows("items")[0])`), /\$/);
});
test("wishlist and deck tabs, scans and trades don't ask how you got it", async () => {
  const { run, html, rows } = app();
  run(`addSheet(A, { dest: "wishlist" })`); assert.ok(html().includes("Alert me") && !html().includes("How I got it"));
  run(`F = { ei_al: "7" }`); await run(`tap({ q: "1" })`); await run(`tap({ a: "add" })`); assert.equal(rows()[0].alert_price, 7);
  run(`addSheet(A, { dest: "deck" })`); assert.ok(html().includes("ei_d") && !html().includes("How I got it"));
  run(`var got; addSheet(A, { noDest: true, done: (c, st) => { got = [c.id, st.qty, st.finish]; } })`); assert.ok(!html().includes("How I got it") && !html().includes("ei_f"));
  await run(`tap({ fin: "foil" })`); await run(`tap({ q: "1" })`); await run(`tap({ a: "add" })`); assert.equal(run("got.join()"), "a,1,foil");
});
test("a wrong printing can be fixed on the edit screen, and takes that printing's price", async () => {
  const { run, rows } = app();
  run(`IBC.set("a", A); pickPrinting = async () => "b"; editItem(addCopies(A, { qty: 3 }).id)`); await run(`tap({ a: "print" })`); await run(`tap({ swap: "1" })`); await run(`tap({ a: "save" })`);
  const one = () => rows().filter(i => !i.deleted).map(i => [i.card_id, i.number, i.price, i.qty]);
  assert.deepEqual(one(), [["a", "1", 10, 2], ["b", "2", 25, 1]]);                       // just the one copy
  run(`editItem(Store.rows("items").find(i => i.card_id === "a").id)`); await run(`tap({ a: "print" })`); await run(`tap({ q: "1" })`); await run(`tap({ a: "save" })`);
  assert.deepEqual(one(), [["a", "1", 10, 2], ["b", "2", 25, 2]]);                       // one more of the other printing: the rest stays
});
test("a new binder made while adding; cancelling its name keeps the form open", async () => {
  const { run, rows } = app();
  run(`F = { ei_f: "new" }; ask = async () => null; addSheet(A)`); await run(`tap({ q: "1" })`); await run(`tap({ a: "add" })`); assert.equal(rows().length, 0);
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
  await run(`tap({ board: "side" })`); await run(`tap({ fin: "foil" })`); await run(`tap({ swap: "1" })`); run(`F = { ei_t: "ramp" }`); await run(`tap({ a: "save" })`);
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
// ---- adding a copy never changes the ones already there (Eric, Dec 30)
/** The numbers on screen: one for each finish, and the one between - and +. */
const counts = html => ({ ...Object.fromEntries([...html.matchAll(/data-fin="(\w+)"[^>]*>\w+ <b>(\d+)/g)].map(m => [m[1], +m[2]])), n: +html.match(/class="cfn">(\d+)/)[1] });
const see = rows => rows().map(i => `${i.qty} ${i.card_id} ${i.finish} ${i.condition === "Near Mint" ? "NM" : i.condition}${i.purchase_price != null ? " $" + i.purchase_price : ""}${i.acquired_at ? " " + i.acquired_at : ""}${i.signed ? " signed" : ""}`).sort();
for (const [place, kind] of [["a binder", "binder"], ["a trade binder", "trade"], ["a box", "box"], ["a list", "list"], ["a wishlist", "wishlist"], ["the library, in no binder", null]])
  test(`plus, then foil, in ${place}: the card that was there stays normal`, async () => {
    const { run, rows, html } = app();
    run(`IBC.set("a", A); var f = ${kind ? `Store.save("folders", { name: "X", kind: "${kind}", pockets: ${kind === "binder" ? 9 : null} }).id` : "null"}; F = { ei_f: f || "" }; editItem(addCopies(A, { folder_id: f }).id)`);
    assert.deepEqual(counts(html()), { nonfoil: 1, foil: 0, n: 1 }); await run(`tap({ fin: "foil" })`); assert.deepEqual(counts(html()), { nonfoil: 1, foil: 0, n: 0 }); await run(`tap({ q: "1" })`); assert.deepEqual(counts(html()), { nonfoil: 1, foil: 1, n: 1 }); await run(`tap({ a: "save" })`);
    assert.deepEqual(see(rows), ["1 a foil NM", "1 a nonfoil NM"]); assert.equal(new Set(rows().map(i => i.folder_id)).size, 1);
  });
test("foil, then plus, with several normal ones there; a raised count changes only the new copies", async () => {
  const { run, rows } = app();
  run(`IBC.set("a", A); editItem(addCopies(A, { qty: 2 }).id)`); await run(`tap({ fin: "foil" })`); await run(`tap({ q: "1" })`); await run(`tap({ a: "save" })`); assert.deepEqual(see(rows), ["1 a foil NM", "2 a nonfoil NM"]);
  run(`editItem(Store.rows("items").find(i => i.qty === 2).id)`); await run(`tap({ copies: "all" })`); await run(`tap({ q: "1" })`); await run(`tap({ q: "1" })`); await run(`tap({ cond: "Lightly Played" })`); await run(`tap({ a: "save" })`);
  assert.deepEqual(see(rows), ["1 a foil NM", "2 a nonfoil Lightly Played", "2 a nonfoil NM"]);
});
test("an added copy has its own printing, price, date and marks; the old one keeps its own", async () => {
  const { run, rows, html } = app(), start = `IBC.set("a", A); pickPrinting = async () => "b"; var o = addCopies(A, { acquired_at: "2026-01-02", got: { acquired_how: "bought", purchase_price: 5 } })`;
  run(`${start}; editItem(o.id)`); await run(`tap({ q: "1" })`); assert.doesNotMatch(html(), /value="5.00"/);
  await run(`tap({ q: "-1" })`); await run(`tap({ a: "print" })`); await run(`tap({ q: "1" })`); await run(`tap({ mark: "signed" })`); run(`F = { ei_pp: "9", ei_got: "2026-12-30" }`); await run(`tap({ a: "save" })`);
  assert.deepEqual(see(rows), ["1 a nonfoil NM $5 2026-01-02", "1 b nonfoil NM $9 2026-12-30 signed"]);
  run(`F = {}; editItem(o.id)`); await run(`tap({ q: "1" })`); await run(`tap({ a: "save" })`); assert.deepEqual(see(rows)[1], "2 a nonfoil NM $5 2026-01-02");      // only the count: more of the same
  run(`editItem(o.id)`); await run(`tap({ q: "1" })`); await run(`tap({ q: "-1" })`); assert.match(html(), /value="5.00"/); await run(`tap({ a: "save" })`); assert.deepEqual(see(rows)[1], "2 a nonfoil NM $5 2026-01-02");
});
test("adding from any add screen never changes what's there", async () => {
  const { run, rows } = app();
  run(`addCopies(A); addSheet(A)`); await run(`tap({ fin: "foil" })`); await run(`tap({ q: "1" })`); await run(`tap({ a: "add" })`); assert.deepEqual(see(rows), ["1 a foil NM", "1 a nonfoil NM"]);
  run(`addSheet(A)`); await run(`tap({ cond: "Damaged" })`); await run(`tap({ q: "1" })`); await run(`tap({ a: "add" })`); assert.deepEqual(see(rows), ["1 a foil NM", "1 a nonfoil Damaged", "1 a nonfoil NM"]);
});
test("in a deck: plus, then foil adds one foil copy; quick add never joins a foil line", async () => {
  const { run } = app(), deck = () => run(`deckCards(d.id).map(c => c.qty + " " + c.card_id + " " + rowFin(c, A)).sort().join()`);
  run(`var d = Store.save("decks", { name: "D", format: "modern" }); DV.id = d.id; DV.cards = new Map([["a", A], ["b", B]]); route = { v: "home" }; deckAdd(d.id, A); deckEdit(deckCards(d.id)[0].id)`);
  await run(`tap({ fin: "foil" })`); await run(`tap({ q: "1" })`); await run(`tap({ a: "save" })`); assert.equal(deck(), "1 a foil,1 a nonfoil");
  run(`for (const c of deckCards(d.id)) if (c.finish !== "foil") Store.remove("deck_cards", c.id)`); await run("quickDeck(A, d.id)"); assert.equal(deck(), "1 a foil,1 a nonfoil");
});
test("on the scan list: plus, then foil; condition and signed change one copy", async () => {
  const { run } = app(), list = () => run(`SC.list.map(x => x.qty + " " + x.finish + " " + x.condition).sort().join()`);
  run(`SC.list = [{ c: A, qty: 1, finish: "nonfoil", condition: "Near Mint" }]; scanFix(0)`); await run(`tap({ fin: "foil" })`); await run(`tap({ q: "1" })`); await run(`tap({ a: "add" })`); assert.equal(list(), "1 foil Near Mint,1 nonfoil Near Mint");
  run(`cardPopClose = cardPopPanel = scanPop = () => {}; SC.list = [{ c: A, qty: 3, finish: "nonfoil", condition: "Near Mint" }]; scanOne(0, { condition: "Damaged" })`); assert.equal(list(), "1 nonfoil Damaged,2 nonfoil Near Mint");
});
test("in a trade: the condition button changes one copy", async () => {
  const { run } = app(); run(`TR.sides = [[{ c: A, qty: 2, finish: "nonfoil", condition: "Near Mint" }], []]; pick = async () => "Damaged"`); await run("tradeCond(0, 0)");
  assert.equal(run(`TR.sides[0].map(x => x.qty + x.condition).join()`), "1Near Mint,1Damaged");
});
test("moving or deleting a picked stack can take just one copy", async () => {
  const { run, rows } = app(); run(`var b = Store.save("folders", { name: "B", kind: "binder" }).id, a = addCopies(A, { qty: 3 }); pickFolder = async () => b; pick = async () => "one"; confirmBox = async () => true; IB.sel = new Set([a.id])`);
  await run("ibSelMove()"); assert.deepEqual(rows().map(i => i.qty).sort(), [1, 2]); run(`IB.sel = new Set([a.id])`); await run("ibSelDelete()"); assert.deepEqual(rows().map(i => i.qty), [1, 1]);
});
// ---- the count is of the printing and finish on screen, and starts at 0 (Eric, Dec 30)
test("the add form starts at 0, and nothing is added until +", async () => {
  const { run, html, rows } = app(); run("addSheet(A)"); assert.deepEqual(counts(html()), { nonfoil: 0, foil: 0, n: 0 }); assert.match(html(), /data-a="add"[^>]*disabled/);
  await run(`tap({ q: "-1" })`); await run(`tap({ a: "add" })`); assert.equal(rows().length, 0);
  await run(`tap({ q: "1" })`); await run(`tap({ fin: "foil" })`); assert.equal(counts(html()).n, 0); await run(`tap({ q: "1" })`); await run(`tap({ q: "1" })`); assert.deepEqual(counts(html()), { nonfoil: 1, foil: 2, n: 2 });
  await run(`tap({ a: "add" })`); assert.deepEqual(see(rows), ["1 a nonfoil NM", "2 a foil NM"]);
});
test("adding where there are some already counts those too, and never takes them away", async () => {
  const { run, html, rows } = app(); run(`var f = Store.save("folders", { name: "X", kind: "box" }).id; addCopies(A, { qty: 3, folder_id: f }); F = { ei_f: f }; addSheet(A, { folder: f })`); assert.deepEqual(counts(html()), { nonfoil: 3, foil: 0, n: 3 });
  await run(`tap({ q: "-1" })`); assert.equal(counts(html()).n, 3); await run(`tap({ q: "1" })`); assert.equal(counts(html()).n, 4); await run(`tap({ a: "add" })`); assert.deepEqual(see(rows), ["4 a nonfoil NM"]);
});
test("looking at foil and saving changes nothing; minus to 0 takes the copy out, with Undo", async () => {
  const { run, html, rows } = app(); run(`IBC.set("a", A); var undo; toastAct = (t, l, f) => { undo = f; }; var o = addCopies(A, { acquired_at: "2026-01-02", got: { purchase_price: 5 } }); editItem(o.id)`);
  await run(`tap({ fin: "foil" })`); await run(`tap({ a: "save" })`); assert.deepEqual(see(rows), ["1 a nonfoil NM $5 2026-01-02"]);
  run("editItem(o.id)"); await run(`tap({ q: "-1" })`); assert.match(html(), /Save takes 1 copy out of your collection/); await run(`tap({ a: "save" })`); assert.equal(rows().length, 0); run("undo()"); assert.deepEqual(see(rows), ["1 a nonfoil NM $5 2026-01-02"]);
});
test("a copy entered wrong switches in one step and keeps its price and date; minus switches it back", async () => {
  const { run, html, rows } = app(); run(`IBC.set("a", A); var o = addCopies(A, { qty: 2, acquired_at: "2026-01-02", got: { purchase_price: 5 } }); editItem(o.id)`);
  await run(`tap({ fin: "foil" })`); await run(`tap({ swap: "1" })`); assert.deepEqual(counts(html()), { nonfoil: 1, foil: 1, n: 1 }); await run(`tap({ q: "-1" })`); assert.deepEqual(counts(html()), { nonfoil: 2, foil: 0, n: 0 });
  await run(`tap({ swap: "1" })`); await run(`tap({ a: "save" })`); assert.deepEqual(see(rows), ["1 a foil NM $5 2026-01-02", "1 a nonfoil NM $5 2026-01-02"]);
  run("editItem(o.id)"); await run(`tap({ fin: "foil" })`); assert.equal(counts(html()).n, 1); assert.match(html(), /value="5.00"/);
});
test("normal minus and foil plus in one go; both finishes with their own details", async () => {
  const { run, rows } = app(); run(`IBC.set("a", A); editItem(addCopies(A, { qty: 2 }).id)`);
  await run(`tap({ q: "-1" })`); await run(`tap({ fin: "foil" })`); await run(`tap({ q: "1" })`); await run(`tap({ cond: "Damaged" })`); run(`F = { ei_pp: "7" }`); await run(`tap({ how: "bought" })`); run("F = {}"); await run(`tap({ fin: "nonfoil" })`); await run(`tap({ a: "save" })`);
  assert.deepEqual(see(rows), ["1 a foil Damaged $7", "1 a nonfoil NM"]);
});
test("copies of one finish that differ are counted together and picked one by one", async () => {
  const { run, html, rows } = app(); run(`IBC.set("a", A); var o = addCopies(A); addCopies(A, { condition: "Damaged" }); editItem(o.id)`); assert.equal(counts(html()).nonfoil, 2); assert.match(html(), /1× DMG/);
  await run(`tap({ go: "1" })`); await run(`tap({ q: "-1" })`); await run(`tap({ a: "save" })`); assert.deepEqual(see(rows), ["1 a nonfoil NM"]);
});
test("in a deck: another printing starts at 0, and one tap switches the copy", async () => {
  const { run, html } = app(), deck = () => run(`deckCards(d.id).map(c => c.qty + c.card_id).sort().join()`);
  run(`var d = Store.save("decks", { name: "D", format: "modern" }); DV.id = d.id; DV.cards = new Map([["a", A]]); route = { v: "home" }; pickPrinting = async () => "b"; deckAdd(d.id, A, 2); deckEdit(deckCards(d.id)[0].id)`);
  await run(`tap({ a: "print" })`); assert.equal(counts(html()).n, 0); await run(`tap({ swap: "1" })`); await run(`tap({ a: "save" })`); assert.equal(deck(), "1a,1b");
});
test("a scan read wrong: switched in one step, or taken off the list", async () => {
  const { run } = app(), list = () => run(`SC.list.map(x => x.qty + " " + x.finish + (x.sure ? " sure" : "")).sort().join()`);
  run(`SC.list = [{ c: A, qty: 2, finish: "nonfoil", condition: "Near Mint" }]; scanFix(0)`); await run(`tap({ fin: "foil" })`); await run(`tap({ swap: "1" })`); await run(`tap({ a: "add" })`); assert.equal(list(), "1 foil sure,1 nonfoil");
  run(`SC.list = [{ c: A, qty: 1, finish: "nonfoil", condition: "Near Mint" }]; scanFix(0)`); await run(`tap({ fin: "foil" })`); await run(`tap({ swap: "1" })`); await run(`tap({ a: "add" })`); assert.equal(list(), "1 foil sure");
});

test("a card in a deck can be marked as a proxy, by the copy, and the collection stays as it is", async () => {
  const { run, html, rows } = app(), see = () => run(`deckCards(d.id).map(c => c.card_id + c.finish + c.qty + "p" + (c.proxies || 0)).sort().join()`);
  run(`var d = Store.save("decks", { name: "D", format: "modern" }); DV.id = d.id; DV.cards = new Map([["a", A], ["b", B]]); route = { v: "home" }; deckAdd(d.id, A, 1, "main", "nonfoil"); var id = deckCards(d.id)[0].id; deckEdit(id)`);
  assert.ok(html().includes("This is a proxy")); await run(`tap({ prox: "1" })`); await run(`tap({ a: "save" })`); assert.equal(see(), "anonfoil1p1");
  run("deckEdit(id)"); await run(`tap({ fin: "foil" })`); await run(`tap({ swap: "1" })`); await run(`tap({ a: "save" })`); assert.equal(see(), "afoil1p1");      // still a proxy, now of the foil
  run("var one = () => deckEdit(deckCards(d.id)[0].id); one()"); await run(`tap({ q: "1" })`); assert.ok(html().includes("of 2 are proxies")); await run(`tap({ a: "save" })`); assert.equal(see(), "afoil2p1");
  run("one()"); await run(`tap({ fin: "nonfoil" })`); await run(`tap({ swap: "1" })`); await run(`tap({ a: "save" })`); assert.equal(see(), "afoil1p1,anonfoil1p0");      // the real one changed
  run(`deckEdit(deckCards(d.id).find(c => c.proxies).id)`); await run(`tap({ prox: "-1" })`); await run(`tap({ a: "save" })`); assert.equal(see(), "afoil1p0,anonfoil1p0");
  assert.equal(rows().length, 0);
});

/* Changing a card between foil and normal changes its price too.  node --test tools/app-check/ */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
const LEAF = { id: "leaf", name: "Orochi Leafcaller", prices: { usd: 0.31, usd_foil: 183.7 } };

/** The app with one foil line, its edit sheet open. tap() presses a button on the sheet. */
function app({ known = true, signal = true } = {}) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const doc = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el };
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: doc, navigator: { onLine: true }, location: { hash: "", origin: "" }, localStorage: { getItem: () => null, setItem() {} },
    crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0 });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "cardpop", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "opened"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  Object.assign(ctx, { LEAF, signal, box: {}, FIELDS: { "#ei_f": "", "#ei_t": "", "#ei_n": "", "#ei_l": "en", "#ei_pp": "154.26" } });
  run(`redraw = draw = () => {}; Sync.soon = () => {}; Store._put = () => {}; Store.cacheSetMany = () => {}; closeSheet = () => {}; marksRead = () => {};
    Store.setMeta = (k, v) => { Store.meta[k] = v; }; Store.meta.priceDay = "today";
    Cards.getMany = async ids => { const m = new Map(signal ? ids.map(id => [id, LEAF]) : []); m.failed = signal ? [] : ids; return m; };
    document.querySelector = s => s in FIELDS ? { value: FIELDS[s] } : null; document.body = { contains: () => true };
    sheet = (html, on) => { box.innerHTML = html; tap = d => on({ target: { closest: () => ({ dataset: d }) } }); return { querySelector: () => box }; }; var tap;
    Store.data.items.set("i1", { id: "i1", card_id: "leaf", name: LEAF.name, finish: "foil", price: 183.7, price_prev: 180, price_at: "x", qty: 1, condition: "Near Mint", tags: [] });
    ${known ? `IBC.set("leaf", LEAF);` : ""} editItem("i1");`);
  return { run, line: () => JSON.parse(JSON.stringify(run(`Store.get("items", "i1")`))) };
}
const settle = () => new Promise(r => setTimeout(r, 20));

test("Foil to normal: the normal price, on the sheet and saved, and no fake price drop in the movers", async () => {
  const { run, line } = app();
  await run(`tap({ fin: "nonfoil" })`); assert.match(run("box.innerHTML"), /\$0\.31/); await run(`tap({ swap: "1" })`); assert.match(run("box.innerHTML"), /\$0\.31/);
  await run(`tap({ a: "save" })`); const i = line();
  assert.deepEqual([i.finish, i.price, i.price_prev, i.price_at], ["nonfoil", 0.31, null, null]);
});
test("Same finish: the price stays as it was", async () => {
  const { run, line } = app();
  await run(`tap({ fin: "nonfoil" })`); await run(`tap({ fin: "foil" })`); await run(`tap({ a: "save" })`);
  assert.deepEqual([line().price, line().price_prev], [183.7, 180]);
});
test("Card not looked up yet: filled in once it is", async () => {
  const { run, line } = app({ known: false });
  await run(`tap({ fin: "nonfoil" })`); await run(`tap({ swap: "1" })`); await run(`tap({ a: "save" })`); await settle();
  assert.equal(line().price, 0.31);
});
test("No signal: blank, never the foil price, and today's price refresh runs again", async () => {
  const { run, line } = app({ known: false, signal: false });
  await run(`tap({ fin: "nonfoil" })`); await run(`tap({ swap: "1" })`); await run(`tap({ a: "save" })`); await settle();
  assert.equal(line().price, null); assert.equal(run("Store.meta.priceDay"), "");
});

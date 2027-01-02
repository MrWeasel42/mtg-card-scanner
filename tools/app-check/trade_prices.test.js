/* A trade always uses today's prices, whatever the card came from, and says so when it can't.  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const net = { status: 200, usd: "9.00", asked: 0, knows: true }, timers = [];
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout: (f, ms) => ms >= 5000 ? timers.push(f) : setTimeout(f, 0), clearTimeout() {}, setInterval() {}, addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0,
    fetch: async (u, o) => { if (!u.includes("/cards/collection")) return { ok: false, status: 404 }; net.asked++; if (!net.status) throw new TypeError("Failed to fetch");
      return { ok: net.status === 200, status: net.status, json: async () => ({ data: net.knows ? JSON.parse(o.body).identifiers.map(i => ({ id: i.id, name: "Badlands", prices: { usd: net.usd, eur: "8.00" } })) : [] }) }; } });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "bracket", "deck_check", "cardpop", "views_game", "views_extra"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`Sync.soon = () => {}; Store._put = () => {}; var draws = 0, said = [], answer = true; redraw = redrawBehind = () => { draws++; if (draws > 50) throw new Error("redraws forever"); V.trade.after(); }; toast = () => {}; route = { v: "trade" };
    pick = async () => "log"; confirmBox = async (t, x) => { said.push(t + " " + x); return answer; };
    var old = (id = "bad") => ({ id, name: "Badlands", setCode: "3ED", number: "282", prices: { usd: 5 }, at: Date.parse("2026-12-20T12:00:00Z"), image: "" });`);
  return { run, net, timers };
}
const settle = () => new Promise(r => setTimeout(r, 40));
test("An old database price is replaced the moment a card goes into the trade", async () => {
  const { run, net } = app(); run("tradePush(0, old())"); assert.match(run("V.trade()"), /Getting today's prices/); await settle();
  assert.equal(run("trSide(0)"), 9); assert.match(run("V.trade()"), /Today's prices, checked at/); assert.equal(net.asked, 1);
  run("V.trade.after()"); await settle(); assert.equal(net.asked, 1);
  run(`TR.src = "cm"`); assert.equal(run("trSide(0)"), 8);
});
test("A trade left open is checked again an hour later, before it's done", async () => {
  const { run, net } = app(); run("tradePush(0, old())"); await settle();
  run("TR.sides[0][0].c.at -= 2 * 36e5"); net.usd = "12.00"; await run("answer = false; tradeDone()");
  assert.match(run("said.join()"), /The prices just changed.*\$12\.00.*\$9\.00/); assert.equal(run(`Store.rows("logs").length`), 0); assert.equal(run("TR.sides[0].length"), 1);
  await run("answer = true; tradeDone()"); assert.equal(run(`Store.rows("logs")[0].data.give_total`), 12); assert.equal(run("TR.sides[0].length"), 0);
});
for (const status of [0, 429]) test(`No fresh price (${status || "no connection"}): says how old it is, warns before trading, tries again`, async () => {
  const { run, net, timers } = app(); net.status = status; run("tradePush(0, old())"); await settle();
  const page = run("V.trade()"); assert.match(page, /doesn't have today's price/); assert.match(page, /price from Dec 20/); assert.equal(timers.length, 1);
  await run("answer = false; tradeDone()"); assert.match(run("said.join()"), /Some prices are old Badlands: price from Dec 20/); assert.equal(run("TR.sides[0].length"), 1);
  net.status = 200; run("Cards._blocked = 0"); timers.at(-1)(); await settle(); assert.equal(run("trSide(0)"), 9);
});
test("A card Scryfall doesn't know isn't asked about forever", async () => {
  const { run, net } = app(); net.knows = false; run("tradePush(0, old())"); await settle();
  assert.equal(net.asked, 1); assert.match(run("V.trade()"), /no newer one/);
});
test("Add to trade from a card page or popup works", async () => {
  const { run } = app(); run("TR.active = 1; tradePush(TR.active || 0, old())"); await settle(); assert.equal(run("TR.sides[1].length"), 1);
  for (const f of ["cardpop.js", "views_search.js"]) assert.doesNotMatch(fs.readFileSync(path.join(JS, f), "utf8"), /TR\.side\b/);
});

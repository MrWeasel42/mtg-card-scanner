/* The line for Scryfall: what you type goes first, typed-over text is never sent, and nothing is asked twice.  node --test tools/app-check/*.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js");
function app(answer = () => ({ data: [] })) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true }), sent = [];
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, addEventListener() {}, scrollTo() {}, innerWidth: 1200, scrollY: 0,
    fetch: async u => { u = decodeURIComponent(u); if (!u.includes("api.scryfall.com/cards")) return { ok: false, status: 404 }; sent.push([Date.now(), u]); return { ok: true, status: 200, json: async () => answer(u) }; } });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  return { run: code => vm.runInContext(code, ctx), sent };
}
test("Typed-over text isn't sent, typing goes before background lookups, and calls stay half a second apart", async () => {
  const { run, sent } = app();
  await run(`var now = "a"; Promise.all([Cards.search("first"), Cards.api("/cards/search?q=background", undefined, { low: true }), Cards.search("half", { live: () => now === "a" }).catch(() => {}), (now = "b", Cards.search("whole", { live: () => now === "b" }))])`);
  assert.deepEqual(sent.map(x => x[1].match(/q=(\w+)/)[1]), ["first", "whole", "background"]);
  for (let i = 1; i < sent.length; i++) assert.ok(sent[i][0] - sent[i - 1][0] >= 490);
});
test("The same search again is answered without asking", async () => {
  const { run, sent } = app(() => ({ data: [{ id: "x", name: "Street Wraith" }] }));
  await run(`Cards.search("street wraith")`); assert.equal((await run(`Cards.search("street wraith")`))[0].name, "Street Wraith"); assert.equal(sent.length, 1);
});
test("Half-typed names don't cost an extra lookup once the name list is here", async () => {
  const { run, sent } = app(() => ({ data: [{ id: "x", name: "Street Wraith" }] }));
  await run(`Cards._names = ["Street Wraith"]; Cards._alts = []; Cards.sets = async () => []; cardNameSearch("street wr", 40, "commander", "id<=ubr")`); assert.equal(sent.length, 1);
});
test("A printing with the same card on both sides (borderless Overgrown Tomb) is listed with the others", async () => {
  const side = { name: "Overgrown Tomb", oracle_id: "o", type_line: "Land — Swamp Forest", mana_cost: "", oracle_text: "Pay 2 life.", cmc: 0 };
  const { run } = app(() => ({ data: [{ id: "a", oracle_id: "o", name: "Overgrown Tomb", set: "ecl", collector_number: "266" },
    { id: "b", layout: "reversible_card", name: "Overgrown Tomb // Overgrown Tomb", set: "ecl", collector_number: "350", card_faces: [side, side] }] }));
  const ps = JSON.parse(await run(`Cards.printings({ name: "Overgrown Tomb", oracleId: "o" }).then(JSON.stringify)`));
  assert.deepEqual(ps.map(c => [c.name, c.number]), [["Overgrown Tomb", "266"], ["Overgrown Tomb", "350"]]);
  assert.deepEqual([ps[1].typeLine, ps[1].oracleText, ps[1].manaCost, ps[1].manaValue], ["Land — Swamp Forest", "Pay 2 life.", "", 0]);
  const omen = JSON.parse(run(`JSON.stringify(Cards.fromScryfall({ layout: "reversible_card", name: "Bloomvine Regent // Claim Territory // Bloomvine Regent", card_faces: [{ name: "Bloomvine Regent", mana_cost: "{3}{G}{G}", cmc: 5 }, { name: "Claim Territory", mana_cost: "{2}{G}" }] }))`));
  assert.deepEqual([omen.name, omen.manaCost, omen.manaValue], ["Bloomvine Regent // Claim Territory", "{3}{G}{G} // {2}{G}", 5]);
});
test("Typing on is answered from the cards already found, when those were all of them", async () => {
  const names = ["Overgrown Tomb", "Overgrown Estate", "Overgrown Armasaur"].map(name => ({ id: name, name }));
  const { run, sent } = app(() => ({ data: names })), find = async q => JSON.parse(await run(`Cards.search(${JSON.stringify(q)}).then(r => JSON.stringify(r.map(c => c.name)))`));
  assert.equal((await find("overgrown")).length, 3); assert.deepEqual(await find("overgrown tom"), ["Overgrown Tomb"]); assert.deepEqual(await find("overgrown tomb"), ["Overgrown Tomb"]); assert.equal(sent.length, 1);
  await find("overgrown t:land"); assert.equal(sent.length, 2);          // other filters: ask
  await find("overgrown zz"); assert.equal(sent.length, 3);              // nothing left: ask
});
test("When there were more cards than fit, typing on asks again", async () => {
  const { run, sent } = app(() => ({ data: [{ id: "a", name: "Sol Ring" }, { id: "b", name: "Solemn" }], has_more: true, next_page: "https://api.scryfall.com/cards/search?page=2" }));
  await run(`Cards.search("sol", { limit: 2 })`); await run(`Cards.search("sol ring", { limit: 2 })`); assert.equal(sent.length, 2);
});

/* Deleted cards must stay deleted, whatever an app that was asleep still thinks.  node --test tools/app-check/*.test.js
   On Dec 22-24 2026 a device with an old copy of the library refreshed its prices before it had heard of the deletes, and
   sent 6,538 deleted cards back. */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const CORE = fs.readFileSync(path.join(__dirname, "../../app/js/core.js"), "utf8");
/** The cloud, with its two triggers: updated_at is the cloud's own clock, and keep_deleted. */
function cloud() {
  let t = Date.parse("2026-12-21T15:00:00Z"); const tables = {};
  const put = (n, r) => { const m = tables[n] ||= new Map(), old = m.get(r.id); let x = { restored_at: null, deleted: false, ...old, ...r };
    if (old?.deleted && !x.deleted && x.restored_at === old.restored_at) x = { ...old };
    x.updated_at = new Date(t += 1000).toISOString(); m.set(r.id, x); };
  const got = { rows: 0, asks: 0 };                                             // whole rows that went down
  const pick = (r, cols) => cols === "*" ? { ...r } : Object.fromEntries(cols.split(",").map(k => [k, r[k]]));
  const from = n => ({
    upsert: b => { b.forEach(r => put(n, r)); return { select: async cols => ({ data: b.map(r => pick(tables[n].get(r.id), cols)) }) }; },
    select: (cols = "*") => {
      let rows = [...(tables[n] || new Map()).values()], by = [], cut = [0, 1e9];
      const q = { gt: (k, v) => (rows = rows.filter(r => r[k] > v), q), eq: (k, v) => (rows = rows.filter(r => r[k] === v), q), in: (k, v) => (rows = rows.filter(r => v.includes(r[k])), q),
        order: (k, o) => (by.push([k, o?.ascending === false ? -1 : 1]), q), range: (a, b) => (cut = [a, b + 1], q),
        then: (ok, bad) => { rows.sort((x, y) => { for (const [k, d] of by) if (x[k] !== y[k]) return x[k] < y[k] ? -d : d; return 0; });
          const data = rows.slice(...cut).map(r => pick(r, cols)); got.asks++; if (cols === "*") got.rows += data.length; return Promise.resolve({ data, count: rows.length }).then(ok, bad); } };
      return q; } });
  return { put, from, tables, got };
}
function device(sb) {
  const ctx = vm.createContext({ console, document: { querySelector: () => null, querySelectorAll: () => [], documentElement: {} }, navigator: {}, location: {}, crypto: globalThis.crypto, setTimeout: f => setTimeout(f, 0), clearTimeout() {}, setInterval() {}, addEventListener() {} });
  ctx.window = ctx; vm.runInContext(CORE, ctx); ctx.sb = sb;
  const run = c => vm.runInContext(c, ctx);
  run(`Sync.soon = () => {}; Store._put = Store._del = () => {}; Store._tx = () => ({ put() {} }); Sync.sb = sb; Sync.user = { id: "u" };`);
  return run;
}
test("A device that wakes up with an old copy can't bring deleted cards back", async () => {
  const sb = cloud(); for (const id of ["a", "b"]) sb.put("items", { id, name: id, qty: 1, price: 1 });
  const phone = device(sb); await phone("Sync.run()"); assert.equal(phone(`Store.rows("items").length`), 2);
  sb.put("items", { id: "a", deleted: true });                                  // deleted on the PC while the phone sleeps
  phone(`for (const i of Store.rows("items")) Store.save("items", { ...i, price: 2 })`);   // the phone refreshes prices first
  await phone("Sync.run()");
  assert.equal(sb.tables.items.get("a").deleted, true); assert.equal(sb.tables.items.get("b").price, 2);
  assert.equal(phone(`Store.rows("items").map(i => i.id).join()`), "b");        // and the phone lets go of it too
});
test("Undo still brings a deleted card back, on every device", async () => {
  const sb = cloud(); sb.put("items", { id: "a", name: "a", qty: 1, price: 1 });
  const web = device(sb), phone = device(sb); await web("Sync.run()"); await phone("Sync.run()");
  for (let k = 0; k < 2; k++) {
    web(`Store.remove("items", "a")`); await web("Sync.run()"); await phone("Sync.run()"); assert.equal(phone(`Store.rows("items").length`), 0);
    await new Promise(r => setTimeout(r, 5));
    web(`Store.save("items", { ...Store.data.items.get("a"), deleted: false })`); await web("Sync.run()"); await phone("Sync.run()");
    assert.equal(sb.tables.items.get("a").deleted, false); assert.equal(phone(`Store.rows("items").length`), 1);
  }
});
test("Waiting for the sync waits for one that was already going", async () => {
  const sb = cloud(); sb.put("items", { id: "a", name: "a", qty: 1 });
  const web = device(sb); web("Sync.run()"); await web("Sync.settled()");
  assert.equal(web("Sync.busy"), false); assert.equal(web(`Store.rows("items").length`), 1);
});
const line = (id, x) => ({ id, user_id: "u", name: id, qty: 1, price: 1, ...x }), many = n => Array.from({ length: n }, (_, k) => "c" + String(k).padStart(5, "0"));
test("Nothing new: nothing is downloaded again, however big the last change was", async () => {
  const sb = cloud(); for (const id of many(2500)) sb.put("items", line(id)); for (const r of sb.tables.items.values()) r.updated_at = "2026-12-21T15:30:00.123456+00:00";
  const web = device(sb); await web("Sync.run()"); assert.equal(web(`Store.rows("items").length`), 2500); assert.equal(sb.got.rows, 2500);
  for (let k = 0; k < 5; k++) await web("Sync.run()"); assert.equal(sb.got.rows, 2500);
  web("Store.meta.seen_items.at -= 200e3"); await web("Sync.run()"); sb.got.asks = 0; await web("Sync.run()"); assert.equal(sb.got.asks, 5);   // one short question per table
  sb.put("items", line("c00007", { qty: 3 })); await web("Sync.run()"); assert.equal(sb.got.rows, 2501); assert.equal(web(`Store.get("items", "c00007").qty`), 3);
});
test("A device's own changes don't come back down, and other devices get all of them", async () => {
  const sb = cloud(); for (const id of many(1500)) sb.put("items", line(id));
  const web = device(sb), phone = device(sb); await web("Sync.run()"); await phone("Sync.run()"); sb.got.rows = 0;
  web(`for (const i of Store.rows("items")) Store.save("items", { ...i, price: 2 })`); await web("Sync.run()"); await web("Sync.run()"); assert.equal(sb.got.rows, 0);
  await phone("Sync.run()"); assert.equal(phone(`Store.rows("items").filter(i => i.price === 2).length`), 1500); assert.equal(sb.got.rows, 1500);
  sb.put("items", line("c00001", { deleted: true })); await web("Sync.run()"); assert.equal(web(`Store.rows("items").length`), 1499);
});
test("A change that lands late, with an older timestamp, still arrives", async () => {
  const sb = cloud(); sb.put("items", line("a")); sb.put("items", line("b")); const web = device(sb); await web("Sync.run()");
  sb.put("items", line("a", { qty: 4 })); const a = sb.tables.items.get("a"); a.updated_at = new Date(Date.parse(sb.tables.items.get("b").updated_at) - 30e3).toISOString();
  await web("Sync.run()"); assert.equal(web(`Store.get("items", "a").qty`), 4);
});
test("What the cloud adds to a new row, or changes in a slab, comes back", async () => {
  const sb = cloud(); sb.put("items", line("a", { source: "phone" })); const web = device(sb); await web("Sync.run()"); sb.got.rows = 0;
  web(`Store.save("items", { id: "n", name: "n", qty: 1, price: 1 }); Store.save("items", { ...Store.get("items", "a"), grade: { co: "PSA" } })`); await web("Sync.run()");
  assert.equal(sb.got.rows, 2); assert.equal(web(`"restored_at" in Store.get("items", "n")`), true);
});
test("Once it's all here, one question a minute tells if anything is new", async () => {
  const sb = cloud(); let marks = 0; sb.put("items", line("a")); sb.put("decks", { id: "d" });
  sb.rpc = async () => { marks++; const data = {}; for (const t of ["folders", "items", "decks", "deck_cards", "logs"]) data[t] = [...(sb.tables[t] || new Map()).values()].map(r => r.updated_at).sort().pop() ?? null; return { data }; };
  const web = device(sb); await web("Sync.run()"); assert.equal(marks, 0); assert.ok(sb.got.asks >= 5);
  web(`for (const t of CONFIG.tables) Store.meta["seen_" + t].at -= 200e3`); await web("Sync.run()"); marks = sb.got.asks = 0;
  await web("Sync.run()"); assert.equal(marks, 1); assert.equal(sb.got.asks, 0);
  sb.put("items", line("a", { qty: 3 })); await web("Sync.run()"); assert.equal(web(`Store.get("items", "a").qty`), 3);
  sb.put("logs", { id: "l" }); sb.rpc = async () => { throw new Error("no such function"); }; await web("Sync.run()"); assert.equal(web(`Store.rows("logs").length`), 1);   // then the tables are asked as before
});
/* On Dec 30 2026 every open app downloaded the last import (887 lines) again every minute, all night: 1 GB in a day. */
test("Lines already downloaded aren't downloaded again every minute, and a late one still arrives", async () => {
  const sb = cloud(); for (let i = 0; i < 50; i++) sb.put("items", { id: "i" + i, name: "n", qty: 1 });
  const web = device(sb), later = ms => web(`{ const now = Date.now.bind(Date), t = now() + ${ms}; Date.now = () => t; }`);
  await web("Sync.run()"); assert.equal(sb.got.rows, 50);
  later(30e3); await web("Sync.run()"); assert.equal(sb.got.rows, 50);                  // still looking back, but by id
  const newest = sb.tables.items.get("i49").updated_at;                         // saved late, with an earlier time than the newest
  sb.tables.items.set("late", { id: "late", name: "late", qty: 1, deleted: false, updated_at: new Date(Date.parse(newest) - 500).toISOString() });
  later(600e3); await web("Sync.run()"); assert.equal(sb.got.rows, 51); assert.equal(web(`Store.rows("items").length`), 51);
  later(60e3); await web("Sync.run()"); await web("Sync.run()"); assert.equal(sb.got.rows, 51);   // settled: nothing sent
  sb.put("items", { id: "new", name: "new", qty: 1 }); await web("Sync.run()");
  assert.equal(sb.got.rows, 52); assert.equal(web(`Store.rows("items").length`), 52);
});

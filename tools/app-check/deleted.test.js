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
  const from = n => ({ upsert: async b => { b.forEach(r => put(n, r)); return {}; }, select: () => {
    let rows = [...(tables[n] || new Map()).values()]; const q = { gt: (_, v) => (rows = rows.filter(r => r.updated_at > v), q), eq: (k, v) => (rows = rows.filter(r => r[k] === v), q),
      order: () => q, range: async (a, b) => ({ data: rows.sort((x, y) => x.updated_at < y.updated_at ? -1 : 1).slice(a, b + 1).map(r => ({ ...r })), count: rows.length }) }; return q; } });
  return { put, from, tables };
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
/* On Dec 30 2026 every open app downloaded the last import (887 lines) again every minute, all night: 1 GB in a day. */
test("Lines already downloaded aren't downloaded again every minute, and a late one still arrives", async () => {
  const sb = cloud(); for (let i = 0; i < 50; i++) sb.put("items", { id: "i" + i, name: "n", qty: 1 });
  let sent = 0; const from = sb.from; sb.from = n => { const q0 = from(n); return { ...q0, select: (...a) => { const q = q0.select(...a), range = q.range;
    q.range = async (...r) => { const x = await range(...r); if (n === "items") sent += x.data.length; return x; }; return q; } }; };
  const web = device(sb), later = ms => web(`{ const now = Date.now.bind(Date), t = now() + ${ms}; Date.now = () => t; }`);
  await web("Sync.run()"); assert.equal(sent, 50);
  later(30e3); await web("Sync.run()"); assert.equal(sent, 100);                 // still looking back
  const newest = sb.tables.items.get("i49").updated_at;                         // saved late, with an earlier time than the newest
  sb.tables.items.set("late", { id: "late", name: "late", qty: 1, deleted: false, updated_at: new Date(Date.parse(newest) - 500).toISOString() });
  later(600e3); await web("Sync.run()"); assert.equal(sent, 151); assert.equal(web(`Store.rows("items").length`), 51);
  later(60e3); await web("Sync.run()"); await web("Sync.run()"); assert.equal(sent, 151);   // settled: nothing sent
  sb.put("items", { id: "new", name: "new", qty: 1 }); await web("Sync.run()");
  assert.equal(sent, 152); assert.equal(web(`Store.rows("items").length`), 52);
});

/* The log of the browser scanner: every scan with its picture, what became of it, and nothing that can hold up a scan.  node --test tools/app-check/scan_log.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js"), R = require(path.join(JS, "scan/read.js"));
const ID = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function app() {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const net = { sent: [], fail: 0 }, timers = [];
  const ctx = vm.createContext({ console: { ...console, warn() {} }, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)", maxTouchPoints: 5 }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, crypto: globalThis.crypto, setTimeout: (f, ms) => { timers.push([f, ms]); return timers.length; }, clearTimeout: i => { if (timers[i - 1]) timers[i - 1][0] = null; }, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 390, scrollY: 0, ScanRead: R, NET: net });
  ctx.window = ctx;
  for (const f of ["core", "cards", "ui", "views_library", "graded", "binder", "views_search", "tags", "own_mark", "views_decks", "deck_add", "deck_build", "cardpop", "proxies", "views_game", "scan_deck", "scan_cam", "scan_log"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  const run = code => vm.runInContext(code, ctx);
  run(`Sync.soon = () => {}; Store._put = () => {}; redraw = () => ScanLog.watch(SC.list); go = v => { route = { v }; redraw(); }; toast = () => {}; Sync.user = { id: "u" };
    Sync.sb = { functions: { invoke: async (f, { body }) => { if (NET.fail) { return { error: { context: { status: NET.fail } } }; } NET.sent.push(JSON.parse(JSON.stringify(body))); return { data: { ok: true }, error: null }; } } };
    CAMV.reader = { ask: async job => job === "crop" ? { jpeg: "/9j/AAAA" } : null }; CAMV.zoom = 2;
    var card = (id, number = "1", name = "Opt") => ({ id, name, setCode: "DOM", number, finishes: ["nonfoil", "foil"], prices: {}, lang: "en" }), CS = [1, 2, 3].map(n => card("00000000-0000-4000-8000-" + String(n).padStart(12, "0"), String(n)));
    Cards.getMany = async ids => new Map(CS.filter(c => ids.includes(c.id)).map(c => [c.id, c]));
    var shot = c => { const x = { card: c, finish: "nonfoil", sure: true }; x.log = ScanLog.add(x, { alt: null, off: 0, small: { sets: ["DOM"], numbers: ["1"] } }, 2); return x; }, back = x => ({ id: x.card.id, sure: x.sure, finish: x.finish, log: x.log });`);
  /** Lets everything due go out. */
  const flush = async () => { run("ScanLog.send(true)"); for (let k = 0; k < 12; k++) { const due = timers.splice(0).filter(t => t[0]); if (!due.length) break; for (const [f] of due) f(); await new Promise(r => setTimeout(r, 2)); if (net.fail) break; } };
  return { run, net, timers, flush, adds: () => net.sent.filter(b => b.add).map(b => b.add), ends: () => Object.fromEntries(net.sent.flatMap(b => b.ends || []).map(e => [e.id, e])) };
}
test("Each scan is saved with what the scanner read and its picture, and nothing about who or where", async () => {
  const a = app(); a.run("shot(CS[0]); shot(CS[1])"); await a.flush(); const [x, y] = a.adds(); assert.equal(a.adds().length, 2); assert.notEqual(x.id, y.id);
  assert.deepEqual(x.guess, { id: ID(1), name: "Opt", set: "DOM", number: "1", finish: "nonfoil", sure: true }); assert.deepEqual(x.read, { alt: null, off: 0, sets: ["DOM"], numbers: ["1"], tries: 2 });
  assert.equal(x.pic, "/9j/AAAA"); assert.equal(x.device, "iPhone 18.5 2x"); assert.deepEqual(Object.keys(x).sort(), ["device", "guess", "id", "pic", "read"]);
});
test("A better read of the small print a moment later replaces the guess before it's sent", async () => {
  const a = app(); a.run("var x = shot(CS[0]); x.card = CS[1]; ScanLog.better(x)"); await a.flush(); assert.equal(a.adds()[0].guess.id, ID(2));
});
test("Fixing a printing, taking one off and adding the rest are all logged", async () => {
  const a = app(); await a.run("var xs = CS.map(shot); scanResults(xs.map(back))"); const id = a.run("xs.map(x => x.log)");
  a.run("SC.list.find(x => x.c === CS[0]).c = card('00000000-0000-4000-8000-000000000009', '9'); redraw(); SC.list.splice(SC.list.findIndex(x => x.c === CS[1]), 1); redraw()"); await a.flush();
  assert.equal(a.ends()[id[0]].outcome, "fixed"); assert.equal(a.ends()[id[0]].final.id, ID(9)); assert.equal(a.ends()[id[1]].outcome, "removed"); assert.equal(a.ends()[id[2]], undefined, "nothing happened to it yet");
  a.run("SC.dest = 'collection'"); await a.run("scanCommit()"); await a.flush();
  assert.deepEqual([a.ends()[id[0]].outcome, a.ends()[id[0]].final.id, a.ends()[id[1]].outcome, a.ends()[id[2]].outcome], ["added", ID(9), "removed", "added"]);
  assert.equal(a.run("Store.rows('items').length"), 2); assert.ok(a.run("Store.rows('items').every(i => !('log' in i))"), "the log's id isn't saved with the card");
});
test("Scanning straight into a trade, clearing the list, and undo on the camera", async () => {
  const a = app(); await a.run("var x = shot(CS[0]); SC.target = 'trade:0'; scanResults([back(x)])"); await a.flush(); assert.equal(a.ends()[a.run("x.log")].outcome, "added");
  await a.run("confirmBox = async () => true; var y = shot(CS[1]); scanResults([back(y)])"); await a.run("scanClear()"); await a.flush(); assert.equal(a.ends()[a.run("y.log")].outcome, "cleared");
  a.run("var z = shot(CS[2]); ScanLog.end(z.log, z, 'undone')"); await a.flush(); assert.equal(a.ends()[a.run("z.log")].outcome, "undone");
});
test("No signal: scans wait and go later; the pile has a limit; a refusal is dropped", async () => {
  const a = app(); a.net.fail = 503; a.run("shot(CS[0])"); await a.flush(); assert.equal(a.run("ScanLog.queue.length"), 1); assert.ok(a.timers.at(-1)[1] >= 5000, "not at once again");
  a.run("for (let k = 0; k < 80; k++) shot(CS[1])"); assert.equal(a.run("ScanLog.queue.length"), 60);
  a.net.fail = 400; a.run("ScanLog.queue.length = 1; ScanLog.busy = false"); await a.flush(); assert.equal(a.run("ScanLog.queue.length"), 0);
});
test("A log that breaks never stops a scan", async () => {
  const a = app(); a.run("CAMV.reader = { ask: async () => { throw new Error('x'); } }; shot(CS[0])"); await a.flush(); assert.equal(a.adds()[0].pic, null);
});
test("The picture is only the card, laid flat, in color", () => {
  const W = 60, H = 80, px = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const inside = x >= 10 && x < 50 && y >= 12 && y < 68, o = (y * W + x) * 4; px.set(inside ? [y < 40 ? 200 : 20, 40, 60, 255] : [0, 255, 0, 255], o); }
  const im = R.cardPicture(px, W, H, { x: [10, 49, 49, 10], y: [12, 12, 67, 67] }, 20, 28); assert.equal(im.data.length, 20 * 28 * 4);
  for (let i = 0; i < im.data.length; i += 4) assert.ok(im.data[i + 1] < 60, "no table in it"); assert.ok(im.data[0] > 150 && im.data[(27 * 20 + 5) * 4] < 60, "the right way up");
});
test("The server keeps known fields only, and takes nothing but a small JPEG", async () => {
  const { card, readOf, picture, PIC_MAX } = await import(path.join(__dirname, "../../supabase/functions/scan-log/clean.js"));
  assert.deepEqual(card({ id: ID(1), name: "x".repeat(999), set: "DOM", number: 5, sure: 1, evil: 1 }), { id: ID(1), name: "x".repeat(200), set: "DOM", number: null, finish: null, sure: true }); assert.equal(card({ id: "1; drop" }), null); assert.equal(card(null), null);
  assert.deepEqual(readOf({ sets: Array(50).fill("ABC"), off: "2" }), { name: null, alt: null, off: null, sets: Array(6).fill("ABC"), numbers: [], tries: null });
  assert.equal(picture(btoa("\xff\xd8\xff\xe0abc")).length, 7); assert.equal(picture(btoa("<svg/>")), null); assert.equal(picture("###"), null); assert.equal(picture(btoa("\xff\xd8\xff" + "a".repeat(PIC_MAX))), null);
});
test("A card it can't recognize is logged once, and the log hears it if it's read after all", async () => {
  const a = app(); a.run(`CAMV.taker = new CamTaker(); Object.assign(CAMV, { blank: 0, tried: 0, miss: null }); CamCards.errors = 0; var nope = n => { for (let k = 0; k < n; k++) camMissed(null, "", undefined); };`);
  a.run("nope(CAM_TRIES - 1)"); await a.flush(); assert.equal(a.adds().length, 0, "not at the first blurry picture");
  a.run("nope(30)"); await a.flush(); assert.equal(a.adds().length, 1); const m = a.adds()[0]; assert.equal(m.guess, null); assert.equal(m.miss, true); assert.equal(m.pic, "/9j/AAAA");
  a.run("camMissed({ name: 'Opt' }, 'took', { card: CS[1], finish: 'nonfoil', sure: true })"); await a.flush(); assert.deepEqual([a.ends()[m.id].outcome, a.ends()[m.id].final.id], ["later", ID(2)]);
  a.run("CAMV.taker.held = 'Opt'; nope(40)"); await a.flush(); assert.equal(a.adds().length, 1, "a card that's already taken isn't a miss");
  a.run("CAMV.taker.held = null; CamCards.errors = 5; nope(40)"); await a.flush(); assert.equal(a.adds().length, 1, "no signal isn't a miss");
});

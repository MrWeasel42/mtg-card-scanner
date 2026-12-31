/* Scanning with the camera in a phone's or tablet's browser: who gets it, finding a card's edges, reading the small print, names, and when a card counts.  node --test tools/app-check/scan_cam.test.js */
"use strict";
const test = require("node:test"), assert = require("node:assert"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const JS = path.join(__dirname, "../../app/js"), R = require(path.join(JS, "scan/read.js"));

function app(ua = "iPhone", points = 5, more = {}) {
  const el = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => "" : k === "querySelectorAll" ? () => [] : el, apply: () => el, set: () => true });
  const ctx = vm.createContext({ console, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: el, body: el, createElement: () => el }, navigator: { onLine: true, userAgent: ua, maxTouchPoints: points }, location: { hash: "", origin: "" },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, crypto: globalThis.crypto, setTimeout, clearTimeout, setInterval() {}, fetch: () => Promise.reject(new Error("no network in tests")), addEventListener() {}, scrollTo() {}, innerWidth: 390, scrollY: 0, ScanRead: R, ...more });
  ctx.window = ctx;
  for (const f of ["core", "scan_cam"]) vm.runInContext(fs.readFileSync(path.join(JS, f + ".js"), "utf8"), ctx, { filename: f + ".js" });
  return code => vm.runInContext(code, ctx);
}
test("Phones and tablets get the camera; computers and the installed apps don't", () => {
  const sees = (...a) => app(...a)("[WEBCAM, CANSCAN].join()");
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1", mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15";
  assert.equal(sees(iphone), "true,true"); assert.equal(sees(mac, 5), "true,true", "an iPad says it's a Mac, but has a touch screen"); assert.equal(sees("Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140 Mobile"), "true,true");
  assert.equal(sees(mac, 0), "false,false"); assert.equal(sees("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140", 10), "false,false", "a touch screen laptop");
  assert.equal(sees("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 0, { WINAPP: true }), "false,false");
});

const TAKER = `var card = (id, name) => ({ id, name: name || "Opt" }), at = (x = 0) => ({ x: [x, x + 1, x + 1, x], y: [0, 0, 1.4, 1.4] }), T = new CamTaker();
  var see = (id, sure = true, o = {}) => T.read({ name: "Opt", weak: false, pick: () => id && ({ card: card(id, o.name), sure }), ...o }, o.at || at()), none = p => T.read(null, p || null), ids = () => T.found.map(x => x.card.id + (x.sure ? "" : "?")).join();`;
const taker = () => { const run = app(); run(TAKER); return run; };
test("A card counts once its printing was read twice, and only once while it stays there", () => {
  const run = taker(); assert.equal(run("see('a')"), ""); assert.equal(run("see('a')"), "took");
  assert.equal(run("[see('a'), see('a'), see('b'), see('a')].join('')"), ""); assert.equal(run("ids()"), "a");
  assert.equal(run("[none(at()), none(at()), none(at()), see('a')].join('')"), "", "unreadable for a moment, but it hasn't moved"); assert.equal(run("ids()"), "a");
});
test("One stray wrong read is never taken", () => {
  const run = taker(); run("see('x', true, { name: 'Dread' }); see('a')"); assert.equal(run("ids()"), ""); assert.equal(run("see('a')"), "took"); assert.equal(run("ids()"), "a");
});
test("Small print that can't be read: taken by name, marked to check, and corrected if it's read later", () => {
  const run = taker(); assert.equal(run("[see('g', false), see('g', false)].join('')"), ""); assert.equal(run("see('g', false)"), "took"); assert.equal(run("ids()"), "g?");
  assert.equal(run("see('a')"), ""); assert.equal(run("see('a')"), "fixed"); assert.equal(run("ids()"), "a");
});
test("Shaky names need more reads", () => {
  const run = taker(); assert.equal(run("[1,2,3,4,5].map(() => see('g', false, { weak: true })).join('')"), ""); assert.equal(run("see('g', false, { weak: true })"), "took");
});
test("Nothing is taken while its printings are still being looked up", () => {
  const run = taker(); assert.equal(run("[1,2,3].map(() => see(null)).join('')"), ""); assert.equal(run("ids()"), "");
});
test("The same card shown again asks first; a different one is just taken", () => {
  const run = taker(); run("see('a'); see('a'); none(); none(); see('a')"); assert.equal(run("see('a')"), "again"); assert.equal(run("ids()"), "a");
  run("T.another()"); assert.equal(run("ids()"), "a,a"); assert.equal(run("see('a')"), "");
  run("see('b', true, { name: 'Shock' }); see('b', true, { name: 'Shock' })"); assert.equal(run("see('b', true, { name: 'Shock' }) || ids()"), "took"); assert.equal(run("ids()"), "a,a,b");
});
test("Undo takes off the last one, and doesn't scan it straight back", () => {
  const run = taker(); run("see('a'); see('a'); T.undo()"); assert.equal(run("ids()"), ""); assert.equal(run("[see('a'), see('a'), see('a')].join('')"), ""); assert.equal(run("ids()"), "");
  run("none(); none(); see('a')"); assert.equal(run("see('a')"), "took");
});
test("Unsure of the printing: an ordinary one is guessed, not The List or a Secret Lair", async () => {
  const run = app(); run(`var Cards = { printings: async () => ["PLST-CMR-1", "SLD-7", "CMR-197"].map(s => ({ id: s, name: "Opt", setCode: s.slice(0, s.indexOf("-")), number: s.slice(s.indexOf("-") + 1), finishes: ["nonfoil"] })) }`);
  const pick = "CamCards.pick({ name: 'Opt', small: ScanRead.smallPrint([]) })"; assert.equal(run(pick), null); await new Promise(ok => setTimeout(ok, 5)); assert.equal(run(`(r => r.card.id + r.sure)(${pick})`), "CMR-197false");
});

const p = (set, number, plain = true) => ({ set, number, plain }), armix = [p("plst", "BRC-103"), p("brc", "103"), p("cmr", "563", false), p("cmr", "108")], pick = (all, ...lines) => R.pickPrinting(all, R.smallPrint(lines));
test("Small print, the same rules as the Android app (CollectorLineTest.kt)", () => {
  assert.deepEqual(pick(armix, "both have partner.)", "3/2", "108/361 U", "CMR • EN DANIEL LJUNGGREN", "™ & © 2020 Wizards of the Coast"), [3, true]);
  assert.deepEqual(pick(armix, "3/2", "CMR • EN DANIEL LJUNGGREN"), [3, false]); assert.deepEqual(pick(armix, "108/361 U"), [3, true]);
  assert.deepEqual(pick(armix, "U 0563", "CMR • EN"), [2, true]); assert.deepEqual(pick(armix, "1O8/361 U", "CMREN"), [3, true]); assert.deepEqual(pick(armix, "BRC • EN"), [1, true]);
  assert.deepEqual(pick([p("mh3", "5"), p("one", "12")], "When one or more creatures"), [1, false]); assert.equal(pick([p("a25", "3"), p("ice", "12")], "12/12")[1], false); assert.deepEqual(pick([armix[2], armix[3]], ""), [1, false]);
  assert.deepEqual(pick([p("tdm", "12"), p("ltr", "9")], "C 0012", "TOM • EN"), [0, true], "one letter of the set misread");
});
test("Names: found through misread letters and extra marks, not in ordinary text", () => {
  const n = new R.Names(["Song of the Dryads", "Forest", "Dread", "Fire // Ice", "Æther Vial"], [{ alt: "The Barrow-Downs", name: "Bojuka Bog" }]), find = s => n.find([s])?.name;
  assert.equal(find("Song of the Dryads 2 @"), "Song of the Dryads"); assert.equal(find("Sonq of the Dryacls"), "Song of the Dryads"); assert.equal(find("Fire"), "Fire // Ice"); assert.equal(find("Aether Vial"), "Æther Vial");
  assert.deepEqual([n.find(["The Barrow-Downs"]).name, n.find(["The Barrow-Downs"]).alt], ["Bojuka Bog", "The Barrow-Downs"]);
  assert.equal(find("Search your library for a Forest card"), undefined); assert.equal(find("xq"), undefined);
});
/** A made-up picture: a dark card with a light text box on a lighter table; q: its corners, or null for no card. */
function picture(q, w = 300, h = 400) {
  const px = new Uint8ClampedArray(w * h * 4); let seed = 7; const noise = () => (seed = seed * 16807 % 2147483647) % 9;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const inside = q && [0, 1, 2, 3].every(i => { const j = (i + 1) % 4; return (q.x[j] - q.x[i]) * (y - q.y[i]) - (q.y[j] - q.y[i]) * (x - q.x[i]) >= 0; }), c = (inside ? 25 : 170) + noise(), o = (y * w + x) * 4;
    px[o] = px[o + 1] = px[o + 2] = c; px[o + 3] = 255;
  }
  return R.planes(px, w, h, 1);
}
test("The outline sits on the card's edges, tilted too; an empty table has none", () => {
  for (const deg of [0, 8]) {
    const a = deg * Math.PI / 180, W = 180, H = W * 88 / 63, q = { x: [], y: [] };
    for (const [u, v] of [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]]) { q.x.push(150 + u * Math.cos(a) - v * Math.sin(a)); q.y.push(200 + u * Math.sin(a) + v * Math.cos(a)); }
    const pic = picture(q), hit = R.findCard(pic); assert.ok(hit, deg + "°: found"); const k = 300 / pic.w, got = R.scaled(hit.quad, k, k);
    assert.ok(Math.min(R.farthest(got, q), R.farthest(R.turned(got), q)) < 6, deg + "°: within 6 of 300 pixels");
  }
  assert.equal(R.findCard(picture(null)), null);
});
test("The site's build carries the files the camera loads by itself", () => {
  const read = f => fs.readFileSync(path.join(__dirname, "../../app", f), "utf8"), need = ["js/scan/read.js", "js/scan/worker.js"];
  assert.match(read("js/scan_cam.js"), /new Worker\("js\/scan\/worker\.js"/); assert.match(read("js/scan_cam.js"), /"js\/scan\/read\.js"/); assert.match(read("build.mjs"), /readdir\(join\(SRC, "js\/scan"\)\)/);
  for (const f of [...need, "vendor/ocr/lib.js"]) assert.ok(read(f)); assert.deepEqual(fs.readdirSync(path.join(JS, "scan")).sort(), ["read.js", "worker.js"]);
});

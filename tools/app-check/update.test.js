// The phone app offers its own update, on any page, and goes on after Android's "allow installs" screen.
// Run: node --test tools/app-check/update.test.js
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "../../app/js/update.js"), "utf8");
function phone({ page = "decks", latest = 48, mine = 47, life = false } = {}) {
  const w = { said: [], asked: 0, installs: 0, on: {}, console, setTimeout, route: { v: page }, PHONE: true, esc: s => s, icon: () => "", redraw() {}, m: {},
    document: { hidden: false, addEventListener(e, f) { w.on[e] = f; } }, $: s => s === ".life" && life ? {} : null,
    localStorage: { getItem: k => w.m[k] ?? null, setItem(k, v) { w.m[k] = String(v); } },
    toast: t => { w.said.push(t); w.button = null; }, toastAct: (t, l, fn) => { w.said.push(t); w.button = fn; w.label = l; },
    NativeBridge: { versionCode: () => String(mine), installUpdate() { w.installs++; } },
    fetch: async () => { w.asked++; return { ok: true, json: async () => ({ body: `(build 1.0.${latest}, versionCode: ${latest})` }) }; } };
  vm.createContext(w); vm.runInContext(src + ";globalThis.UPD=UPD", w);
  w.back = async () => { w.on.visibilitychange(); await new Promise(ok => setTimeout(ok, 5)); };
  return w;
}
test("a new build is offered on any page, once, with a button that starts it", async () => {
  const w = phone(); await w.checkAppUpdate(); assert.match(w.said[0], /build 48 \(you have 47\)/); assert.strictEqual(w.label, "Update");
  await w.back(); assert.strictEqual(w.said.length, 1); assert.strictEqual(w.asked, 1);
  w.button(); assert.strictEqual(w.installs, 1); w.installAppUpdate(); assert.strictEqual(w.installs, 1);      // a second tap does nothing
  w.onUpdateEvent({ state: "downloading", got: 5, total: 10 }); assert.match(w.said.at(-1), /50%/);
});
test("Home has the card, a game isn't interrupted, and the newest build isn't offered", async () => {
  for (const o of [{ page: "home" }, { life: true }, { mine: 48 }]) { const w = phone(o); await w.checkAppUpdate(); assert.strictEqual(w.said.length, 0); assert.strictEqual(!!w.updateCard(), o.mine !== 48); }
});
test("an app left open looks again when you come back to it", async () => {
  const w = phone({ mine: 48 }); await w.checkAppUpdate(); w.m.updChecked = String(Date.now() - 31 * 60e3); await w.back(); assert.strictEqual(w.asked, 2);
});
test("back from allowing installs, one tap goes on", async () => {
  const w = phone(); await w.checkAppUpdate(); w.button(); w.onUpdateEvent({ state: "permission" }); await w.back();
  assert.strictEqual(w.label, "Continue"); w.button(); assert.strictEqual(w.installs, 2);
  w.onUpdateEvent({ state: "error", error: "x" }); w.installAppUpdate(); assert.strictEqual(w.installs, 3);      // a failed one can be tried again
});

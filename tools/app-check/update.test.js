// The phone app offers its own update in a big box: Update, or Not now, which says where it lives in Settings.
// Run: node --test tools/app-check/update.test.js
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "../../app/js/update.js"), "utf8");
function phone({ page = "decks", latest = 48, mine = 47, open = "" } = {}) {
  const w = { said: [], asked: 0, installs: 0, on: {}, box: null, console, setTimeout: f => { w.later = f; }, clearTimeout() {}, route: { v: page }, PHONE: true, esc: s => s, icon: () => "", redraw() {}, m: {}, open,
    go(v) { w.route.v = v; }, lsGet: (k, d) => w.m[k] || d, toast: t => w.said.push(t),
    document: { hidden: false, addEventListener(e, f) { w.on[e] = f; }, body: { appendChild(d) { w.box = d; } }, createElement: () => ({ innerHTML: "", addEventListener(e, f) { this.tap = f; }, remove() { w.box = null; } }) },
    $: s => s === "#updbox" ? w.box : s.startsWith("#updbox ") ? (w.box?.innerHTML.includes('data-u="later"') ? {} : null) : s === "#updbar" ? (w.box?.innerHTML.includes("updbar") ? { style: {} } : null) : s === "#updsay" ? (w.box ? { set textContent(t) { w.live = t; } } : null) : s === w.open ? {} : null,
    localStorage: { getItem: k => w.m[k] ?? null, setItem(k, v) { w.m[k] = String(v); } },
    NativeBridge: { versionCode: () => String(mine), installUpdate() { w.installs++; } },
    fetch: async () => { w.asked++; return { ok: true, json: async () => ({ body: `(build 1.0.${latest}, versionCode: ${latest})` }) }; } };
  vm.createContext(w); vm.runInContext(src + ";globalThis.UPD=UPD", w);
  w.tap = u => { assert(w.box.innerHTML.includes(`data-u="${u}"`), u); w.box.tap({ target: { closest: () => ({ dataset: { u } }) } }); };
  w.back = async () => { w.on.visibilitychange(); await new Promise(ok => setTimeout(ok, 5)); };
  return w;
}
test("a new build pops up on any page, and Update downloads it once", async () => {
  for (const page of ["home", "decks"]) {
    const w = phone({ page }); await w.checkAppUpdate(); assert.match(w.box.innerHTML, /Update available.*build 48 \(you have 47\)/s);
    w.tap("go"); assert.strictEqual(w.installs, 1); w.installAppUpdate(); assert.strictEqual(w.installs, 1);      // a second tap does nothing
    w.onUpdateEvent({ state: "downloading", got: 5, total: 10 }); assert.match(w.live, /50%/);
    w.onUpdateEvent({ state: "installing" }); assert.match(w.box.innerHTML, /Tap Update on Android's screen/);
  }
});
test("Not now says where it is in Settings, and that build stays quiet", async () => {
  const w = phone({ page: "home" }); await w.checkAppUpdate(); w.tap("later"); assert.match(w.box.innerHTML, /Settings .*App updates/); assert.strictEqual(w.updateCard(true), "");
  w.tap("show"); assert.strictEqual(w.box, null); assert.strictEqual(w.route.v, "settings"); assert.match(w.updateCard(), /installAppUpdate/);
  await w.back(); assert.strictEqual(w.box, null);
  w.m.updSkip = "46"; await w.back(); assert(w.box);                                                             // an older one was turned down: this one is new
  w.updBack(); assert.match(w.box.innerHTML, /Update available/); w.tap("later"); w.updBack(); assert.strictEqual(w.box, null);   // the phone's back button only closes the note
});
test("it waits for a game or an open box, and says nothing when the app is up to date", async () => {
  for (const open of [".life", "#sheet", ".peek"]) { const w = phone({ open }); await w.checkAppUpdate(); assert.strictEqual(w.box, null); w.open = ""; w.later(); assert(w.box); }
  const w = phone({ mine: 48 }); await w.checkAppUpdate(); assert.strictEqual(w.box, null); await w.checkAppUpdate(true); assert.match(w.said.at(-1), /up to date/);
  w.m.updChecked = String(Date.now() - 31 * 60e3); await w.back(); assert.strictEqual(w.asked, 3);               // left open: looks again
});
test("after Android's switch, or a failed download, one tap goes on", async () => {
  const w = phone(); await w.checkAppUpdate(); w.tap("go"); w.onUpdateEvent({ state: "permission" }); await w.back();
  assert.match(w.box.innerHTML, /Allow from this source/); w.tap("go"); assert.strictEqual(w.installs, 2);
  w.onUpdateEvent({ state: "error", error: "no signal" }); assert.match(w.box.innerHTML, /no signal/); w.tap("go"); assert.strictEqual(w.installs, 3);
});

// The bottom menu: a page that can't be drawn still answers the tap, and each button lights up its own page.
// Run: node --test tools/app-check/nav.test.js
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const app = path.join(__dirname, "../../app"), ui = fs.readFileSync(path.join(app, "js/ui.js"), "utf8");
const cut = (a, b) => { const i = ui.indexOf(a), j = ui.indexOf(b, i); assert(i >= 0 && j > i, a); return ui.slice(i, j); };
function load(phone = false) {
  const body = { innerHTML: "" }, ctx = { console: { error() {}, warn() {} }, document: { body, activeElement: null }, window: { scrollTo() {} }, location: { hash: "", reload() { ctx.reloads++; } },
    sessionStorage: { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = String(v); } }, fetch: async () => ({ ok: true }),
    Sync: { user: { id: "u" } }, Store: { ver: 0 }, scanKeep() {}, PHONE: phone, WEBCAM: false, CANSCAN: phone, WINAPP: false, icon: () => "", esc: s => s, $: () => null, closeViewer() {}, reloads: 0 };
  vm.createContext(ctx);
  vm.runInContext(cut("const V = {};", "// phone status bar") + ";globalThis.V=V;globalThis.lit=()=>/class=\"on\" onclick=\"go\\('(\\w+)'/.exec(document.body.innerHTML)?.[1];", ctx);
  for (const v of ["home", "search", "collection", "decks", "import", "settings", "scan", "extras", "friends", "flib"]) ctx.V[v] = () => "page " + v;
  return ctx;
}
test("each bottom button lights up its own page", () => {
  const w = load(); for (const v of ["home", "search", "collection", "decks", "import", "friends", "settings"]) { w.go(v); assert.strictEqual(w.lit(), v); }
  w.go("extras"); assert.strictEqual(w.lit(), "collection"); w.go("flib", "x"); assert.strictEqual(w.lit(), "friends");
  const p = load(true); p.go("settings"); assert.strictEqual(p.lit(), "home"); p.go("import"); assert.strictEqual(p.lit(), "collection");   // no buttons of their own in the phone app
});
test("a page missing a script says so and restarts once, instead of ignoring the tap", async () => {
  const w = load(); vm.runInContext("V.home = () => badgeHomeNotLoaded()", w);
  w.go("decks"); w.go("home"); assert.match(w.document.body.innerHTML, /didn't load right/); assert.strictEqual(w.lit(), "home");
  await new Promise(ok => setTimeout(ok, 20)); assert.strictEqual(w.reloads, 1);
  w.go("home"); await new Promise(ok => setTimeout(ok, 20)); assert.strictEqual(w.reloads, 1);
});
test("index.html loads every script in app/js", () => {
  const html = fs.readFileSync(path.join(app, "index.html"), "utf8");
  for (const f of fs.readdirSync(path.join(app, "js")).filter(f => f.endsWith(".js") && f !== "webcat_worker.js")) assert(html.includes(`src="js/${f}"`), f);
});
test("the update banner stays when the page is drawn again or changes", () => {
  const w = load(true), box = { banner: true }; let on = [box];
  const own = Object.getOwnPropertyDescriptor(w.document.body, "innerHTML"); let html = own.value;
  Object.defineProperty(w.document.body, "innerHTML", { get: () => html, set(h) { html = h; on = []; } });       // like a real page: new contents wipe what was there
  w.document.body.appendChild = d => on.push(d); w.$ = s => s === "#updbox" ? on.find(x => x.banner) : null;
  for (const f of [() => w.go("home"), () => w.redraw(), () => w.go("decks")]) { f(); assert(on.includes(box)); }
});

// Every button that's only an icon needs a title (or aria-label): it's what the hover label shows (app/js/tips.js).
// Run: node --test tools/app-check/labels.test.js
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "../.."), dirs = ["app/js", "machine/sorter/ui"];

test("icon-only buttons say what they do", () => {
  const bad = [];
  for (const dir of dirs) for (const f of fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith(".js"))) {
    const s = fs.readFileSync(path.join(root, dir, f), "utf8");
    for (const m of s.matchAll(/<button\b((?:(?!<\/button>)[^])*?)>\s*\$\{icon\([^{}]*\)\}\s*<\/button>/g))
      if (!/">\$\{icon/.test(m[1]) && !/title=|aria-label=/.test(m[1])) bad.push(`${dir}/${f}:${s.slice(0, m.index).split("\n").length}: ${m[1].trim().slice(0, 90)}`);
  }
  assert.deepStrictEqual(bad, []);
});

test("the web app and the sorter use the same hover label file", () => {
  const [a, b] = dirs.map(d => fs.readFileSync(path.join(root, d, "tips.js"), "utf8")); assert.strictEqual(a, b);
});

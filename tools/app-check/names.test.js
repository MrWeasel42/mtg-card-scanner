/* The site is built into one script (app/build.mjs), so the files share their top-level names. Two files using the same one stop the whole app.
   node --test tools/app-check/names.test.js */
"use strict";
const test = require("node:test"), vm = require("node:vm"), fs = require("node:fs"), path = require("node:path"), APP = path.join(__dirname, "../../app");
test("no two scripts use the same top-level name", () => {
  const files = [...fs.readFileSync(path.join(APP, "index.html"), "utf8").matchAll(/<script src="([^"]+)">/g)].map(m => m[1]).filter(f => !f.includes("vendor/"));
  new vm.Script(files.map(f => fs.readFileSync(path.join(APP, f), "utf8")).join(";\n"));
});

/* What Vercel runs on a deploy: the site in dist/, with the scripts of index.html in one minified file and the styles
   minified. Everything else is copied as it is. The files here stay the source: the tests, the phone app's offline copy
   and a plain `python3 -m http.server` use them directly.
   Scripts share their top-level names (and the pages' onclick="…" use them), so those names are never shortened. */
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { transform } from "esbuild";

const SRC = import.meta.dirname, OUT = join(SRC, "dist"), read = f => readFile(join(SRC, f), "utf8");
const SKIP = new Set(["dist", "node_modules", "api", "js", "build.mjs", "webdb.mjs", "package.json", "package-lock.json", "vercel.json", ".vercel"]);
await rm(OUT, { recursive: true, force: true }); await mkdir(join(OUT, "js"), { recursive: true });
for (const f of await readdir(SRC)) if (!SKIP.has(f)) await cp(join(SRC, f), join(OUT, f), { recursive: true });

let html = await read("index.html");
const tag = /<script src="([^"]+)"><\/script>\n/g, files = [...html.matchAll(tag)].map(m => m[1]);
if (files.length < 20 || files.at(-1) !== "js/main.js") throw new Error("index.html's scripts aren't where they were: " + files.join());
// One script would stop at the first error, so each file has to be fine on its own first (transform checks its syntax)
const parts = await Promise.all(files.map(async f => (await transform(await read(f), { loader: "js", minify: true, target: "es2022", sourcefile: f, legalComments: "inline" })).code));
await writeFile(join(OUT, "js/app.js"), parts.join(";\n"));
// Loaded only when someone opens the camera, by these paths (scan_cam.js and scan/worker.js)
await mkdir(join(OUT, "js/scan"));
for (const f of await readdir(join(SRC, "js/scan"))) await writeFile(join(OUT, "js/scan", f), (await transform(await read(join("js/scan", f)), { loader: "js", minify: true, target: "es2022", sourcefile: f, legalComments: "inline" })).code);
await writeFile(join(OUT, "js/webcat_worker.js"), (await transform(await read("js/webcat_worker.js"), { loader: "js", minify: true, target: "es2022" })).code);      // webcat.js starts it by this path
let first = true; html = html.replace(tag, () => first ? (first = false, '<script src="js/app.js"></script>\n') : "");
await writeFile(join(OUT, "index.html"), html);
for (const f of [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(m => m[1])) await writeFile(join(OUT, f), (await transform(await read(f), { loader: "css", minify: true, legalComments: "inline" })).code);
// The card database the site's searches run on (webdb.mjs). Without it the site asks Scryfall, so a failure here must not stop a deploy.
try {
  const from = "https://github.com/MrWeasel42/mtg-card-scanner/releases/download/catalog-latest/", get = async f => { const r = await fetch(from + f, { signal: AbortSignal.timeout(90e3) }); if (!r.ok) throw new Error(`${f}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
  const { WEBDB, makeWebDb } = await import("./webdb.mjs"), lib = join(SRC, "node_modules/sql.js/dist"), SQL = await (await import("sql.js")).default();
  const info = JSON.parse(await get("manifest.json")), raw = gunzipSync(await get("catalog.sqlite.gz"));
  if (createHash("sha256").update(raw).digest("hex") !== info.files["catalog.sqlite"].sha256) throw new Error("the card database isn't the one its manifest names");      // being replaced right now
  const { bytes, n } = makeWebDb(SQL, new SQL.Database(raw)); if (n < 9e4) throw new Error(`only ${n} cards`);
  const packed = gzipSync(bytes, { level: 9 }), file = `webdb-${info.catalog_version}-${WEBDB}.bin`;
  await mkdir(join(OUT, "vendor/sqlite"), { recursive: true });
  for (const f of ["sql-wasm-browser.js", "sql-wasm-browser.wasm"]) await cp(join(lib, f), join(OUT, "vendor/sqlite", f));
  await cp(join(lib, "../LICENSE"), join(OUT, "vendor/sqlite/LICENSE"));
  await writeFile(join(OUT, "data", file), packed); await writeFile(join(OUT, "data/webdb.json"), JSON.stringify({ file, size: packed.length }));
  console.log(`Card database: ${n} printings, ${(packed.length / 1e6).toFixed(1)} MB`);
} catch (e) { console.warn("No card database in this deploy, searches go to Scryfall:", e); }
console.log(`${files.length} scripts in one: ${Math.round(parts.join().length / 1024)} KB`);

/* What Vercel runs on a deploy: the site in dist/, with the scripts of index.html in one minified file and the styles
   minified. Everything else is copied as it is. The files here stay the source: the tests, the phone app's offline copy
   and a plain `python3 -m http.server` use them directly.
   Scripts share their top-level names (and the pages' onclick="…" use them), so those names are never shortened. */
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { transform } from "esbuild";

const SRC = import.meta.dirname, OUT = join(SRC, "dist"), read = f => readFile(join(SRC, f), "utf8");
const SKIP = new Set(["dist", "node_modules", "api", "js", "build.mjs", "package.json", "package-lock.json", "vercel.json", ".vercel"]);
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
let first = true; html = html.replace(tag, () => first ? (first = false, '<script src="js/app.js"></script>\n') : "");
await writeFile(join(OUT, "index.html"), html);
for (const f of [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(m => m[1])) await writeFile(join(OUT, f), (await transform(await read(f), { loader: "css", minify: true, legalComments: "inline" })).code);
console.log(`${files.length} scripts in one: ${Math.round(parts.join().length / 1024)} KB`);

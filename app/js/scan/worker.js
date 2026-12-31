/* The two helpers of the browser scanner (scan_cam.js), off the page so the camera picture stays smooth: one finds the
   card's edges in small pictures, many a second; the other reads the text (Tesseract, vendor/ocr) from a sharp one. */
import "./read.js";
const R = globalThis.ScanRead, tracker = new R.Tracker();
console.warn = console.error = console.log = () => {};          // the text reader reports every picture there; real errors go back to the page
let eng = null, names = null; const how = {};
const lines = im => { eng.loadImage(new ImageData(im.data, im.width, im.height)); const t = eng.getText(); eng.clearImage(); return t.split("\n").map(s => s.trim()).filter(Boolean); };
const file = async p => { const r = await fetch(new URL("../../vendor/ocr/" + p, import.meta.url)); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.arrayBuffer(); };
const jobs = {
  /** Where the card is, in fractions of the picture: the steadied outline to show, and this picture's own (seen, inner) to read from. */
  find({ px, w, h }) {
    const pic = R.planes(new Uint8ClampedArray(px), w, h, 2), hit = R.findCard(pic, tracker.quad), q = tracker.update(hit?.quad || null), of = v => v && R.scaled(v, 1 / pic.w, 1 / pic.h);
    let seen = hit?.quad || null, inner = hit?.inner || null;
    if (seen && q && R.farthest(R.turned(seen), q) < R.farthest(seen, q)) { seen = R.turned(seen); inner = inner && R.turned(inner); }
    if (seen && q && R.farthest(seen, q) > 0.12 * R.qW(q)) seen = null;        // they disagree, one is wrong: don't read this one
    return { quad: of(q), seen: of(seen), inner: of(inner) };
  },
  async open({ list, alts }) {
    const { createOCREngine, supportsFastBuild } = await import("../../vendor/ocr/lib.js");
    const [wasmBinary, model] = await Promise.all([file(supportsFastBuild() ? "tesseract-core.wasm" : "tesseract-core-fallback.wasm"), file("eng-small.traineddata")]);
    eng = await createOCREngine({ wasmBinary }); eng.loadModel(model); names = new R.Names(list, alts); return true;
  },
  read({ px, w, h, quads }) { const r = R.readCard({ data: new Uint8ClampedArray(px), w, h }, quads, lines, names, how); if (r) r.quad = null; return r; },
};
onmessage = async e => { const { id, job, ...a } = e.data; try { postMessage({ id, ok: await jobs[job](a) }); } catch (x) { postMessage({ id, error: String(x?.message || x) }); } };

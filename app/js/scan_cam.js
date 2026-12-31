/* The camera scanner for phones and tablets that use the web app in a browser: iPhones and iPads, and Android phones
   without the app (the app has its own, ScanActivity.kt; the rules for taking a card are the same, keep them alike).
   Point it at a card, the outline finds its edges, it reads the name and the small print, beeps, and you lay down the next
   one. Done hands the cards to the scan page. The reading happens on the phone (scan/worker.js); only the card's
   printings are looked up. The text reader (about 1 MB) is loaded the first time someone scans. */
"use strict";

/** Which card is under the camera, and when it counts. The same card again only counts when the person says so. */
class CamTaker {
  constructor(finishFor = () => "nonfoil") { this.finishFor = finishFor; this.found = []; this.cand = null; this.held = null; this.heldAt = null; this.gone = 0; this.again = null; this.fix = null; }
  /** One read. r: { name, weak, pick } or null. pick(): the printing by everything read so far ({ card, sure }), or null while
      its printings are still being looked up; place: the outline, { x, y } in fractions. Returns "took", "again", "fixed" or "". */
  read(r, place) {
    if (this.held != null) {                          // waiting for the last card to leave
      const was = this.heldAt;
      if (r && r.name === this.held) {
        this.gone = 0; this.heldAt = place; const x = this.found.at(-1), p = !this.again && x && x.card.name === r.name && !x.sure && r.pick();
        if (p?.sure) { if (this.fix === p.card.id) { x.card = p.card; x.sure = true; if (!x.picked) x.finish = this.finishFor(p.card); return "fixed"; } this.fix = p.card.id; }
        return "";
      }
      // an outline that hasn't moved is still the same card, just not readable right now
      if (!r && place && was && CamTaker.moved(place, was) < 0.15) return "";
      if (++this.gone < 2) return "";
      const had = this.again; this.free(); if (!r) return had ? "gone" : "";
    }
    if (!r) { if (this.cand && ++this.cand.missed > 2) this.cand = null; return ""; }
    if (this.cand?.name !== r.name) this.cand = { name: r.name, tries: 0, ids: new Map(), missed: 0 };
    const c = this.cand; c.tries++; c.missed = 0;
    const p = r.pick(); if (!p) return "";                       // still looking up its printings
    if (p.sure) c.ids.set(p.card.id, (c.ids.get(p.card.id) || 0) + 1);
    // the same printing read twice; or, if the small print can't be read, the name a few times
    const same = p.sure && c.ids.get(p.card.id) >= (r.weak ? 3 : 2);
    if (!same && c.tries < (r.weak ? 6 : 3)) return "";
    this.cand = null; this.held = r.name; this.heldAt = place; this.gone = 0; this.fix = null;
    const x = this.found.at(-1);
    if (x && x.card.name === r.name && (x.card.id === p.card.id || !p.sure || !x.sure)) { this.again = p.sure ? p : { card: x.card, sure: x.sure }; return "again"; }
    this.take(p); return "took";
  }
  static moved(a, b) { const w = Math.hypot(b.x[1] - b.x[0], b.y[1] - b.y[0]) || 1; return Math.max(...[0, 1, 2, 3].map(i => Math.hypot(a.x[i] - b.x[i], a.y[i] - b.y[i]))) / w; }
  free() { this.held = null; this.gone = 0; this.cand = null; this.again = null; this.fix = null; }
  take(p) { this.found.push({ card: p.card, sure: p.sure, finish: this.finishFor(p.card), ...this.extra?.(p.card) }); this.again = null; }
  /** One more of the last card, because the person asked for it. */
  another() { const x = this.again || this.found.at(-1); if (x) this.take({ card: x.card, sure: x.sure }); return !!x; }
  undo() { const x = this.found.pop(); if (x) { this.again = null; this.cand = null; this.held = x.card.name; this.gone = 0; this.fix = null; } return x; }      // it's still under the camera: don't take it straight back
}

/** The printing of a card by its small print: looks its printings up once, and remembers them while scanning. */
const CamCards = {
  prints: new Map(), codes: new Map(), errors: 0,
  look(map, key, ask) {
    let e = map.get(key); if (e && (e.done || Date.now() < e.next)) return e.got;
    if (!e) map.set(key, e = { got: null, done: false, next: 0 });
    e.next = Infinity;
    ask().then(v => { e.got = v; e.done = true; this.errors = 0; }, () => { e.next = Date.now() + 2500; this.errors++; });
    return e.got;
  },
  /** By name, or by a set and number alone. Null while it's being looked up. */
  pick(r) {
    if (r.id) { const c = this.look(this.codes, r.id, () => Cards.get(r.id)); return c ? { card: c, sure: true } : null; }
    const s = r.small, [set, num] = [s.sets[0], s.whole[0]];
    const ps = this.look(this.prints, r.name, async () => { const ps = await Cards.printings(r.name); if (!ps?.length) throw new Error("no answer"); return ps; }); if (!ps) return null;
    const [i, sure] = ScanRead.pickPrinting(ps.map(c => ({ set: c.setCode, number: c.number, plain: !c.promo && c.finishes.includes("nonfoil") && !/^(PLST|MB[12]|SLD)$/i.test(c.setCode) })), s);
    if (!sure && set && num && ps.length >= 175) {      // a basic land: more printings than one page of them
      const c = this.code(set, num); if (c === null) return null; if (c && c.name === r.name) return { card: c, sure: true };
    }
    return { card: ps[i], sure };
  },
  /** The card with that number in that set; false if there is none, null while it's being looked up. */
  code(set, num) { return this.look(this.codes, set + "/" + num, async () => await Cards.printingAt(set, num) || false); },
};

const CAMV = { on: false };
/** Opens the camera over the page. o: the scan page's settings (scanSettingsOut); done(cards, settings). */
async function camOpen(o, done) {
  if (CAMV.on) return;
  const v = CAMV; Object.assign(v, { on: true, o, done, busy: 0, blank: 0, tried: 0, miss: null, reading: false, stream: null, light: false, error: "", zoom: +(camKeep("camZoom") || (/iPhone|iPod/.test(navigator.userAgent) ? 2 : 1)) });
  const finishFor = c => { const f = c.finishes || []; return o.finish !== "nonfoil" && f.includes(o.finish) ? o.finish : o.preferFoil && f.includes("foil") ? "foil" : !f.length ? o.finish : f.includes("nonfoil") ? "nonfoil" : f[0]; };
  v.taker = new CamTaker(finishFor);
  v.taker.extra = c => ({ condition: o.condition, lang: o.lang, picked: o.finish !== "nonfoil" && finishFor(c) === o.finish });
  const el = v.el = document.createElement("div"); el.className = "cam"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Scan cards");
  const choice = (k, label, xs) => `<label class="cchip">${esc((xs.find(x => x[0] === o[k]) || xs[0])[1])} ▾<select data-k="${k}" aria-label="${label}">${xs.map(([a, b]) => `<option value="${esc(a)}" ${a === o[k] ? "selected" : ""}>${esc(k === "condition" ? a : b)}</option>`).join("")}</select></label>`;
  const flip = (k, label) => `<button class="cchip ${o[k] ? "on" : ""}" data-t="${k}" aria-pressed="${!!o[k]}">${label}</button>`;
  el.innerHTML = `<div class="cstage"><video playsinline muted autoplay></video><canvas></canvas>
      <div class="ctop"><b class="ccount"></b><button class="cbtn" data-a="zoom" title="Zoom: 2× lets you hold the phone further away, where it can focus"></button><button class="cbtn" data-a="light" title="Light on or off" hidden>${icon("flash")}</button></div>
      <div class="cwait"><span class="spinner"></span><p></p></div></div>
    <div class="cstrip">${choice("finish", "Finish of the cards you scan next", o.finishes)}${choice("condition", "Condition of the cards you scan next", o.conditions)}${choice("lang", "Language of the cards you scan next", o.langs)}${flip("preferFoil", "Prefer foil")}${flip("showValue", "Show total")}${flip("ignoreLow", "Ignore under $1")}</div>
    <div class="cfoot"><div class="clast" aria-live="polite">Point the camera at a card</div><div class="chint"></div><div class="row"><button class="btn tonal" data-a="undo">Undo</button><button class="btn tonal" data-a="more" disabled>${icon("add", "s")} Another copy</button><button class="btn primary" data-a="done">Done</button></div><div class="cnote">Card pictures are saved to improve the scanner</div></div>`;
  document.documentElement.append(el);                   // beside the page, which redraws itself while syncing
  v.video = el.querySelector("video"); v.lines = el.querySelector("canvas");
  el.addEventListener("click", e => { const a = e.target.closest("[data-a]")?.dataset.a, t = e.target.closest("[data-t]");
    if (t) { const k = t.dataset.t; o[k] = !o[k]; t.classList.toggle("on", o[k]); t.setAttribute("aria-pressed", o[k]); camShow(); }
    else if (a === "done") camClose(); else if (a === "undo") camUndo(); else if (a === "more") camMore(); else if (a === "light") camLight(!v.light); else if (a === "zoom") camZoom(v.zoom === 2 ? 1 : 2); else if (a === "retry") camStart();
    else if (e.target.closest(".cstage") && v.taker.held != null) camMore(); });
  el.addEventListener("change", e => { const k = e.target.dataset.k; if (!k) return; o[k] = e.target.value; const xs = o[{ finish: "finishes", condition: "conditions", lang: "langs" }[k]]; e.target.parentNode.firstChild.data = `${xs.find(x => x[0] === o[k])[1]} ▾`; e.target.parentNode.classList.toggle("on", o[k] !== xs[0][0]); });
  for (const s of el.querySelectorAll("select")) s.parentNode.classList.toggle("on", s.selectedIndex > 0);
  try { v.sound = new (window.AudioContext || window.webkitAudioContext)(); v.sound.resume?.(); } catch { v.sound = null; }     // has to start from the tap
  addEventListener("hashchange", camClose); document.addEventListener("visibilitychange", camBack);
  camShow(); await camStart();
}
const camKeep = (k, x) => { try { return x === undefined ? localStorage.getItem(k) : localStorage.setItem(k, x); } catch { return null; } };
const camWait = t => { const w = CAMV.el?.querySelector(".cwait"); if (w) { w.hidden = !t; w.querySelector("p").innerHTML = t || ""; w.querySelector(".spinner").hidden = /<button/.test(t || ""); } };
const camSay = (a, b) => { CAMV.el.querySelector(".clast").textContent = a; CAMV.el.querySelector(".chint").textContent = b || ""; };
const CAM_AGAIN = `<br><button class="btn primary" data-a="retry" style="margin-top:14px">Try again</button>`;

async function camStart() {
  const v = CAMV; v.error = "";
  if (!navigator.mediaDevices?.getUserMedia) return camWait(`This browser can't use the camera here. Open the site in ${/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) ? "Safari" : "Chrome"} and scan from there.${CAM_AGAIN}`);
  camWait("Starting the camera…");
  try { await camStream(); } catch (e) {
    if (!v.on) return;
    return camWait((e?.name === "NotAllowedError" ? (/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) ? "Scanning needs the camera. Tap Try again and choose Allow. If it doesn't ask, go to the iPhone's Settings → Apps → Safari → Camera and pick Ask or Allow."
      : "Scanning needs the camera. Allow it for this site in the browser's settings, then try again.") : e?.name === "NotFoundError" ? "No camera found on this device." : "The camera didn't start. Close other apps that use it, then try again.") + CAM_AGAIN);
  }
  if (!v.on) return camStop();
  try { await camHelpers(); } catch (e) { console.warn("scanner", e); if (v.on) camWait(`Couldn't load the card reader. Check your signal.${CAM_AGAIN}`); return; }
  if (!v.on) return; camWait(""); if (!v.ticking) { v.ticking = true; camTick(); }
}
async function camStream() {
  const v = CAMV; camStop();
  v.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
  if (!v.on) return camStop();
  v.video.srcObject = v.stream; await v.video.play().catch(() => {});
  const t = v.stream.getVideoTracks()[0], can = t.getCapabilities?.() || {};
  v.canZoom = (can.zoom?.max || 1) >= 2 ? can.zoom : null;
  v.el.querySelector("[data-a=light]").hidden = !can.torch; v.light = false;
  try { v.awake = await navigator.wakeLock?.request("screen"); } catch { /* the screen may dim */ }
  await camZoom(v.zoom);
}
/** 2×: iPhones can't focus closer than about 8 inches (20 cm), where a card is small. By the camera itself if it can, else by using the middle of the picture. */
async function camZoom(z) {
  const v = CAMV, t = v.stream?.getVideoTracks()[0]; v.zoom = z; camKeep("camZoom", z); v.crop = z;
  v.el.querySelector("[data-a=zoom]").textContent = z + "×";
  if (t && v.canZoom) try { await t.applyConstraints({ advanced: [{ zoom: Math.max(z, v.canZoom.min || 1) }] }); v.crop = 1; } catch { /* by cropping, then */ }
  if (t && v.crop > 1) await t.applyConstraints({ width: { ideal: 3840 }, height: { ideal: 2160 }, facingMode: { ideal: "environment" } }).catch(() => {});
  v.video.style.transform = v.crop > 1 ? `scale(${v.crop})` : "";
}
async function camLight(on) { const v = CAMV; try { await v.stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }); v.light = on; v.el.querySelector("[data-a=light]").classList.toggle("on", on); } catch { camSay(v.el.querySelector(".clast").textContent, "The light isn't available."); } }
function camStop() { const v = CAMV; for (const t of v.stream?.getTracks() || []) t.stop(); v.stream = null; v.awake?.release?.().catch(() => {}); v.awake = null; }
/** Back from another app: phones stop the camera meanwhile. */
function camBack() { const v = CAMV; if (!v.on || document.hidden || !v.ticking) return; const t = v.stream?.getVideoTracks()[0]; if (!t || t.readyState !== "live" || t.muted) camStart(); else { v.video.play().catch(() => {}); navigator.wakeLock?.request("screen").then(w => { v.awake = w; }, () => {}); } }

/** The two helpers, kept for the next time the camera is opened. */
async function camHelpers() {
  const v = CAMV; if (v.ready) return v.ready;
  camWait("Getting the card reader ready…<br><small>About 1 MB, the first time only.</small>");
  const helper = () => { const w = new Worker("js/scan/worker.js", { type: "module" }), wait = new Map(); let n = 0;
    w.onmessage = e => { const p = wait.get(e.data.id); wait.delete(e.data.id); e.data.error ? p.no(new Error(e.data.error)) : p.ok(e.data.ok); };
    w.onerror = e => { for (const p of wait.values()) p.no(new Error(e.message || "helper failed")); wait.clear(); };
    return { end: () => w.terminate(), ask: (job, a = {}, give = []) => new Promise((ok, no) => { wait.set(++n, { ok, no }); w.postMessage({ id: n, job, ...a }, give); }) }; };
  v.ready = (async () => {
    if (!window.ScanRead) await new Promise((ok, no) => { const s = document.createElement("script"); s.src = "js/scan/read.js"; s.onload = ok; s.onerror = () => { s.remove(); no(new Error("scan/read.js")); }; document.head.append(s); });
    v.finder = helper(); v.reader = helper();
    const [list, alts] = await Promise.all([Cards.names(), Cards.alts()]); if (!list?.length) throw new Error("no card names");
    v.alts = alts; await v.reader.ask("open", { list, alts: alts.map(a => ({ alt: a.alt, name: a.name })) });
  })();
  try { await v.ready; } catch (e) { v.ready = null; v.finder?.end(); v.reader?.end(); throw e; }
}

/** The part of the camera's picture that's on the screen, in its own pixels. */
function camSeen() {
  const { video: d, crop } = CAMV, b = d.parentNode.getBoundingClientRect(), k = Math.max(b.width / d.videoWidth, b.height / d.videoHeight) * crop, w = Math.min(d.videoWidth, b.width / k), h = Math.min(d.videoHeight, b.height / k);
  return { x: (d.videoWidth - w) / 2, y: (d.videoHeight - h) / 2, w, h };
}
/** One camera picture: a small copy to find the edges in, and when the reader is free, a sharp one to read. */
async function camTick() {
  const v = CAMV; if (!v.on) { v.ticking = false; return; }
  const t0 = performance.now();
  try {
    if (!document.hidden && v.video.readyState >= 2 && v.video.videoWidth) {
      const s = camSeen(), sharp = !v.reading, draw = (name, w, h, from, ...a) => { const c = v[name] ||= document.createElement("canvas"); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(from, ...a, 0, 0, w, h); return g; };
      const W = Math.round(Math.min(1440, s.w)), H = Math.round(W * s.h / s.w), k = 800 / Math.max(s.w, s.h), w = Math.round(s.w * k / 2) * 2, h = Math.round(s.h * k / 2) * 2;
      const big = sharp && draw("big", W, H, v.video, s.x, s.y, s.w, s.h), small = sharp ? draw("little", w, h, v.big, 0, 0, W, H) : draw("little", w, h, v.video, s.x, s.y, s.w, s.h);
      const px = small.getImageData(0, 0, w, h).data.buffer, at = await v.finder.ask("find", { px, w, h }, [px]);
      if (!v.on) { v.ticking = false; return; }
      camOutline(at.quad);
      if (sharp && at.seen) { v.reading = true; camRead(big.getImageData(0, 0, W, H).data.buffer, W, H, [at.seen, at.inner].filter(Boolean).map(q => ScanRead.scaled(q, W, H)), at.quad).catch(e => console.warn("read", e)).finally(() => { v.reading = false; }); }
      else if (sharp && !at.quad) { if (++v.blank > 2) { v.tried = 0; v.miss = null; } camTook(v.taker.read(null, null)); }
    }
  } catch (e) { console.warn("scan", e); }
  setTimeout(camTick, Math.max(10, 70 - (performance.now() - t0)));
}
async function camRead(px, w, h, quads, place) {
  const v = CAMV, r = await v.reader.ask("read", { px, w, h, quads }, [px]); if (!v.on) return;
  const tries = (v.taker.cand?.name === r?.name && v.taker.cand?.tries || 0) + 1, what = v.taker.read(camCard(r), place), x = v.taker.found.at(-1);
  camMissed(r, what, x);
  if (what === "took") x.log = ScanLog.add(x, r, tries); else if (what === "fixed") ScanLog.better(x); else if (what === "again") v.againLog = { r, tries, pic: ScanLog.picture() };
  camTook(what);
}
/** A card that lies there but can't be recognized goes in the log too, once. If it's read after all, the log hears which card it was. */
const CAM_TRIES = 12;
function camMissed(r, what, x) {
  const v = CAMV; v.blank = 0;
  if (what === "took" && v.miss) ScanLog.end(v.miss, x, "later");
  if (what || v.taker.held != null) { v.tried = 0; v.miss = null; return; }
  if (++v.tried >= CAM_TRIES && !v.miss && CamCards.errors < 2) v.miss = ScanLog.add(null, r, v.tried);
}
/** What was read, as a card to take: by its name; or by the small print alone, when that names a card. */
function camCard(r) {
  if (!r) return null;
  if (r.name) {
    const same = r.alt ? CAMV.alts.filter(a => a.alt === r.alt && a.name === r.name) : [], id = same.length === 1 ? same[0].id : null;      // printed under another name: that's one printing
    return { name: r.name, weak: r.off > 1 || r.name.length < 6, pick: () => CamCards.pick({ ...r, id }) };
  }
  const c = CamCards.code(r.small.sets[0], r.small.whole[0]);
  return c ? { name: c.name, weak: true, pick: () => ({ card: c, sure: false }) } : null;
}

/** Shows what just happened. */
function camTook(what) {
  const v = CAMV, t = v.taker, x = t.found.at(-1);
  if (what === "took") { camBeep(); camFlash(); camLast(); } else if (what === "fixed" || what === "gone") camLast();
  else if (what === "again") camSay(`${t.again.card.name} again?`, "Already scanned · tap for another copy");
  else if (!what && CamCards.errors > 1 && t.cand) camSay(t.cand.name, "Can't look it up: no signal?");
  if (what === "took" || what === "fixed") camSaveList();
  if (what) camShow();
}
function camLast() {
  const f = CAMV.taker.found, x = f.at(-1); if (!x) return camSay("Point the camera at a card");
  let n = 0; while (n < f.length && f[f.length - 1 - n].card.id === x.card.id) n++;
  const p = Cards.price(x.card, x.finish);
  camSay(`${x.card.name}${n > 1 ? `  ×${n}` : ""}${p != null ? "  " + money(p) : ""}`, `${x.card.setCode} #${x.card.number}${x.sure ? "" : " · check the printing afterwards"}${x.finish === "nonfoil" ? "" : " · " + x.finish} · tap for another copy`);
}
function camShow() {
  const { el, o, taker } = CAMV, n = taker.found.length, total = taker.found.reduce((t, x) => { const p = Cards.price(x.card, x.finish) || 0; return t + (o.ignoreLow && p < 1 ? 0 : p); }, 0);
  el.querySelector(".ccount").textContent = `${n} card${n === 1 ? "" : "s"}${o.showValue ? " · " + money(total) : ""}`;
  el.querySelector("[data-a=more]").disabled = !n && !taker.again; el.querySelector("[data-a=undo]").disabled = !n;
}
function camMore() {
  const v = CAMV, again = v.taker.again && v.againLog; if (!v.taker.another()) return; v.againLog = null;
  if (again) { const x = v.taker.found.at(-1); x.log = ScanLog.add(x, again.r, again.tries, again.pic); }      // another real card, not one more of the same picture
  camBeep(); camFlash(); camLast(); camShow(); camSaveList(); }
function camUndo() { const x = CAMV.taker.undo(); if (!x) return; ScanLog.end(x.log, x, "undone"); camSay(`Removed ${x.card.name}`); camShow(); camSaveList(); }
function camBeep() {
  navigator.vibrate?.(40); const a = CAMV.sound; if (!a) return;
  try { if (a.state !== "running") a.resume(); const o = a.createOscillator(), g = a.createGain(), t = a.currentTime; o.frequency.value = 1320; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.13); o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.14); } catch { /* silent */ }
}
function camFlash() { const s = CAMV.el.querySelector(".cstage"); s.classList.remove("got"); void s.offsetWidth; s.classList.add("got"); }      // iPhones on silent don't beep
/** The outline around the card, or a faint card shape to aim with. */
function camOutline(q) {
  const v = CAMV, c = v.lines, b = c.parentNode.getBoundingClientRect(), d = Math.min(3, devicePixelRatio || 1), W = Math.round(b.width * d), H = Math.round(b.height * d);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const g = c.getContext("2d"); g.clearRect(0, 0, W, H); g.lineJoin = "round";
  const w = Math.min(W * 0.78, H * 0.8 * 63 / 88), h = w * 88 / 63, l = (W - w) / 2, t = (H - h) / 2, p = q ? [0, 1, 2, 3].map(i => [q.x[i] * W, q.y[i] * H]) : [[l, t], [l + w, t], [l + w, t + h], [l, t + h]], r = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) * 0.06;
  g.strokeStyle = q ? "#2ec4c6" : "#ffffff66"; g.lineWidth = (q ? 4 : 2) * d; g.beginPath(); g.moveTo((p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2);
  for (const i of [1, 2, 3, 0]) g.arcTo(...p[i], ...p[(i + 1) & 3], r); g.closePath(); g.stroke();
}

/** Safari may drop a page in the background: the cards of an unfinished scan are kept, and offered again (camLeft). */
const camOut = () => CAMV.taker.found.map(x => ({ id: x.card.id, sure: x.sure, foil: x.finish === "foil", finish: x.finish, finSure: !!x.picked, condition: x.condition, lang: x.lang, log: x.log }));
function camSaveList() { const xs = camOut(); if (xs.length) camKeep("camLeft", JSON.stringify({ target: SC.target, cards: xs })); else try { localStorage.removeItem("camLeft"); } catch { /* none */ } }
function camLeft() {
  if (CAMV.on) return; let x = null; try { x = JSON.parse(localStorage.getItem("camLeft") || "null"); localStorage.removeItem("camLeft"); } catch { /* none */ }
  if (x?.cards?.length) { SC.target = null; scanResults(x.cards); toast(`Your last scan was cut off: here are its ${x.cards.length} card${x.cards.length === 1 ? "" : "s"}.`); }
}
function camClose() {
  const v = CAMV; if (!v.on) return; v.on = false; const cards = camOut(); ScanLog.send(true);
  camStop(); v.video.srcObject = null; v.el.remove(); v.big = v.little = null; v.sound?.close?.().catch?.(() => {});
  removeEventListener("hashchange", camClose); document.removeEventListener("visibilitychange", camBack);
  try { localStorage.removeItem("camLeft"); } catch { /* none */ }
  v.done(cards, { finish: v.o.finish, condition: v.o.condition, lang: v.o.lang, preferFoil: v.o.preferFoil, showValue: v.o.showValue, ignoreLow: v.o.ignoreLow });
}

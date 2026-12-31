/* The log of the browser scanner (scan_cam.js): what it thought each card was, a small picture of just the card, and what the
   person made of it, so the scanner can be improved. Sent quietly, one at a time: a scan never waits for it, and nothing
   here may ever stop one. Kept by the edge function scan-log; only the owner can look at it (V.scanlog). */
"use strict";
const ScanLog = {
  W: 640, H: 894, KEEP: 60, HOLD: 20000,          // picture size; scans waiting without a connection; how long the last one waits for a better read
  queue: [], ends: new Map(), open: new Map(), busy: false, timer: 0, wait: 0,
  card(x) { const c = x.card || x.c; return { id: c.id, name: c.name, set: c.setCode, number: c.number, finish: x.finish, sure: !!x.sure }; },
  /** A card was taken: x from CamTaker (null: there was a card, but it couldn't be recognized), r: what was read. Returns the scan's id, which stays with it on the scan list. */
  add(x, r, tries, pic = this.picture()) {
    try {
      const s = r?.small || {}, id = uuid(), ua = navigator.userAgent, kind = /iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : "iPad";
      for (const q of this.queue) q.due = 0;
      this.queue.push({ due: Date.now() + this.HOLD, pic, add: { id, guess: x && this.card(x), ...(x ? {} : { miss: true }), read: { name: r?.name || undefined, alt: r?.alt, off: r?.off, sets: s.sets, numbers: s.numbers, tries }, device: `${kind} ${(ua.match(/(?:iPhone OS|CPU OS|Android) ([\d_.]+)/) || [])[1]?.replace(/_/g, ".") || ""} ${CAMV.zoom}x` } });
      if (this.queue.length > this.KEEP) this.queue.shift();
      this.send(); return id;
    } catch (e) { console.warn("scan log", e); return undefined; }
  },
  /** The small print was read after all: that's the scanner's own doing, so its guess changes. */
  better(x) { const q = this.queue.find(q => q.add.id === x.log); if (q) q.add.guess = this.card(x); },
  /** The card just read, from the helper that still has the picture. */
  async picture() {
    try {
      const g = await CAMV.reader.ask("crop", { w: this.W, h: this.H }); if (!g || g.jpeg) return g?.jpeg || null;
      const c = document.createElement("canvas"); c.width = this.W; c.height = this.H; c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(g.px), this.W, this.H), 0, 0);
      return c.toDataURL("image/jpeg", 0.6).split(",")[1] || null;
    } catch { return null; }
  },
  /** What became of a scan. x: the card as it is now. */
  end(id, x, outcome) { if (!id) return; this.open.delete(id); this.ends.set(id, { id, final: this.card(x), outcome }); this.send(); },
  /** Every time the scan page is drawn: scans that were changed or taken off the list since. */
  watch(list) {
    const now = new Map(); for (const x of list) if (x.log && !now.has(x.log)) now.set(x.log, x);
    for (const [id, was] of [...this.open]) if (!now.has(id)) this.end(id, was, "removed");
    for (const [id, x] of now) { const was = this.open.get(id), is = { c: x.c, finish: x.finish, sure: x.sure }; if (was && (was.c.id !== x.c.id || was.finish !== x.finish || was.sure !== x.sure)) this.end(id, is, "fixed"); this.open.set(id, is); }
  },
  /** The whole list was added somewhere, or cleared. */
  close(list, outcome = "added") { this.watch(list); for (const x of list) this.end(x.log, x, outcome); this.open.clear(); },
  /** now: don't hold the last scan back any longer. */
  send(now) {
    if (now === true) for (const q of this.queue) q.due = 0;
    clearTimeout(this.timer); if (this.busy || (!this.queue.length && !this.ends.size)) return;
    const next = this.queue[0], ms = Math.max(this.wait, next ? next.due - Date.now() : 1500); this.timer = setTimeout(() => this.go(), Math.max(0, ms));
  },
  async go() {
    if (this.busy) return; this.busy = true;
    try {
      const q = this.queue[0];
      if (q) { const pic = await q.pic; if (await this.post({ add: { ...q.add, pic } })) this.queue = this.queue.filter(y => y !== q); }
      else { const es = [...this.ends.values()].slice(0, 200); if (await this.post({ ends: es })) for (const e of es) if (this.ends.get(e.id) === e) this.ends.delete(e.id); }
    } catch (e) { console.warn("scan log", e); this.wait = 60000; }
    this.busy = false; this.send();
  },
  /** True when it's dealt with: saved, or refused for good. False: try again later (no signal). */
  async post(body) {
    if (Sync.user && navigator.onLine !== false) { const { error } = await Sync.sb.functions.invoke("scan-log", { body }), s = error?.context?.status; if (!error || (s >= 400 && s < 500 && ![401, 404, 408, 429].includes(s))) { this.wait = 0; return true; } }
    this.wait = Math.min(120000, this.wait * 2 || 5000); return false;
  },
};
document.addEventListener("visibilitychange", () => { if (document.hidden) ScanLog.send(true); });

// ---- the owner's page (#scanlog): every scan, newest first
let SLG = { rows: null, show: "all", more: false, error: "" };
async function scanLogLoad(more) {
  const before = more ? SLG.rows.at(-1)?.at : undefined; if (!more) SLG = { ...SLG, rows: null, error: "" };
  const show = SLG.show, { data, error } = await Sync.sb.functions.invoke("scan-log", { body: { list: { before, wrong: show === "wrong", miss: show === "miss" } } });
  if (route.v !== "scanlog" || show !== SLG.show) return;
  if (error) SLG.error = error.context?.status === 403 ? "Only the owner of this app can look at the scans." : "Couldn't load the scans. Check the connection."; else { SLG.error = ""; SLG.rows = [...(more ? SLG.rows : []), ...data.rows]; SLG.more = data.rows.length === 60; }
  redraw();
}
const slgCard = c => c ? `${esc(c.name)} <span class="muted">${esc(c.set)} #${esc(c.number)}${c.finish && c.finish !== "nonfoil" ? " · " + esc(c.finish) : ""}</span>` : "";
const SLG_END = { added: "Added as is", fixed: "Changed", removed: "Taken off the list", undone: "Undone right away", cleared: "List cleared", later: "Recognized a moment later" };
/** Whose log it is: asked once per account, when Settings is opened (the server checks again for every look). */
V.settings.after = async () => {
  if (!Sync.user || Store.meta.scanOwner != null || SLG.asked) return; SLG.asked = true;
  const { data } = await Sync.sb.functions.invoke("scan-log", { body: { owner: true } }).catch(() => ({})); if (typeof data?.owner !== "boolean") return;
  Store.setMeta("scanOwner", data.owner); if (data.owner && route.v === "settings") redraw();
};
V.scanlog = () => `<div class="chips" style="margin-bottom:12px">${[["all", "All scans"], ["wrong", "Fixed or removed"], ["miss", "Not recognized"]].map(([k, l]) => `<button class="chip ${SLG.show === k ? "on" : ""}" onclick="SLG.show='${k}';scanLogLoad();redraw()">${l}</button>`).join("")}${SLG.rows?.length ? `<button class="chip" onclick="scanLogSave()">Download these</button>` : ""}</div>
  ${SLG.error ? `<p class="muted">${esc(SLG.error)}</p>` : !SLG.rows ? `<p class="muted"><span class="spinner"></span></p>` : !SLG.rows.length ? `<p class="muted">Nothing here yet.</p>`
    : `<div class="panel divs">${SLG.rows.map(r => { const moved = r.final && r.final.id !== r.guess?.id; return `<div class="row" style="padding:10px 0;gap:12px;align-items:flex-start">${r.pic ? `<a href="${esc(r.pic)}" target="_blank" rel="noopener" title="Open the picture"><img src="${esc(r.pic)}" alt="" loading="lazy" style="width:96px;aspect-ratio:63/88;border-radius:6px;display:block"></a>` : `<div class="muted small" style="width:96px">No picture</div>`}
        <div class="grow" style="min-width:0"><div><span class="muted small">Scanner:</span> ${r.guess ? slgCard(r.guess) : `<b>couldn't recognize it</b>`}${!r.guess || r.guess.sure ? "" : ` <span class="tag gold">unsure</span>`}</div>${moved ? `<div><span class="muted small">Really:</span> ${slgCard(r.final)}</div>` : ""}
          <div class="small ${r.wrong ? "bad" : "muted"}">${moved && r.outcome === "added" ? "Changed, then added" : r.guess || r.outcome ? SLG_END[r.outcome] || "Not added yet" : ""}</div><div class="muted small">${new Date(r.at).toLocaleString()} · ${r.mine ? "you" : "a friend"} · ${esc(r.device || "")}</div></div></div>`; }).join("")}</div>${SLG.more ? `<button class="btn" onclick="this.disabled=true;scanLogLoad(true)">Show more</button>` : ""}`}`;
V.scanlog.after = () => { if (!SLG.rows && !SLG.error && !SLG.busy) { SLG.busy = true; scanLogLoad().finally(() => { SLG.busy = false; }); } };
/** The scans on screen as one file with their pictures inside, for working on the scanner. */
async function scanLogSave() {
  toast("Getting the pictures…"); const out = [];
  for (const { pic, ...r } of SLG.rows) { let jpeg = null; try { if (pic) { const b = new Uint8Array(await (await fetch(pic)).arrayBuffer()); let s = ""; for (const x of b) s += String.fromCharCode(x); jpeg = btoa(s); } } catch { /* its link ran out */ } out.push({ ...r, jpeg }); }
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" })); a.download = `scan-log-${localDay()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

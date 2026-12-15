/* Card Sorter: Tokens mode. Pass 1, flip the stack, pass 2; the two sides are paired by scan order. The review screen
   asks Single / Double / Ad back for each pair and teaches the machine what ad and helper backs look like.
   Loaded after extras.js; shares its globals ($, esc, api, S, ACT, VIEWS, AFTER, go, render, toast ...). */
"use strict";

let TK = null;   // {sid, data}
const TMODES = [["single", "Single (normal back)"], ["double", "Double-sided"], ["ad", "Ad / helper back"]];
const FLIPCSS = `.flipwrap{display:flex;flex-direction:column;align-items:center;gap:4px}
.flip{position:relative;width:96px;height:134px;perspective:600px}
.flip .in{position:absolute;inset:0;transition:transform .6s;transform-style:preserve-3d}
.flip.on .in{transform:rotateY(180deg)}
.flip .f{position:absolute;inset:0;backface-visibility:hidden;background:#222 center/cover no-repeat;border-radius:6px}
.flip .f.b{transform:rotateY(180deg)}
.flip .fb{position:absolute;top:4px;right:4px;z-index:3;width:24px;height:24px;border-radius:12px;border:0;background:#000a;color:#fff;font-size:15px;line-height:24px;padding:0;cursor:pointer}
.flip .none{display:flex;align-items:center;justify-content:center;color:#999;font-size:11px;text-align:center;padding:6px}`;
if (!document.getElementById("flipcss")) { const st = document.createElement("style"); st.id = "flipcss"; st.textContent = FLIPCSS; document.head.appendChild(st); }
const flipCard = (label, front, back) => {
  const face = (u, c) => u ? `<div class="f ${c}" style="background-image:url('${u}')"></div>` : `<div class="f ${c} none">no picture</div>`;
  return `<div class="flipwrap"><div class="flip"><button class="fb" data-act="tokflip" title="Flip over">⟳</button><div class="in">${face(front, "")}${face(back, "b")}</div></div><div class="muted small">${label}</div></div>`;
};
const KIND = { face: "token", mtgback: "Magic back", adback: "ad back", unknown: "not recognized" };

function tokenRunControls(ss) {
  return `<button class="btn big primary" data-go="tokens" data-arg="${ss.id}">🪙 Pair tokens</button>
    ${(ss.pass || 1) === 1 ? `<button class="btn big" data-act="tokpass2" data-arg="${ss.id}">⤵ Start pass 2 (flipped)</button>` : `<button class="btn big" data-act="keepgoing" data-arg="${ss.id}">⏯ Scan more of pass ${ss.pass}</button>`}
    <button class="btn big" data-act="finish">✓ Finish</button>`;
}
function tokenSessionButtons(s) {
  return `<button class="btn big primary" data-go="tokens" data-arg="${s.id}">🪙 Pair tokens (pass ${s.pass || 1})</button>
    ${s.state !== "finished" ? `<button class="btn big" data-act="tokpass2" data-arg="${s.id}">⤵ Start pass 2 (flipped)</button>` : ""}
    <button class="btn big" data-act="tocollection" data-arg="${s.id}">＋ Add to collection</button>`;
}

async function tokensLoad() {
  const sid = viewArg;
  const d = await api(`sessions/${sid}/tokens`);
  TK = { sid, data: d };
  render(true);
}
VIEWS.tokens = () => {
  if (!TK || TK.sid !== viewArg) { TK = { sid: viewArg, data: null }; tokensLoad(); }
  const d = TK.data;
  if (!d) return `<div class="muted">Loading…</div>`;
  const sid = TK.sid;
  const warn = d.mismatch ? `<div class="panel warn" style="margin-bottom:12px">⚠ Pass 1 has ${d.pass1} scans but pass 2 has ${d.pass2}. A token was missed or fed twice, so pairs after the first gap may be off. Re-scan or fix the pairs below.</div>` : "";
  const lib = d.library || {};
  const rows = d.pairs.map(p => {
    const crop = n => n ? `/api/sessions/${sid}/crop/${n}` : null;
    const order = p.scans.slice();                      // show the side that matched a token first
    if (p.kinds[1] === "face" && p.kinds[0] !== "face") order.reverse();
    const sc = flipCard("Your scan", crop(order[0]), crop(order[1])) + flipCard("Catalog", p.images && p.images.front, p.images && p.images.back);
    const mode = (p.override && p.override.mode) || p.mode;
    const alts = [p.cardId, ...(p.alts || []).map(a => a.id)].filter(Boolean);
    const cand = (p.cands || []);
    return `<div class="rvrow" style="align-items:flex-start;flex-wrap:wrap;gap:12px">
      <div style="font-weight:800;width:32px">#${p.pos}</div>${sc}
      <div class="grow" style="min-width:230px">
        <div style="font-weight:700">${esc(p.cardId ? (p.cardName || p.cardId) : "No token matched")}</div>
        <div class="muted small">${p.kinds.map(k => esc(KIND[k] || k)).join(" + ")} · <span class="${p.status === "ok" ? "" : "warn"}">${p.status === "ok" ? "✓ " : "⚑ "}${esc(p.reason || "")}</span></div>
        <span class="seg" style="margin-top:6px">${TMODES.map(([k, l]) => `<button class="${mode === k ? "on" : ""}" data-act="tokmode" data-arg="${p.pos}|${k}|${p.scans[0] || ""}|${p.scans[1] || ""}|${p.kinds.join(",")}">${l}</button>`).join("")}</span>
        ${(p.alts || []).length ? `<div class="muted small" style="margin-top:6px">Same art, other printings: ${[{ id: p.cardId, name: p.cardName, number: p.cardNumber }, ...p.alts].filter(a => a.id).map(a =>
          `<button class="btn small ${a.id === p.cardId ? "primary" : ""}" data-act="tokpick" data-arg="${p.pos}|${a.id}">${esc(a.setCode || "")} #${esc(a.number || "")}</button>`).join(" ")}</div>` : ""}
      </div></div>`;
  }).join("");
  return `<div class="row" style="margin-bottom:12px;flex-wrap:wrap"><div class="grow"><h1 style="margin:0">🪙 Pair tokens</h1>
      <div class="muted small">Pass 1: ${d.pass1} scans · pass 2: ${d.pass2} scans · learned backs: ${lib.mtgback || 0} Magic, ${lib.adback || 0} ad</div></div>
      <span class="seg"><button class="${d.order !== "reversed" ? "on" : ""}" data-act="tokorder" data-arg="same">Pass 2 same order</button><button class="${d.order === "reversed" ? "on" : ""}" data-act="tokorder" data-arg="reversed">Pass 2 reversed</button></span></div>
    ${warn}
    <div class="rvlist">${rows || `<div class="muted">No scans yet.</div>`}</div>
    <div class="row" style="margin-top:14px;flex-wrap:wrap"><button class="btn big primary" data-act="tokfinal" data-arg="${sid}">✓ Save pairs</button>
      <button class="btn big" data-act="tocollection" data-arg="${sid}">＋ Add to collection</button><button class="btn big" data-go="session" data-arg="${sid}">Session ›</button></div>`;
};

async function tokRefresh(r) { if (r && r.pairs) { TK.data = { ...TK.data, ...r }; await tokNames(); render(true); } return r; }
// names of the matched tokens come with the finalize/pairs call as card JSON in candidates; fetch lazily from the scans
async function tokNames() {
  const d = TK.data, sc = d.scans || {};
  for (const p of d.pairs) {
    const top = p.scans.map(n => sc[n]).find(x => x && x.top);
    p.cardName = p.cardName || (top && top.top) || p.cardId;
  }
}
Object.assign(ACT, {
  tokflip: (a, el) => { const on = !el.closest(".flip").classList.contains("on"); el.closest(".rvrow").querySelectorAll(".flip").forEach(f => f.classList.toggle("on", on)); },
  tokpass2: async sid => { const r = await api("session/pass2", { id: sid }); if (r.ok) go("run"); return r; },
  tokorder: async o => tokRefresh(await api(`sessions/${TK.sid}/token-order`, { order: o })),
  tokmode: async v => {
    const [pos, mode, a, b, kinds] = v.split("|");
    const ks = kinds.split(","), body = { pos: +pos, mode };
    // choosing Ad back / Single teaches the machine what the non-token side looks like
    const backIdx = ks[0] !== "face" ? 0 : 1, n = [a, b][backIdx];
    if (n && mode !== "double" && ks[backIdx] !== "face") body.teach = mode === "ad" ? "adback" : "mtgback", body.n = +n;
    return tokRefresh(await api(`sessions/${TK.sid}/token-set`, body));
  },
  tokpick: async v => { const [pos, id] = v.split("|"); return tokRefresh(await api(`sessions/${TK.sid}/token-set`, { pos: +pos, cardId: id })); },
  tokfinal: async sid => { const r = await api(`sessions/${sid}/token-finalize`, {}); if (r.ok) { toast(`Saved ${r.pairs.length} pairs (${r.check} still need a look).`); await tokRefresh(r); } return r; },
});

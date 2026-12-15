/* Card Sorter: type-ahead pickers. One dropdown component used for card names, card types, tags, stores and locations.
   suggest(id, value, source, mode): source = "names" | "types" | "tags" | "stores" | "locations";
   mode = "one" (the input holds one value), "chips" (comma list shown as chips), "line" (picks are added as lines to
   the textarea named by data-target). Loaded after extras.js. */
"use strict";

const SUG = { types: null, facets: null };
async function sugList(source, q) {
  q = (q || "").trim().toLowerCase();
  if (source === "names") return q.length < 2 ? [] : ((await api("names?q=" + encodeURIComponent(q))).names || []);
  if (source === "types") {
    if (!SUG.types) { const r = await api("types"); SUG.types = [...(r.types || []), ...(r.subtypes || [])]; }
    return SUG.types.filter(t => t.toLowerCase().startsWith(q)).concat(SUG.types.filter(t => !t.toLowerCase().startsWith(q) && t.toLowerCase().includes(q))).slice(0, 10);
  }
  if (!SUG.facets) SUG.facets = await api("collection/facets");
  const all = SUG.facets[source] || [];
  return all.filter(t => !q || t.toLowerCase().includes(q)).slice(0, 10);
}
const sugParts = v => (v || "").split(",").map(x => x.trim()).filter(Boolean);
function suggest(id, value, source, mode = "one", placeholder = "", extra = "", inAttr = "") {
  const chips = mode === "chips" ? `<div class="chips" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px">${sugParts(value).map(t => `<span class="btn small on" data-sugdel="${esc(t)}">${esc(t)} ✕</span>`).join("")}</div>` : "";
  const shown = mode === "chips" ? "" : value || "";
  return `<div class="sugbox" data-source="${source}" data-mode="${mode}" data-for="${id}" ${extra}>${chips}
    <input class="input" ${mode === "one" ? `id="${id}"` : ""} data-sug ${inAttr} value="${esc(shown)}" placeholder="${esc(placeholder)}" autocomplete="off" data-kbd>
    <div class="sugdrop" hidden style="max-height:260px;overflow:auto;background:var(--panel,#1c2128);border:1px solid #333;border-radius:10px;margin-top:4px;position:relative;z-index:5"></div>
    ${mode === "chips" ? `<input type="hidden" id="${id}" value="${esc(sugParts(value).join(", "))}">` : ""}</div>`;
}
function sugPut(box, v) {
  const mode = box.dataset.mode, inp = box.querySelector("[data-sug]");
  if (mode === "one") { inp.value = v; inp.dispatchEvent(new Event("change", { bubbles: true })); }
  else if (mode === "chips") {
    const h = $("#" + box.dataset.for), list = sugParts(h.value);
    if (!list.some(x => x.toLowerCase() === v.toLowerCase())) list.push(v);
    h.value = list.join(", ");
    box.querySelector(".chips").innerHTML = list.map(t => `<span class="btn small on" data-sugdel="${esc(t)}">${esc(t)} ✕</span>`).join("");
    inp.value = "";
  } else if (mode === "line") {
    const ta = $("#" + box.dataset.for), qty = box.dataset.qty ? box.dataset.qty + " " : "";
    ta.value = (ta.value.replace(/\s+$/, "") + (ta.value.trim() ? "\n" : "") + qty + v).trimStart();
    inp.value = "";
  }
  box.querySelector(".sugdrop").hidden = true;
  inp.focus();
}
document.addEventListener("input", async e => {
  const inp = e.target.closest?.("[data-sug]"); if (!inp) return;
  const box = inp.closest(".sugbox"), drop = box.querySelector(".sugdrop"), q = inp.value;
  const list = await sugList(box.dataset.source, q);
  if (inp.value !== q) return;                        // typed on since
  const fresh = q.trim() && box.dataset.mode !== "line" && !list.some(x => x.toLowerCase() === q.trim().toLowerCase()) && box.dataset.source !== "names" && box.dataset.source !== "types";
  drop.innerHTML = list.map(v => `<div data-sugpick="${esc(v)}" style="padding:12px 14px;cursor:pointer;border-bottom:1px solid #2a2f36">${esc(v)}</div>`).join("")
    + (fresh ? `<div data-sugpick="${esc(q.trim())}" style="padding:12px 14px;cursor:pointer" class="muted">＋ New: “${esc(q.trim())}”</div>` : "");
  drop.hidden = !drop.innerHTML;
});
document.addEventListener("click", e => {
  const p = e.target.closest("[data-sugpick]"), d = e.target.closest("[data-sugdel]");
  if (p) return sugPut(p.closest(".sugbox"), p.dataset.sugpick);
  if (d) {
    const box = d.closest(".sugbox"), h = $("#" + box.dataset.for);
    h.value = sugParts(h.value).filter(x => x !== d.dataset.sugdel).join(", "); d.remove(); return;
  }
  if (!e.target.closest(".sugbox")) document.querySelectorAll(".sugdrop").forEach(x => x.hidden = true);
});
document.addEventListener("keydown", e => {
  const inp = e.target.closest?.("[data-sug]"); if (!inp || e.key !== "Enter") return;
  const box = inp.closest(".sugbox"), first = box.querySelector("[data-sugpick]");
  if (box.dataset.mode === "one" && !first) return;
  e.preventDefault();
  if (first) sugPut(box, first.dataset.sugpick); else if (inp.value.trim()) sugPut(box, inp.value.trim());
});
// a card-name box that adds lines to a list textarea
const addCardLine = (target, qty = "") => suggest(target + "_add", "", "names", "line", "＋ Add a card: type part of a name…", `data-for="${target}" data-qty="${qty}"`).replace(`data-for="${target}_add"`, "");

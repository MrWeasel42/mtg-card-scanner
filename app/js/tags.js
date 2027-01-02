/* Filter tags: on the filter page a filter can hold several values. Each one is a tag that reads "is" or "not" (tap to
   flip) with "and" / "or" between them (tap to switch). Tags of one group are joined the same way, and groups always go
   together: Supertypes, Types and Subtypes are groups of their own, so (Frog or Noble) with Legendary works.
   A tag: { sec: its filter, grp: its group inside the filter, label, q: Scryfall syntax, not }. They live in FS.added;
   FS.join holds the and/or picks. Turned into a query by tagQuery, which cards.js understands (splitQuery). */
"use strict";
const TYPE_KINDS = [["super", "Supertypes", "Supertype"], ["type", "Types", "Type"], ["sub", "Subtypes", "Subtype"]];
/** Groups where one printing only ever has one value, so "and" would never find a card. */
const ONE_VALUE = new Set(["rarity", "layout", "set:s"]);
const tagGroup = t => t.sec === "type" ? "type:" + (t.grp || "sub") : t.sec === "set" ? (t.q.startsWith("in:") ? "set:in" : "set:s") : t.sec;
function tagGroups(F) {
  const m = new Map(); for (const t of F.added) { const g = tagGroup(t); (m.get(g) || m.set(g, []).get(g)).push(t); }
  return m;
}
/** "and" or "or" between a group's tags: what was picked, or what makes sense for it. */
function tagJoin(F, g, tags) {
  if (ONE_VALUE.has(g)) return "or";
  if (F.join?.[g]) return F.join[g];
  const exact = tags.map(t => t.q.match(/^(\w+)=[^ ]+$/)?.[1]);          // power 2, power 3: a card can't be both
  return g === "artist" || (tags.length > 1 && exact[0] && exact.every(k => k === exact[0])) ? "or" : "and";
}
/** One tag's choices for an "or" list: a range is two filters that go together, and "not" a range is either end. */
function tagChoices(t) {
  const parts = t.q.match(SEARCH_WORD) || [], flip = w => w[0] === "-" ? w.slice(1) : "-" + w;
  return t.not ? parts.map(flip) : [parts.length > 1 ? `(${parts.join(" ")})` : t.q];
}
function tagQuery(F) {
  const out = [], any = cs => cs.length === 1 && cs[0][0] !== "(" ? cs[0] : `(${cs.join(" or ")})`;
  for (const [g, tags] of tagGroups(F)) {
    if (g === "mytag") continue;                                         // your own tags are on your copies, not on the card: see myTagsFit
    if (tagJoin(F, g, tags) === "and") out.push(...tags.map(t => t.not ? any(tagChoices(t)) : t.q));
    else if (ONE_VALUE.has(g)) {                                         // any of these, and none of those
      const yes = tags.filter(t => !t.not); if (yes.length) out.push(any(yes.flatMap(tagChoices)));
      out.push(...tags.filter(t => t.not).map(t => any(tagChoices(t))));
    } else out.push(any(tags.flatMap(tagChoices)));
  }
  return out.join(" ");
}
/** Do a copy's own tags fit the picked ones? */
function myTagsFit(F, mine) {
  const tags = F?.added.filter(t => t.sec === "mytag") || []; if (!tags.length) return true;
  const has = t => mine.some(x => x.toLowerCase().includes(t.label.toLowerCase())) !== !!t.not;
  return tagJoin(F, "mytag", tags) === "or" ? tags.some(has) : tags.every(has);
}
/** Each group in words, for the line above the results: "Frog or not Noble". */
const tagWords = F => [...tagGroups(F)].map(([g, tags]) => (g === "mytag" ? "Tag: " : "") + tagOrder(g, tags).map((t, i) => (i ? ` ${tagWord(F, g, tags, t)} ` : "") + (t.not ? "not " : "") + t.label).join(""));
const tagOrder = (g, tags) => ONE_VALUE.has(g) ? [...tags.filter(t => !t.not), ...tags.filter(t => t.not)] : tags;
const tagWord = (F, g, tags, t) => ONE_VALUE.has(g) ? (t.not ? "and" : "or") : tagJoin(F, g, tags);

/** The tags of one filter, as shown under its box. */
function tagList(sec) {
  const groups = [...tagGroups(FS)].filter(([, ts]) => ts[0].sec === sec).sort((a, b) => TYPE_KINDS.findIndex(k => "type:" + k[0] === a[0]) - TYPE_KINDS.findIndex(k => "type:" + k[0] === b[0]));
  return groups.map(([g, tags]) => {
    const kind = TYPE_KINDS.find(k => "type:" + k[0] === g)?.[1] || (sec === "set" && groups.length > 1 ? (g === "set:in" ? "Any version" : "Exact print") : "");
    return `<div class="ftags">${kind ? `<span class="fkind">${kind}</span>` : ""}${tagOrder(g, tags).map((t, i) => {
      const n = FS.added.indexOf(t), w = tagWord(FS, g, tags, t);
      return `<span class="ftagw">${!i ? "" : ONE_VALUE.has(g) ? `<span class="fjoin">${w}</span>` : `<button class="fjoin" onclick="tagJoinFlip('${g}')" title="${w === "and" ? "Cards must fit all of these. Tap for any of them" : "Cards can fit any of these. Tap for all of them"}">${w}</button>`}<span class="ftag ${t.not ? "no" : ""}"><button class="fis" onclick="tagNot(${n})" title="${t.not ? "Leaves these cards out. Tap to look for them" : "Looks for these cards. Tap to leave them out"}">${t.not ? "not" : "is"}</button><span class="fl">${esc(t.label)}</span><button class="fx" onclick="tagDrop(${n})" title="Remove ${esc(t.label)}">${icon("close", "s")}</button></span></span>`; }).join("")}</div>`;
  }).join("");
}
function tagNot(i) { const t = FS.added[i]; if (t) t.not = !t.not; redraw(); }
function tagDrop(i) { FS.added.splice(i, 1); redraw(); }
function tagJoinFlip(g) { FS.join = { ...FS.join, [g]: tagJoin(FS, g, tagGroups(FS).get(g) || []) === "and" ? "or" : "and" }; redraw(); }
/** Add a tag without redrawing. The same one twice stays one, with the newest is/not. */
function tagPut(sec, label, q, not = false, more = {}) {
  const t = FS.added.find(t => t.sec === sec && t.q === q);
  if (t) t.not = not; else FS.added.push({ sec, label, q, not, ...more });
}

// ------------------------------------------------------------------------------------------------ the text boxes
/* What's typed but not added yet is in FS.pend, so drawing the page again keeps it, and Apply counts it too. */
const qv = v => /[^\w'./+*-]/.test(v) ? `"${v.replace(/"/g, "")}"` : v;
const TAG_ADD = {
  type: v => { for (const [label, grp] of typeWords(v)) tagPut("type", label, `t:${qv(label.toLowerCase())}`, false, { grp }); },
  oracle: v => tagPut("oracle", v, `o:"${v.replace(/"/g, "")}"`),
  mana: v => { const m = braces(v); tagPut("mana", m, `m:${m}`); },
  price: v => rangeFilter("price", "usd", "Price", v, FS.op.price, x => "$" + x),
  stat: v => rangeFilter("stat", FS.stat, STATS.find(s => s[0] === FS.stat)[1], v, FS.op.stat),
  artist: v => tagPut("artist", v, `a:"${v.replace(/"/g, "")}"`),
  set: v => {
    const hit = setHits(v)[0] || (!SETS_LIST && /^\w{2,6}$/.test(v) ? { code: v.toUpperCase() } : null);
    if (!hit) { toast(`No set called "${v}".`); return false; } setPut(hit.code);
  },
  mytag: v => { for (const t of v.split(",").map(x => x.trim()).filter(Boolean)) tagPut("mytag", t, t.toLowerCase()); }
};
const pendText = k => (FS.pend?.[k] || "").trim();
/** Turn what's in one box into tags. false: it can't be read (a toast says why), and it stays in the box. */
function pendTake(k) {
  const v = pendText(k); if (!v) return true;
  if (TAG_ADD[k](v) === false) return false;
  FS.pend[k] = ""; const i = $(`[data-pend="${k}"]`); if (i) i.value = ""; return true;
}
function pendAdd(k) { if (pendText(k) && pendTake(k)) redraw(); }
/** Before searching: nothing typed gets left behind. */
function pendAll() { return Object.keys(FS.pend || {}).every(pendTake); }
function pendBox(k, id, placeholder, more = "") {
  return `<input id="${id}" data-pend="${k}" autocomplete="off" placeholder="${esc(placeholder)}" value="${esc(FS.pend?.[k] || "")}" ${more}>`;
}
const pendBtn = k => `<button class="addbtn ${pendText(k) ? "on" : ""}" onclick="pendAdd('${k}')">Add</button>`;

/** "Legendary time lord" -> the types in it, each with its kind. Words that aren't a type count as subtypes. */
function typeWords(text) {
  const all = new Map(Object.entries(window.CARD_TYPES || {}).flatMap(([k, ws]) => ws.map(w => [w.toLowerCase(), [w, k]]))), out = [];
  const ws = text.split(/[,\s]+/).filter(Boolean);
  for (let i = 0; i < ws.length; i++) {
    const two = all.get(ws.slice(i, i + 2).join(" ").toLowerCase()); if (two && ws[i + 1]) { out.push(two); i++; continue; }
    out.push(all.get(ws[i].toLowerCase()) || [cap(ws[i].replace(/"/g, "")), "sub"]);
  }
  return out.filter(x => x[0]);
}
/** Types that fit what's typed: those starting with it first, the short lists (Creature, Instant) before the long one. */
function typeHits(text) {
  const q = text.trim().toLowerCase(); if (!q) return [];
  return TYPE_KINDS.flatMap(([k, , one], o) => (window.CARD_TYPES?.[k] || []).map(w => [w, one, w.toLowerCase().indexOf(q), o])).filter(x => x[2] >= 0)
    .sort((a, b) => (b[0].toLowerCase() === q) - (a[0].toLowerCase() === q) || !!a[2] - !!b[2] || a[3] - b[3] || a[0].localeCompare(b[0])).slice(0, 8);
}
/** Your own tags that fit, the most used first. */
function myTagHits(text) {
  const q = text.trim().toLowerCase(), n = new Map(); if (!q) return [];
  for (const i of Store.rows("items")) for (const t of i.tags || []) if (t.toLowerCase().includes(q)) n.set(t, (n.get(t) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t, c]) => [t, `${c} ${c === 1 ? "entry" : "entries"}`]);
}
const TAG_HITS = { type: typeHits, mytag: myTagHits };
const tagSug = (k, id, placeholder) => `<div class="sug" data-onpick="${k}TagPick">${pendBox(k, id, placeholder)}<div class="drop" hidden></div></div>`;
function typeTagPick(v) { FS.pend.type = ""; TAG_ADD.type(v); redraw(); $("#f_t")?.focus(); }
function mytagTagPick(v) { FS.pend.mytag = ""; TAG_ADD.mytag(v); redraw(); $("#f_mt")?.focus(); }
document.addEventListener("input", e => {
  const inp = e.target.closest?.("[data-pend]"); if (!inp) return; const k = inp.dataset.pend;
  FS.pend = { ...FS.pend, [k]: inp.value };
  inp.closest(".line")?.querySelector(".addbtn")?.classList.toggle("on", !!inp.value.trim());
  const hits = TAG_HITS[k]; if (!hits) return;
  if (/,\s*$/.test(inp.value)) return pendAdd(k);                         // "Legendary," is done
  const xs = hits(inp.value), drop = inp.parentElement.querySelector(".drop");
  drop.innerHTML = xs.map(([w, kind]) => `<div data-pick="${esc(w)}"><span class="grow">${esc(w)}</span><span class="code">${esc(kind)}</span></div>`).join(""); drop.hidden = !xs.length;
});
document.addEventListener("keydown", e => {
  const inp = e.target.closest?.("[data-pend]"); if (!inp || e.key !== "Enter" || !inp.value.trim()) return; e.preventDefault();
  const box = inp.closest(".sug"), first = box?.querySelector(".drop:not([hidden]) [data-pick]");
  if (first) { inp.value = ""; window[box.dataset.onpick](first.dataset.pick); } else pendAdd(inp.dataset.pend);
});

/** Filters saved before there were tags: plain text for the type line and artist, and "Not" as part of a set's name. */
function oldFilters(f) {
  const was = FS, { type = "", artist = "", ...F } = { ...FS_DEFAULT(), ...structuredClone(f) };
  F.added = F.added.map(t => t.q[0] === "-" ? { ...t, q: t.q.slice(1), label: t.label.replace(/^Not /, ""), not: true } : t);
  FS = F; try { if (type.trim()) TAG_ADD.type(type); if (artist.trim()) TAG_ADD.artist(artist.trim()); } finally { FS = was; }
  return F;
}

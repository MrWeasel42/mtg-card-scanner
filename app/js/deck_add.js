/* Add a deck list to the collection: a deck you already have in real life goes in without scanning its cards.
   Adds only what the collection is missing (the default, so nothing is counted twice) or every card on the list, with
   a − / + and a finish per card, into the deck's own box, a binder, or just the collection. The last add can be undone. */
"use strict";

/** What an add would do, one entry per deck line: { c, own, other, add }.
    mode "missing": the list minus the copies you own; "all": the whole list minus the copies already in this deck's box.
    others: copies tagged in other decks' boxes count as owned. A card on two lines (main and sideboard) shares its copies. */
function deckAddPlan(id, { mode = "missing", side = true, basics = true, others = true } = {}) {
  const d = Store.get("decks", id), order = { commander: 0, main: 1, side: 2 };
  return deckCards(id).filter(c => c.board !== "maybe" && c.qty > 0 && (side || c.board !== "side") && (basics || !isBasic(c)))
    .sort((a, b) => order[a.board] - order[b.board] || isBasic(a) - isBasic(b) || a.name.localeCompare(b.name))
    .map(c => {
      const own = ownedCount(c.name), s = cardStatus(d, c);
      const share = ownShare(d, c, isWant);                             // on two lines: this line's part of what you own
      const used = Math.min(c.qty, mode === "all" ? s.mine : share ? share.mine + share.freeN + (others ? share.otherN : 0) : Math.max(0, own - (others ? 0 : s.otherN)));
      return { c, own, other: s.other, add: Math.max(0, c.qty - used - proxOf(c)) };       // a proxy isn't yours to add
    });
}
/** Adds the lines [{ card, qty, finish }] and returns what's needed to take them back out. */
function deckAddRun(lines, { folder_id = null, condition = "Near Mint" } = {}) {
  return lines.map(l => ({ id: addCopies(l.card, { qty: l.qty, finish: l.finish, condition, folder_id }).id, qty: l.qty }));
}
function deckAddUndo(u) {
  for (const { id, qty } of u.lines) { const i = Store.get("items", id); if (!i) continue; if (i.qty > qty) Store.save("items", { ...i, qty: i.qty - qty }); else Store.remove("items", id); }
  if (u.wish) wishBack(u.wish);
  for (const c of u.prox || []) if (Store.get("deck_cards", c.id)) Store.save("deck_cards", { ...Store.get("deck_cards", c.id), proxies: c.proxies });
  const d = Store.get("decks", u.deck);
  if (d && u.built) Store.save("decks", { ...d, built: false });
  if (u.newBox && !Store.rows("items").some(i => i.folder_id === u.newBox)) { Store.remove("folders", u.newBox); const x = Store.get("decks", u.deck); if (x) Store.save("decks", { ...x, box_id: null }); }
  if (u.newFolder && !Store.rows("items").some(i => i.folder_id === u.newFolder)) Store.remove("folders", u.newFolder);
}
/** How many of the deck's cards are in your binders or other decks, not yet tagged in its box (what "Mark as built" would pull). */
function deckLoose(id) {
  const d = Store.get("decks", id);
  return deckCards(id).filter(c => !["maybe", "side"].includes(c.board) && !isBasic(c)).reduce((t, c) => { const s = cardStatus(d, c); return t + Math.min(Math.max(0, c.qty - s.mine - proxOf(c)), s.freeN + s.otherN); }, 0);
}

async function deckToCollection(id) {
  const d = Store.get("decks", id); if (!d) return;
  if (Sync.partial()) return toast("Your library is still loading, so what you own isn't known yet. Try again in a moment.");
  const all = deckCards(id).filter(c => c.board !== "maybe"); if (!all.length) return toast("This deck has no cards yet.");
  const slow = setTimeout(() => toast("Looking up the deck's cards…"), 600);
  const cards = await Cards.getMany(all.map(c => c.card_id)).finally(() => clearTimeout(slow)), lost = all.filter(c => !cards.has(c.card_id));
  if (lost.length === all.length) return toast("Couldn't look up the deck's cards. Check your connection and try again.");
  const st = { mode: "missing", side: true, basics: true, others: true, dest: "box", condition: "Near Mint", qty: new Map(), fin: new Map(), open: false };
  const has = { side: all.some(c => c.board === "side"), basics: all.some(isBasic), others: all.some(c => cardStatus(d, c).otherN) };
  const off = c => st.dest !== "box" && skipBasic(cards.get(c.card_id), { finish: st.fin.get(c.id) || rowFin(c, cards.get(c.card_id)), condition: st.condition }, st.dest);      // normal basics only go in the deck's box
  const fits = o => deckAddPlan(id, o).filter(p => cards.has(p.c.card_id)), plan = () => fits(st).filter(p => !off(p.c));
  const qtyOf = p => st.qty.get(p.c.id) ?? p.add, finOf = p => st.fin.get(p.c.id) || rowFin(p.c, cards.get(p.c.card_id));
  const sum = xs => xs.reduce((t, p) => t + qtyOf(p), 0);
  const count = mode => fits({ ...st, mode }).filter(p => !off(p.c)).reduce((t, p) => t + p.add, 0);
  const row = p => { const c = cards.get(p.c.card_id), f = finOf(p), n = qtyOf(p), many = (c.finishes || []).length > 1;
    const own = (proxOf(p.c) ? `${proxOf(p.c) === p.c.qty ? "" : `${proxOf(p.c)} `}proxy${p.own ? " · " : ""}` : "") + (p.own ? `own ${p.own}${p.other.length ? ` · in ${p.other.map(x => esc(x.deck.name)).join(", ")}` : ""}` : "");
    return `<div class="row" style="padding:6px 0;gap:8px;${n ? "" : "opacity:.55"}"><div class="grow" style="min-width:0"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.c.name)}</div>
        <div class="muted small">${setIcon(c.setCode)} ${esc((c.setCode || "").toUpperCase())} #${esc(c.number || "")} · ${money(Cards.price(c, f))}${own ? ` · ${own}` : ""}</div></div>
      ${many || f !== "nonfoil" ? `<button class="chip ${f === "nonfoil" ? "" : "on"}" data-fin="${p.c.id}" ${many ? "" : "disabled"}>${FINISHES.find(x => x[0] === f)?.[1] || "Normal"}</button>` : ""}
      <button class="ib" data-q="-1" data-id="${p.c.id}" aria-label="One less">${icon("remove")}</button><b style="min-width:20px;text-align:center">${n}</b><button class="ib" data-q="1" data-id="${p.c.id}" aria-label="One more">${icon("add")}</button></div>`; };
  const tog = (k, l, sub) => `<div class="togrow" style="font-weight:500;margin:10px 0"><span>${l}${sub ? `<br><small>${sub}</small>` : ""}</span><button class="cb ${st[k] ? "on" : ""}" data-tog="${k}" aria-pressed="${st[k]}"></button></div>`;
  const body = () => {
    const ps = plan(), adding = ps.filter(p => p.add), owned = ps.filter(p => !p.add), n = sum(ps), less = fits(st).filter(p => off(p.c)).reduce((t, p) => t + p.add, 0), value = ps.reduce((t, p) => t + (Cards.price(cards.get(p.c.card_id), finOf(p)) || 0) * qtyOf(p), 0);
    const bins = folders().filter(f => ["binder", "box", "trade"].includes(f.kind));
    return `<div class="shead" style="margin:-14px -18px 14px">Add ${esc(d.name)} to my collection</div>
    <div class="chips"><button class="chip ${st.mode === "missing" ? "on" : ""}" data-mode="missing">Only what I'm missing (${count("missing")})</button><button class="chip ${st.mode === "all" ? "on" : ""}" data-mode="all">The whole deck (${count("all")})</button></div>
    <p class="muted small" style="margin:8px 0 0">${st.mode === "missing" ? "Cards you already own are skipped, so nothing gets counted twice." : "Adds a new copy of every card, even ones you own. Cards already in this deck's box are skipped."}</p>
    <label class="f" style="margin-top:14px"><span>Put them in</span><select id="da_to"><option value="box" ${st.dest === "box" ? "selected" : ""}>This deck's box${d.built ? "" : " (marks the deck as built)"}</option><option value="" ${st.dest === "" ? "selected" : ""}>No binder (just the collection)</option>${bins.map(f => `<option value="${f.id}" ${st.dest === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}<option value="new" ${st.dest === "new" ? "selected" : ""}>＋ New binder…</option></select></label>
    <div class="chips">${CONDITIONS.map(x => `<button class="chip ${st.condition === x ? "on" : ""}" data-cond="${x}">${COND_SHORT[x]}</button>`).join("")}</div>
    ${has.basics ? tog("basics", "Basic lands") : ""}${has.side ? tog("side", "Sideboard") : ""}${has.others && st.mode === "missing" ? tog("others", "Count cards in my other decks as owned", "Off: this deck has its own copies of those") : ""}
    ${less ? `<p class="small">Minus ${basicsText(less)}: normal basics stay out of your collection. In this deck's box they're kept with the deck.</p>` : ""}
    ${lost.length ? `<p class="warn small">Couldn't look up ${lost.map(c => esc(c.name)).join(", ")}, so ${lost.length === 1 ? "it won't" : "they won't"} be added.</p>` : ""}
    ${adding.length ? `<div class="hd">Adding</div><div class="divs">${adding.map(row).join("")}</div>` : `<p class="good">You already own every card in this deck.</p>`}
    ${owned.length ? `<details id="da_own" ${st.open ? "open" : ""} style="margin-top:10px"><summary class="muted">Already covered (${owned.reduce((t, p) => t + p.c.qty, 0)})</summary><div class="divs">${owned.map(row).join("")}</div></details>` : ""}
    <div class="row" style="justify-content:flex-end;position:sticky;bottom:calc(-18px - var(--sab));background:var(--sheet);margin:14px -18px 0;padding:12px 18px calc(18px + var(--sab));border-top:1px solid var(--line)"><span class="grow muted">${moneyK(value)}</span><button class="btn text" data-x="1">Cancel</button><button class="btn primary" data-go="1" ${n ? "" : "disabled"}>${icon("libadd")} Add ${n} card${n === 1 ? "" : "s"}</button></div>`; };
  const sh = sheet(body(), async e => {
    const t = e.target.closest("button"); if (!t || t.disabled) return; const v = t.dataset, ps = plan();
    st.open = !!$("#da_own")?.open;
    if (v.x) return closeSheet();
    if (v.go) {
      const lines = ps.filter(p => qtyOf(p) > 0).map(p => ({ card: cards.get(p.c.card_id), qty: qtyOf(p), finish: finOf(p) }));
      closeSheet();
      let folder_id = st.dest || null; const undo = { deck: id };
      if (st.dest === "new") { const nm = await ask("New binder name"); if (!nm) return; folder_id = undo.newFolder = Store.save("folders", { name: nm, kind: "binder" }).id; }
      if (st.dest === "box") { const had = d.box_id && Store.get("folders", d.box_id); folder_id = deckBox(Store.get("decks", id)).id; if (!had) undo.newBox = folder_id; }
      const at = wishMark(); undo.lines = deckAddRun(lines, { folder_id, condition: st.condition }); undo.wish = wishSince(at);
      if (st.dest === "box") undo.prox = proxFit(id, new Set(lines.map(l => l.card.name)));
      const loose = st.dest === "box" && !Store.get("decks", id).built ? deckLoose(id) : 0;
      if (st.dest === "box" && !Store.get("decks", id).built && !loose) { Store.save("decks", { ...Store.get("decks", id), built: true }); undo.built = true; }
      snapValue(); redraw();
      return deckAddDone(id, lines.reduce((s, l) => s + l.qty, 0), folder_id, loose, undo);
    }
    if (v.mode) { st.mode = v.mode; st.qty.clear(); }
    else if (v.tog) { st[v.tog] = !st[v.tog]; st.qty.clear(); }
    else if (v.cond) st.condition = v.cond;
    else if (v.q) { const p = ps.find(x => x.c.id === v.id); if (p) st.qty.set(v.id, Math.max(0, qtyOf(p) + +v.q)); }
    else if (v.fin) { const p = ps.find(x => x.c.id === v.fin), fs = FINISHES.map(f => f[0]).filter(f => cards.get(p.c.card_id).finishes.includes(f)); st.fin.set(v.fin, fs[(fs.indexOf(finOf(p)) + 1) % fs.length]); }
    else return;
    show();
  });
  const box = sh.querySelector(".box"), show = () => { const y = box.scrollTop; box.innerHTML = body(); box.scrollTop = y; };
  sh.addEventListener("change", e => { if (e.target.id === "da_to") { st.dest = e.target.value; show(); } });
}
/** After the add: how many went where, Undo, and (cards you already owned are still in binders) finishing the deck box. */
function deckAddDone(id, n, folder_id, k, undo) {
  sheet(`<h2 style="margin-top:0">Added ${n} card${n === 1 ? "" : "s"}</h2><p class="muted">${folder_id ? `They're in ${Store.get("folders", folder_id)?.kind === "deckbox" ? `the ${esc(folderName(folder_id))} deck box` : esc(folderName(folder_id))}.` : "They're in your collection, not in a binder."}${k ? ` The deck's other ${k === 1 ? "card is" : `${k} cards are`} still tagged somewhere else. Move ${k === 1 ? "it" : "them"} into the deck box too to mark the deck as built.` : ""}</p>
    <div class="row" style="justify-content:flex-end"><button class="btn text" data-a="undo">Undo</button>${k ? `<button class="btn text" data-a="ok">Not now</button><button class="btn primary" data-a="build">Finish the deck box</button>` : `<button class="btn primary" data-a="ok">Done</button>`}</div>`, e => {
    const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return; closeSheet();
    if (a === "undo") { deckAddUndo(undo); snapValue(); toast("Undone: those cards are out of your collection again."); redraw(); }
    else if (a === "build") deckBuild(id, "mine");
  });
}
/** Collection ⋮ → Add a deck: pick which one. */
async function deckAddPick() {
  const ds = Store.rows("decks").sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
  const v = await pick("Add which deck?", [["import", "Import a deck list or link…", icon("upload")], ...ds.map(d => [d.id, `${esc(d.name)} <small class="muted">· ${fmtLabel(d.format)}</small>`, icon("decks")])], "");
  if (v === "import") { IMP.coll = true; importDeck(); } else if (v) deckToCollection(v);
}

/* Commander brackets: Wizards' rules as of the Commander Brackets Beta Update of December 14, 2026, applied to a deck.
   Where the data comes from:
   - The rules and the Game Changers list (with categories) are written out below from Wizards' announcement, so the
     app checks against the official list even when card data lags. When Wizards updates brackets, this file is what
     changes (BRACKET_RULES_DATE says which update it follows).
   - Two-card combos, mass land denial and extra-turn cards come from Commander Spellbook's bracket estimator (the
     combo database the community uses), through the app's "bracket-check" server function. Wizards doesn't publish
     lists for those. */
const BRACKET_RULES_DATE = "December 14, 2026";
const BRACKETS = { 1: "Exhibition", 2: "Battlecruiser", 3: "Clash", 4: "High-Power", 5: "Unlimited" };
const GC_CATEGORIES = {
  "Disruption": ["Aura Shards", "Braids, Cabal Minion", "Cyclonic Rift", "Drannith Magistrate", "Farewell", "Fierce Guardianship", "Force of Will", "Glacial Chasm", "Grand Arbiter Augustin IV", "Humility", "Narset, Parter of Veils", "Notion Thief", "Opposition Agent", "Orcish Bowmasters", "Teferi's Protection", "Tergrid, God of Fright", "The Tabernacle at Pendrell Vale"],
  "Tutors": ["Crop Rotation", "Demonic Consultation", "Demonic Tutor", "Enlightened Tutor", "Entomb", "Gamble", "Gifts Ungiven", "Imperial Seal", "Intuition", "Mystical Tutor", "Natural Order", "Survival of the Fittest", "Tainted Pact", "Vampiric Tutor", "Worldly Tutor"],
  "Resource Advantage": ["Bolas's Citadel", "Field of the Dead", "Griselbrand", "Jeska's Will", "Mana Drain", "Necropotence", "Rhystic Study", "Seedborn Muse", "Smothering Tithe", "Sylvan Primordial", "The One Ring"],
  "Permanent Fast Mana": ["Ancient Tomb", "Chrome Mox", "Gaea's Cradle", "Gemstone Caverns", "Grim Monolith", "Lion's Eye Diamond", "Mana Vault", "Mishra's Workshop", "Mox Amber", "Mox Diamond", "Mox Opal", "Serra's Sanctum"],
  "Combo Pieces": ["Ad Nauseam", "Displacer Kitten", "Thassa's Oracle", "Underworld Breach"],
};
const GC_OF = new Map(Object.entries(GC_CATEGORIES).flatMap(([cat, ns]) => ns.map(n => [n.toLowerCase(), cat])));
const gcCategory = name => GC_OF.get((name || "").toLowerCase()) || GC_OF.get((name || "").split(" // ")[0].toLowerCase()) || null;

/** Spellbook results per deck, kept until the deck's card list changes. */
const BK = { cache: (() => { try { return JSON.parse(localStorage.getItem("bracketCache") || "{}"); } catch { return {}; } })(), busy: new Set() };
const deckSig = cs => "v5|" + cs.map(c => `${c.board === "commander" ? "C:" : ""}${c.name}`).sort().join("|");     // v5: the full list of what each combo does
async function bracketCheck(d, cs, force = false) {
  const sig = deckSig(cs), hit = BK.cache[d.id];
  if (!force && hit && hit.sig === sig) return hit;
  if (BK.busy.has(d.id) || !Sync.sb) return hit || null;
  BK.busy.add(d.id);
  try {
    const main = cs.filter(c => c.board === "main").map(c => c.name), commanders = cs.filter(c => c.board === "commander").map(c => c.name);
    const { data, error } = await Sync.sb.functions.invoke("bracket-check", { body: { main, commanders } });
    const res = error || data?.error ? { sig, error: data?.error || error?.message || "unknown error", at: Date.now() } : { sig, ...data, at: Date.now() };
    BK.cache[d.id] = res; try { localStorage.setItem("bracketCache", JSON.stringify(BK.cache)); } catch { /* full */ }
    return res;
  } catch (e) { return { sig, error: String(e.message || e) }; }
  finally { BK.busy.delete(d.id); if (route.v === "deck" && route.arg === d.id && ["info", "suggest"].includes(DV.tab)) redrawBehind(); }
}
/** The estimate: the lowest bracket the deck's contents allow, with every reason. Brackets 1 and 2 differ by intent,
    not contents, so a deck with nothing flagged shows "1–2". */
function bracketEstimate(d, cs, sb) {
  const counted = cs.filter(c => c.board === "main" || c.board === "commander");
  const gcs = counted.map(c => ({ name: c.name, cat: gcCategory(c.name) })).filter(x => x.cat);
  const fast = gcs.filter(x => x.cat === "Permanent Fast Mana");
  const flagged = sb && !sb.error ? sb.cards || [] : [];
  const mldCards = flagged.filter(c => c.mld).map(c => c.name), extra = flagged.filter(c => c.extraTurn).map(c => c.name);
  const combos = sb && !sb.error ? sb.combos || [] : [];
  const two = combos.filter(c => c.twoCard), maybeTwo = combos.filter(c => !c.twoCard && c.arguablyTwoCard), mldCombos = combos.filter(c => c.mld);
  const rest = combos.filter(c => !c.twoCard && !c.arguablyTwoCard), otherTwo = rest.filter(c => c.cards.length <= 2),
    three = rest.filter(c => c.cards.length === 3), four = rest.filter(c => c.cards.length >= 4);
  const why = []; let b = 1;
  const at = (n, text) => { why.push({ n, text }); if (n > b) b = n; };
  if (gcs.length) at(gcs.length > 6 ? 5 : gcs.length > 3 ? 4 : 3, `${gcs.length} Game Changer${gcs.length > 1 ? "s" : ""} (Clash allows 3, High-Power 6)`);
  if (fast.length) at(fast.length > 3 ? 5 : 4, `${fast.length} fast-mana Game Changer${fast.length > 1 ? "s" : ""} (none in Clash, up to 3 in High-Power)`);
  if (two.length) at(4, `${two.length} two-card combo${two.length > 1 ? "s" : ""} (none allowed in Brackets 1–3)`);
  if (extra.length > 1) at(4, `${extra.length} extra-turn cards (Brackets 1–3: no intent to take more than one extra turn)`);
  if (mldCards.length || mldCombos.length) at(5, `Mass land denial (only allowed in Unlimited)`);
  const label = b === 1 ? "1–2" : String(b), name = b === 1 ? `${BRACKETS[1]} / ${BRACKETS[2]}` : BRACKETS[b];
  return { b, label, name, why, gcs, fast, two, maybeTwo, otherTwo, three, four, mldCards, mldCombos, extra };
}
/** No complete combo in the deck: say so (an empty page looks like the check broke) and list the cards that would finish
    one, the ones you own first, then real wins and loops, then how many people play it. One line per missing card. */
function comboNear(sb, cds = []) {
  const by = new Map(), worth = x => typeof cpWorth === "function" ? cpWorth({ ...x, hard: x.results.some(r => CP_HARD_WIN.test(r)) }) : 1;
  for (const x of sb?.almost || []) { const n = x.missing?.[0]; if (!n || !x.results?.length) continue;
    const row = { name: n, own: ownedCount(n) || ownedCount(n.split(" // ")[0]), with: x.cards.filter(c => c !== n), results: x.results, id: x.id, worth: worth(x), pop: x.popularity || 0, more: 0 }, had = by.get(n);
    if (!had) by.set(n, row); else if (row.worth > had.worth) by.set(n, { ...row, more: had.more + 1 }); else had.more++; }
  // the loops Spellbook doesn't list: would a second "return another artifact" creature finish one?
  const have = new Set(cds.map(c => c.name));
  if (typeof cpArtifactLoops === "function") for (const c of CP_ART_BACK) { if (have.has(c.name)) continue;
    const l = cpArtifactLoops([...cds, c]).filter(x => x.cards.includes(c.name)).sort((a, b) => CP_HARD_WIN.test(b.results[0]) - CP_HARD_WIN.test(a.results[0]) || a.cards.length - b.cards.length)[0];
    if (l) by.set(c.name, { name: c.name, own: ownedCount(c.name), with: l.cards.filter(n => n !== c.name), results: l.results, id: null, worth: CP_HARD_WIN.test(l.results[0]) ? 1 : 0.6, pop: 1e6, more: 0 }); }
  return [...by.values()].filter(x => x.worth >= 0.6).sort((a, b) => (b.own > 0) - (a.own > 0) || b.worth - a.worth || b.pop - a.pop);
}
function comboNoneCard(d, cs, sb) {
  if (!sb || sb.error || sb.comboSearch === "failed" || sb.combos?.length || (typeof cpWins === "function" && cpWins(d, cs).wins.length)) return "";
  const near = comboNear(sb, cs.map(c => DV.cards.get(c.card_id)).filter(Boolean)).slice(0, 5);
  return `<div class="bsec gray">Combos <span class="bn">0</span><div class="bsub">No complete infinite combo in this list.${near.length ? " One card would finish these:" : ""}</div></div>${near.map(x => `<div class="li" style="padding:8px 0;align-items:flex-start"><div class="grow"><div class="t1" style="white-space:normal">Add ${esc(x.name)}${x.own ? ` <span class="tag" style="margin:0">you own ${x.own}</span>` : ""}</div>
      <div class="t2" style="white-space:normal">with ${x.with.map(esc).join(" + ")}: ${x.results.slice(0, 2).map(esc).join(" · ")}</div></div>${x.id ? `<a class="ib" href="https://commanderspellbook.com/combo/${encodeURIComponent(x.id)}/" target="_blank" rel="noopener" title="How this combo works">${icon("info")}</a>` : ""}</div>`).join("")}`;
}
function bracketCard(d, cs) {
  const sb = BK.cache[d.id]?.sig === deckSig(cs) ? BK.cache[d.id] : null;
  if (!sb && navigator.onLine !== false) bracketCheck(d, cs);
  const e = bracketEstimate(d, cs, sb), list = xs => xs.map(esc).join(", ");
  const comboLine = c => `<div class="li" style="padding:8px 0;align-items:flex-start"><div class="grow"><div class="t1" style="white-space:normal">${c.cards.map(esc).join(" + ")}${c.needs?.length ? ` <span class="muted">+ ${c.needs.map(esc).join(", ")}</span>` : ""}</div>
      <div class="t2" style="white-space:normal">${c.results.slice(0, 5).map(esc).join(" · ")}${c.speed != null ? ` · speed ${c.speed}` : ""}</div></div>${c.id ? `<a class="ib" href="https://commanderspellbook.com/combo/${encodeURIComponent(c.id)}/" target="_blank" rel="noopener">${icon("info")}</a>` : ""}</div>`;
  const status = !sb ? `<span class="spinner" style="width:14px;height:14px;border-width:2px"></span> checking combos and land denial…`
    : sb.error ? `<span class="warn">Couldn't check combos and land denial (${esc(sb.error)}). Showing Game Changers only.</span>`
    : `Combos (all sizes) and land denial checked ${new Date(sb.checkedAt || sb.at).toLocaleDateString()}`;
  return `<div class="card-s"><div class="row"><div class="t grow" style="margin:0">Bracket <small>(estimate)</small></div><button class="ib" onclick="bracketRecheck('${d.id}')" title="Check again">${icon("sync")}</button></div>
    <div style="text-align:center;font-size:24px;font-weight:600;margin:8px 0 10px">${e.label} <span class="muted" style="font-weight:400">${e.name}</span></div>
    ${e.why.length ? `<div class="otext" style="font-size:14.5px">${e.why.map(w => `<div>• ${esc(w.text)} → at least ${w.n} ${BRACKETS[w.n]}</div>`).join("")}</div>` : `<div class="otext" style="font-size:14.5px">Nothing here pushes it past Battlecruiser. Exhibition vs Battlecruiser is about your deck's intent.</div>`}
    ${e.gcs.length ? `<div class="bsec gold">Game Changers <span class="bn">${e.gcs.length}</span></div><div class="small">${Object.keys(GC_CATEGORIES).map(cat => { const xs = e.gcs.filter(x => x.cat === cat); return xs.length ? `<div><span class="muted">${cat}:</span> <span class="warn">${list(xs.map(x => x.name))}</span></div>` : ""; }).join("")}</div>` : ""}
    ${e.two.length ? `<div class="bsec red">Two-card combos <span class="bn">${e.two.length}</span></div>${e.two.map(comboLine).join("")}` : ""}
    ${e.maybeTwo.length ? `<div class="bsec gold">Arguably two-card <span class="bn">${e.maybeTwo.length}</span><div class="bsub">need something common, e.g. a sac outlet</div></div>${e.maybeTwo.map(comboLine).join("")}` : ""}
    ${e.three.length ? `<div class="bsec teal">3-card combos <span class="bn">${e.three.length}</span><div class="bsub">don't change the bracket, but they count in the power level below</div></div>${e.three.map(comboLine).join("")}` : ""}
    ${e.four.length ? `<div class="bsec blue">4+ card combos <span class="bn">${e.four.length}</span><div class="bsub">don't change the bracket, but they count in the power level below</div></div>${e.four.map(comboLine).join("")}` : ""}
    ${e.otherTwo.length ? `<div class="bsec gray">Other 2-card combos <span class="bn">${e.otherTwo.length}</span><div class="bsub">Commander Spellbook doesn't count these toward brackets</div></div>${e.otherTwo.map(comboLine).join("")}` : ""}
    ${comboNoneCard(d, cs, sb)}
    ${sb && !sb.error && sb.comboSearch === "failed" ? `<div class="small warn" style="margin-top:8px">Couldn't search for 3+ card combos this time. Tap ⟳ to try again.</div>` : ""}
    ${e.mldCards.length || e.mldCombos.length ? `<div class="bsec red">Mass land denial</div><div class="small warn">${list([...e.mldCards, ...e.mldCombos.map(c => c.cards.join(" + "))])}</div>` : ""}
    ${e.extra.length ? `<div class="bsec gold">Extra-turn cards <span class="bn">${e.extra.length}</span></div><div class="small">${list(e.extra)}${e.extra.length === 1 ? ` <span class="muted">(one is fine in every bracket)</span>` : ""}</div>` : ""}
    <div class="muted small bfoot">${status}<br>Rules: Wizards' Commander Brackets update, ${BRACKET_RULES_DATE}. Combos and land denial: Commander Spellbook. A guide for rule 0 talks, not a verdict.</div></div>`;
}
async function bracketRecheck(id) { const d = Store.get("decks", id); delete BK.cache[id]; redraw(); await bracketCheck(d, deckCards(id), true); }

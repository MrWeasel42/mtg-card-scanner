/* Commander brackets: Wizards' rules as of the Commander Brackets Beta Update of December 14, 2026, applied to a deck.
   Where the data comes from:
   - The rules and the Game Changers list (with categories) are written out below from Wizards' announcement, so the
     app checks against the official list even when card data lags. When Wizards updates brackets, this file is what
     changes (BRACKET_RULES_DATE says which update it follows).
   - Two-card combos, mass land denial and extra-turn cards come from Commander Spellbook's bracket estimator (the
     combo database the community uses), through the app's "bracket-check" server function. Wizards doesn't publish
     lists for those. */
const BRACKET_RULES_DATE = "December 14, 2026";
/* The rest of Wizards' chart: what players expect and how many turns of setup they count on before losing. That's about how
   a deck plays, which a card list can't prove, so the app shows it as a question and never as a hard rule. */
const BRACKET_EXPECT = {
  1: { turns: 9, play: "flexible rules and theme decks that give up power for flavor or novelty" },
  2: { turns: 8, play: "low-pressure, proactive games, with wins that build up over several turns" },
  3: { turns: 7, play: "consistent game plans and regular disruption, turning a strong board into a win in a turn or two" },
  4: { turns: 5, play: "explosive decks that can win from little or no board" },
  5: { turns: 0, play: "turbo-charged decks with thin margins for error, where the game could end on any turn" },
};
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
const deckSig = cs => "v7|" + cs.map(c => `${c.board === "commander" ? "C:" : ""}${c.name}`).sort().join("|");     // v7: combos say which piece the deck lacks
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
/** The combos the deck can really do. Some need more than their named cards ("a permanent castable for {C}"), and Commander
    Spellbook lists them whether or not the deck has such a card; lacks = the ones nothing in this deck fills. */
const bkCombos = sb => sb && !sb.error ? (sb.combos || []).filter(c => !c.lacks?.length) : [];
const bkLacking = sb => sb && !sb.error ? (sb.combos || []).filter(c => c.lacks?.length) : [];
/* The chart: no two-card combos "that create a loop, lock, or win" in Brackets 1–3, however late they come together (the old
   "before turn six" wording is gone). So what the combo does decides, not only whether Commander Spellbook calls it a clear
   two-card combo: it marks Exquisite Blood + Sanguine Bond as a judgment call. */
const BK_TURNS = /\btakes? (an|two|three|x) extra turns?/i;
const BK_THEIR_TURN = /after that turn, that player takes an extra turn/gi;       // Emrakul, the Promised End: the opponent gets it, so it isn't yours
const BK_LOOP = /infinite|win the game|lose the game|each opponent loses|^lock\b|\block$/i, BK_BIG = /win the game|lose the game|infinite (damage|life ?loss|mill\b|[^,]*(mana|card draw|turns|combat|tokens?|etb|ltb|death|storm|magecraft|landfall))|\block\b/i;
/** "yes": counts for the bracket. "maybe": needs a third piece, or only loops into something minor after extra setup. null: no. */
function bkTwoCard(c) {
  if (c.twoCard) return "yes";
  const ends = !!c.lock || (c.results || []).some(r => BK_LOOP.test(r));
  if (!ends || (c.cards || []).length > 2) return c.arguablyTwoCard ? "maybe" : null;
  if (c.needs?.length || c.cards.length < 2) return "maybe";
  return !c.setup || c.lock || c.results.some(r => BK_BIG.test(r)) ? "yes" : "maybe";
}
/** The estimate: the lowest bracket the deck's contents allow, with every reason. Brackets 1 and 2 differ by intent,
    not contents, so a deck with nothing flagged shows "1–2". */
function bracketEstimate(d, cs, sb) {
  const counted = cs.filter(c => c.board === "main" || c.board === "commander");
  const gcs = counted.map(c => ({ name: c.name, cat: gcCategory(c.name) })).filter(x => x.cat);
  const fast = gcs.filter(x => x.cat === "Permanent Fast Mana");
  const flagged = sb && !sb.error ? sb.cards || [] : [], uniq = xs => [...new Set(xs)];
  const mldCards = flagged.filter(c => c.mld).map(c => c.name), maybeMld = flagged.filter(c => c.maybeMld && !c.mld).map(c => c.name);
  // extra turns: Commander Spellbook only speaks up from the second card on, so the cards' own text is read too
  const extra = uniq(counted.filter(c => { const t = DV.cards?.get(c.card_id)?.oracleText || "", mine = t.replace(BK_THEIR_TURN, "");
    return BK_TURNS.test(mine) || (mine === t && flagged.some(f => f.extraTurn && (f.name === c.name || f.name === c.name.split(" // ")[0]))); }).map(c => c.name));
  const combos = bkCombos(sb), is = new Map(combos.map(c => [c, bkTwoCard(c)]));
  const two = combos.filter(c => is.get(c) === "yes"), maybeTwo = combos.filter(c => is.get(c) === "maybe"), mldCombos = combos.filter(c => c.mld), turnLoops = combos.filter(c => c.extraTurn || (c.results || []).some(r => /infinite (extra )?turns/i.test(r)));
  const rest = combos.filter(c => !is.get(c)), otherTwo = rest.filter(c => c.cards.length <= 2),
    three = rest.filter(c => c.cards.length === 3), four = rest.filter(c => c.cards.length >= 4);
  const s = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`, mld = mldCards.length + mldCombos.length, known = !!sb && !sb.error, combosKnown = known && sb.comboSearch !== "failed";
  // the chart, line by line: what the deck has, the lowest bracket that allows it, and the limits
  const rules = [
    { k: "Game Changers", n: gcs.length, min: gcs.length > 6 ? 5 : gcs.length > 3 ? 4 : gcs.length ? 3 : 1, limit: "0 in Brackets 1–2, up to 3 in Clash, up to 6 in High-Power", text: s(gcs.length, "Game Changer") },
    { k: "Permanent Fast Mana", n: fast.length, min: fast.length > 3 ? 5 : fast.length ? 4 : 1, limit: "0 through Clash, up to 3 in High-Power", text: s(fast.length, "Permanent Fast Mana Game Changer") },
    { k: "Two-card combos", n: two.length, min: two.length ? 4 : 1, limit: "none that loop, lock or win through Clash", text: s(two.length, "two-card combo"), known: known && (combosKnown || two.length > 0) },
    { k: "Extra turns", n: extra.length, min: extra.length > 1 || turnLoops.length ? 4 : 1, limit: "up to 1 you plan on through Clash", text: turnLoops.length && extra.length < 2 ? "a combo that takes extra turns over and over" : s(extra.length, "extra-turn card"), known: known || extra.length > 1 },
    { k: "Mass land denial", n: mld, min: mld ? 5 : 1, limit: "none through High-Power", text: "mass land denial", known },
  ].map(r => ({ known: true, ...r }));
  const b = Math.max(...rules.map(r => r.min)), why = rules.filter(r => r.min > 1).map(r => ({ n: r.min, text: `${r.text} (${r.limit})` }));
  const top = rules.filter(r => r.min === b && b > 1), below = Math.max(...rules.filter(r => r.min < b).map(r => r.min), 1);
  // one rule alone holding the deck up: say where it would land without it
  const without = top.length === 1 && b > 3 ? { what: top[0].k === "Mass land denial" ? "the mass land denial" : top[0].k === "Two-card combos" ? "the two-card combos" : null, n: below } : null;
  const label = b === 1 ? "1–2" : String(b), name = b === 1 ? `${BRACKETS[1]} / ${BRACKETS[2]}` : BRACKETS[b];
  return { b, label, name, why, rules, without: without?.what ? without : null, gcs, fast, two, maybeTwo, otherTwo, three, four, mldCards, maybeMld, mldCombos, extra, turnLoops };
}
/** How it plays, against the chart's "players expect" column. The power score is the only hint the app has, so it's worded as one. */
function bracketFeel(e, p) {
  const X = BRACKET_EXPECT, b = e.b === 1 ? 2 : e.b, turns = n => X[n].turns ? `around ${X[n].turns} turns of setup before losing` : "a game that could end on any turn";
  const like = p?.power == null || !p.combosChecked ? null : p.power >= 8.5 ? 5 : p.power >= 7 ? 4 : p.power >= 5 ? 3 : p.power >= 3 ? 2 : 1;
  const hint = like == null ? "" : like > b ? `Its power score (${p.power.toFixed(1)}) reads more like ${like} ${BRACKETS[like]}: ${turns(like)}. Worth telling the table.`
    : like < b && b > 3 ? `Its power score (${p.power.toFixed(1)}) reads more like ${like} ${BRACKETS[like]}, so the rules put it here, not its speed. Tables can agree to play it lower.` : "";
  return { text: `${e.b === 1 ? `Battlecruiser players expect ${X[2].play}: ${turns(2)}. Exhibition is for ${X[1].play}: ${turns(1)}.` : `Players expect ${X[b].play}${X[b].turns ? `: ${turns(b)}` : ""}.`}`, hint,
    ask: b < 5 ? `Does it usually win sooner than about turn ${X[b].turns}? Then call it a bracket higher.` : "Built to beat the cEDH metagame? Then say cEDH." };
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
  if (!sb || sb.error || sb.comboSearch === "failed" || bkCombos(sb).length || (typeof cpWins === "function" && cpWins(d, cs).wins.length)) return "";
  const near = comboNear(sb, cs.map(c => DV.cards.get(c.card_id)).filter(Boolean)).slice(0, 5);
  return `<div class="bsec gray">Combos <span class="bn">0</span><div class="bsub">No complete infinite combo in this list.${near.length ? " One card would finish these:" : ""}</div></div>${near.map(x => `<div class="li" style="padding:8px 0;align-items:flex-start"><div class="grow"><div class="t1" style="white-space:normal">Add ${esc(x.name)}${x.own ? ` <span class="tag" style="margin:0">you own ${x.own}</span>` : ""}</div>
      <div class="t2" style="white-space:normal">with ${x.with.map(esc).join(" + ")}: ${x.results.slice(0, 2).map(esc).join(" · ")}</div></div>${x.id ? `<a class="ib" href="https://commanderspellbook.com/combo/${encodeURIComponent(x.id)}/" target="_blank" rel="noopener" title="How this combo works">${icon("info")}</a>` : ""}</div>`).join("")}`;
}
function bracketCard(d, cs) {
  const sb = BK.cache[d.id]?.sig === deckSig(cs) ? BK.cache[d.id] : null;
  if (!sb && navigator.onLine !== false) bracketCheck(d, cs);
  const e = bracketEstimate(d, cs, sb), feel = bracketFeel(e, typeof deckPower === "function" ? deckPower(d, cs) : null), list = xs => xs.map(esc).join(", ");
  const comboLine = c => `<div class="li" style="padding:8px 0;align-items:flex-start"><div class="grow"><div class="t1" style="white-space:normal">${c.cards.map(esc).join(" + ")}${c.needs?.length ? ` <span class="muted">+ ${c.needs.map(esc).join(", ")}</span>` : ""}</div>
      <div class="t2" style="white-space:normal">${c.results.slice(0, 5).map(esc).join(" · ")}</div>${c.setup ? `<div class="t2 muted" style="white-space:normal">Needs: ${esc(c.setup.replace(/\s*\n\s*/g, " "))}</div>` : ""}</div>${c.id ? `<a class="ib" href="https://commanderspellbook.com/combo/${encodeURIComponent(c.id)}/" target="_blank" rel="noopener">${icon("info")}</a>` : ""}</div>`;
  const status = !sb ? `<span class="spinner" style="width:14px;height:14px;border-width:2px"></span> checking combos and land denial…`
    : sb.error ? `<span class="warn">Couldn't check combos and land denial (${esc(sb.error)}). Showing Game Changers only.</span>`
    : `Combos (all sizes) and land denial checked ${new Date(sb.checkedAt || sb.at).toLocaleDateString()}`;
  return `<div class="card-s"><div class="row"><div class="t grow" style="margin:0">Bracket <small>(estimate)</small></div><button class="ib" onclick="bracketRecheck('${d.id}')" title="Check again">${icon("sync")}</button></div>
    <div style="text-align:center;font-size:24px;font-weight:600;margin:8px 0 10px">${e.label} <span class="muted" style="font-weight:400">${e.name}</span></div>
    <div class="bkr">${e.rules.map(r => `<div class="${r.min > 1 ? r.min === e.b ? "top" : "up" : ""}"><b>${r.known ? r.n : sb ? "?" : "…"}</b><span>${r.k}<small>${r.limit}</small></span><i>${!r.known ? "" : r.min > 1 ? `at least ${r.min}` : "✓ any"}</i></div>`).join("")}</div>
    ${e.b === 1 ? `<div class="small muted">Nothing here pushes it past Battlecruiser. Exhibition or Battlecruiser is up to how you built it.</div>` : ""}${e.without ? `<div class="small muted">Without ${e.without.what} it would be ${e.without.n === 1 ? "1–2" : `${e.without.n} ${BRACKETS[e.without.n]}`}.</div>` : ""}
    <div class="bsec teal">How it should play <div class="bsub">a question for you, not a rule the app can check</div></div><div class="small">${esc(feel.text)} ${esc(feel.ask)}${feel.hint ? `<div style="margin-top:6px" class="warn">${esc(feel.hint)}</div>` : ""}</div>
    ${e.gcs.length ? `<div class="bsec gold">Game Changers <span class="bn">${e.gcs.length}</span></div><div class="small">${Object.keys(GC_CATEGORIES).map(cat => { const xs = e.gcs.filter(x => x.cat === cat); return xs.length ? `<div><span class="muted">${cat}:</span> <span class="warn">${list(xs.map(x => x.name))}</span></div>` : ""; }).join("")}</div>` : ""}
    ${e.two.length ? `<div class="bsec red">Two-card combos <span class="bn">${e.two.length}</span><div class="bsub">they loop, lock or win, so Brackets 1–3 are out</div></div>${e.two.map(comboLine).join("")}` : ""}
    ${e.maybeTwo.length ? `<div class="bsec gold">Borderline two-card combos <span class="bn">${e.maybeTwo.length}</span><div class="bsub">need another piece or some setup, so they don't set the bracket. Your call.</div></div>${e.maybeTwo.map(comboLine).join("")}` : ""}
    ${e.three.length ? `<div class="bsec teal">3-card combos <span class="bn">${e.three.length}</span><div class="bsub">don't change the bracket, but they count in the power level below</div></div>${e.three.map(comboLine).join("")}` : ""}
    ${e.four.length ? `<div class="bsec blue">4+ card combos <span class="bn">${e.four.length}</span><div class="bsub">don't change the bracket, but they count in the power level below</div></div>${e.four.map(comboLine).join("")}` : ""}
    ${e.otherTwo.length ? `<div class="bsec gray">Other 2-card combos <span class="bn">${e.otherTwo.length}</span><div class="bsub">they don't loop, lock or win, so they don't change the bracket</div></div>${e.otherTwo.map(comboLine).join("")}` : ""}
    ${bkLacking(sb).length ? `<div class="bsec gray">Combos missing a piece <span class="bn">${bkLacking(sb).length}</span><div class="bsub">they need one more kind of card, and nothing else in this deck is one, so they don't count</div></div>${bkLacking(sb).map(comboLine).join("")}` : ""}
    ${comboNoneCard(d, cs, sb)}
    ${sb && !sb.error && sb.comboSearch === "failed" ? `<div class="small warn" style="margin-top:8px">Couldn't search for 3+ card combos this time. Tap ⟳ to try again.</div>` : ""}
    ${e.mldCards.length || e.mldCombos.length ? `<div class="bsec red">Mass land denial</div><div class="small warn">${list([...e.mldCards, ...e.mldCombos.map(c => c.cards.join(" + "))])}</div><div class="small muted">Cards that destroy, tap down or change the mana of lots of lands.</div>` : ""}
    ${e.maybeMld.length ? `<div class="bsec gold">Maybe land denial <span class="bn">${e.maybeMld.length}</span><div class="bsub">depends on how you use it, so it doesn't set the bracket</div></div><div class="small">${list(e.maybeMld)}</div>` : ""}
    ${e.extra.length ? `<div class="bsec gold">Extra-turn cards <span class="bn">${e.extra.length}</span></div><div class="small">${list(e.extra)}${e.extra.length === 1 ? ` <span class="muted">(one is fine in every bracket, unless you plan to reuse it)</span>` : ""}</div>` : ""}
    <div class="muted small bfoot">${status}<br>Rules: Wizards' Commander Brackets update, ${BRACKET_RULES_DATE}. Combos and land denial: Commander Spellbook; the app applies the chart to them. A guide for rule 0 talks, not a verdict.</div></div>`;
}
async function bracketRecheck(id) { const d = Store.get("decks", id); delete BK.cache[id]; redraw(); await bracketCheck(d, deckCards(id), true); }

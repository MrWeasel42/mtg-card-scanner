/* Combo plan: how a deck actually wins when it's a combo deck.
   cEDH decks don't win through themes; they win on the spot with a compact combo (Thassa's Oracle + Demonic Consultation /
   Tainted Pact, Underworld Breach + Lion's Eye Diamond + Brain Freeze, infinite mana…) and everything else is there to
   find that combo fast and stop everyone else. So a deck only reads as cEDH when it has a win line AND is built to
   assemble it every game: lots of tutors that can reach the pieces, fast mana, cheap or free interaction, a low curve.
   Having Thassa's Oracle and Consultation alone doesn't make a deck cEDH.
   Combos come from Commander Spellbook (bracket-check edge function, BK cache). */
"use strict";

const CP_WIN = /win the game|infinite damage|infinite life ?loss|infinite lifeloss|infinite mill|lose the game|each opponent loses|infinite (colorless |colored )?mana|infinite (storm|magecraft|cast|etb|ltb|death|self-mill|draw)/i;
const CP_HARD_WIN = /win the game|infinite damage|infinite life ?loss|infinite lifeloss|infinite mill|lose the game|each opponent loses/i;
const cpShort = n => n.split(" // ")[0].split(",")[0];
const cpType = cd => { const tl = (cd?.typeLine || "").split(" // ")[0]; return ["Instant", "Sorcery", "Artifact", "Creature", "Enchantment", "Planeswalker", "Land"].filter(x => tl.includes(x)).map(x => x.toLowerCase()); };

/** What a tutor can find: "any", or card types. Land tutors don't count (they don't find combo pieces). */
function cpReach(cd) {
  const t = (cd.oracleText || "").toLowerCase(), name = cd.name || "";
  if (/^(Demonic Consultation|Tainted Pact)/.test(name)) return null;                       // combo pieces, not tutors
  if (/^(Gamble|Wishclaw Talisman|Lim-Dûl's Vault|Intuition|Beseech the Mirror)/.test(name)) return new Set(["any"]);
  const m = t.match(/search your library for (?:a|an|up to \w+|any number of|two|three)? ?([^.]*?)cards?\b/);
  if (!m || /\bland\b|basic/.test(m[1])) return /\btransmute\b/.test(t) ? new Set(["any"]) : null;
  if (!m[1].trim() || /^(different |nonland )?$/.test(m[1].trim())) return new Set(["any"]);
  const s = new Set(["instant", "sorcery", "artifact", "creature", "enchantment", "planeswalker"].filter(x => m[1].includes(x)));
  return s.size ? s : new Set(["any"]);
}

/** The deck's combo plan, from what's cached (call cpEnsure to fetch). null while unknown. */
function comboPlan(d, cs) {
  const sb = BK.cache[d.id]; if (!sb || sb.sig !== deckSig(cs) || sb.error) return null;
  const rows = cs.filter(c => c.board === "main" || c.board === "commander").map(c => ({ c, cd: DV.cards.get(c.card_id) })).filter(r => r.cd);
  const byName = new Map(rows.map(r => [r.c.name, r])); for (const r of rows) byName.set(r.c.name.split(" // ")[0], r);
  const cmdNames = new Set(rows.filter(r => r.c.board === "commander").map(r => r.c.name));
  const nonland = rows.filter(r => !/Land/.test((r.cd.typeLine || "").split(" // ")[0]));
  // tutors and what they can find
  const tutors = nonland.map(r => ({ r, reach: cpReach(r.cd) })).filter(x => x.reach);
  const waysTo = name => { const r = byName.get(name) || byName.get(name.split(" // ")[0]); if (!r || cmdNames.has(r.c.name)) return Infinity;
    const ty = cpType(r.cd); return tutors.filter(x => x.r !== r && (x.reach.has("any") || ty.some(t => x.reach.has(t)))).length; };
  // win lines, grouped so alternatives read as one line ("Thassa's Oracle + Demonic Consultation or Tainted Pact")
  const wins = (sb.combos || []).filter(x => x.cards?.length && x.results?.some(r => CP_WIN.test(r)));
  const groups = [];
  for (const w of wins) {
    const set = w.cards.slice().sort(), g = groups.find(g => g.size === set.length && g.combos.some(o => o.filter(n => set.includes(n)).length >= set.length - 1));
    if (g) g.combos.push(set), g.hard ||= w.results.some(r => CP_HARD_WIN.test(r)), g.results.push(...w.results);
    else groups.push({ size: set.length, combos: [set], hard: w.results.some(r => CP_HARD_WIN.test(r)), results: [...w.results] });
  }
  for (const g of groups) {
    const all = [...new Set(g.combos.flat())], core = all.filter(n => g.combos.every(c => c.includes(n))), alt = all.filter(n => !core.includes(n));
    g.core = core; g.alt = alt; g.pieces = all;
    g.text = core.map(cpShort).join(" + ") + (alt.length ? ` + ${alt.map(cpShort).join(" or ")}` : "");
    const need = core.filter(n => !cmdNames.has(n));
    g.ways = need.length ? Math.min(...need.map(waysTo)) : 99;                              // the hardest core piece to find
    g.findAny = new Set(tutors.filter(x => g.pieces.some(n => { const r = byName.get(n) || byName.get(n.split(" // ")[0]); return r && !cmdNames.has(r.c.name) && (x.reach.has("any") || cpType(r.cd).some(t => x.reach.has(t))); })).map(x => x.r.c.name)).size;
    g.results = [...new Set(g.results)].slice(0, 3);
    g.score = (g.hard ? 6 : 2) + (5 - Math.min(4, g.size)) * 2 + Math.min(g.findAny, 12) * 0.4 + g.alt.length * 0.5 + g.combos.length * 0.2;
  }
  groups.sort((a, b) => b.score - a.score);
  // how the rest of the deck is built
  const roles = nonland.map(r => ({ r, k: cardRoles(r.cd), t: (r.cd.oracleText || "").toLowerCase(), mv: r.cd.manaValue || 0 }));
  const fast = roles.filter(x => x.k.fast || (/^(Instant|Sorcery)/.test(x.r.cd.typeLine || "") && /add \{[wubrgc]\}\{[wubrgc]\}/.test(x.t))).length;
  const free = /rather than pay this spell's mana cost|without paying its mana cost|exile an? [^.]* card from your hand|pay 4 life|\{0\}/;
  const cheapInt = roles.filter(x => (x.k.counter || x.k.removal || /counter target|change the target|redirect|return target (spell|nonland permanent|creature)|can't be countered/.test(x.t)) && (x.mv <= 2 || free.test(x.t))).length;
  const avgMV = nonland.length ? nonland.reduce((s, r) => s + (r.cd.manaValue || 0), 0) / nonland.length : 0;
  const lands = rows.filter(r => /Land/.test((r.cd.typeLine || "").split(" // ")[0])).reduce((s, r) => s + (r.c.qty || 1), 0);
  const P = typeof deckPower === "function" ? deckPower(d, cs) : null, p = P && !P.loading ? P.power : null;
  const best = groups[0];
  const m = { tutors: tutors.length, fast, cheapInt, avgMV: Math.round(avgMV * 100) / 100, lands, power: p };
  // the verdict: cEDH only when the deck is built to assemble a compact win every game
  const need = [];
  if (!best) need.push("no combo that wins the game");
  else { if (best.size > 3) need.push(`its best line takes ${best.size} cards`); if (best.findAny < 5) need.push(`only ${best.findAny} tutor${best.findAny === 1 ? "" : "s"} can find a piece`); }
  if (tutors.length < 6) need.push(`${tutors.length} tutors (cEDH decks run about 9)`);
  if (fast < 5) need.push(`${fast} fast mana pieces`);
  if (cheapInt < 6) need.push(`${cheapInt} cheap or free interaction`);
  if (avgMV > 2.6) need.push(`average mana value ${m.avgMV} (cEDH is about 2.2)`);
  if (p != null && p < 8.5) need.push(`power ${p.toFixed(1)}`);
  const verdict = !best ? "none" : !need.length ? "cedh" : (best.hard && best.size <= 3 && tutors.length >= 4 && (p ?? 0) >= 7) ? "combo" : "has";
  return { lines: groups.slice(0, 4), m, verdict, need, have: wins.length };
}

/** Fetch the combo check if it isn't cached, then redraw. */
function cpEnsure(d, cs) {
  const sb = BK.cache[d.id]; if (sb && sb.sig === deckSig(cs)) return;
  // already running (the Info tab started it): bracketCheck redraws when it lands. Asking again here froze the page.
  if (cpEnsure.busy === d.id || BK.busy.has(d.id)) return; cpEnsure.busy = d.id;
  bracketCheck(d, cs).finally(() => { cpEnsure.busy = null; });
}

/** The "How it wins" card for combo decks. */
function cpCard(d, cs) {
  const C = comboPlan(d, cs); if (!C || !C.lines.length) return "";
  const head = C.verdict === "cedh" ? `<b>cEDH combo deck.</b> It's built to assemble a win on the spot: everything else finds the combo, speeds it up, or stops other players.`
    : C.verdict === "combo" ? `<b>High-power combo deck.</b> It has a compact win, but isn't fully built to assemble it every game yet: ${esc(C.need.slice(0, 3).join(", "))}.`
    : `<b>Has ${C.have === 1 ? "a combo" : "combos"}, but isn't a combo deck.</b> ${esc(C.need.slice(0, 3).join(", "))}. That's fine: it's a backup win, not the plan.`;
  const line = (g, i) => `<div style="padding:7px 0"><b>${i === 0 ? "Main win" : "Backup"}:</b> ${esc(g.text)} <span class="muted small">· ${g.size} cards · ${g.findAny} tutor${g.findAny === 1 ? "" : "s"} can find a piece · ${esc(g.results.slice(0, 2).join(", "))}</span></div>`;
  const show = C.verdict === "has" ? C.lines.slice(0, 1) : C.lines.slice(0, 3);
  return `<div class="card-s" style="margin-top:10px"><div class="t" style="text-align:left">How it wins</div><div class="small">${head}</div><div class="divs">${show.map(line).join("")}</div>
    <div class="muted small" style="margin-top:8px">${C.m.tutors} tutors · ${C.m.fast} fast mana · ${C.m.cheapInt} cheap/free interaction · average mana value ${C.m.avgMV}${C.m.power != null ? ` · power ${C.m.power.toFixed(1)}` : ""}</div></div>`;
}

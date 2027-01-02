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
/** Loops that aren't a win by themselves but become one with an outlet (infinite enters/leaves, landfall, tokens…). */
const CP_SOFT = /infinite [^,]*(etb|ltb|landfall|enter|leave|sacrifice|death|token|lifegain|life\b|blink|untap|turns|combat)|near-infinite/i;
/** Loops that most decks can turn into a win. The rest (self-mill, discard, lifegain…) need a lot more help. */
const CP_STRONG = /infinite [^,]*(mana|card draw|turns|combat|tokens?|creature etb|creature ltb|death|storm|magecraft|landfall)/i;
/** A lock doesn't kill anyone, but the others stop playing (Maralen + Opposition Agent): nearly a win. */
const CP_LOCK = /^lock\b|\block$/i, cpLock = w => !!w.lock || w.results.some(r => CP_LOCK.test(r));
const cpWorth = w => w.hard ? 1 : cpLock(w) ? 0.8 : w.results.some(r => CP_STRONG.test(r)) ? 0.6 : 0.2;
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

/** Land tutors and Urza's Saga, for combos with a land in them: a test for what the card can find, or null. */
function cpFinds(cd) {
  const t = (cd.oracleText || "").toLowerCase(), land = /Land/.test((cd.typeLine || "").split(" // ")[0]), reach = land ? null : cpReach(cd);
  const small = /search your library for an artifact card with mana (cost \{0\} or \{1\}|value [01] or less)/.test(t);
  const lands = !land && (t.match(/search your library for [^.]*/g) || []).some(x => /\bland cards?\b/.test(x) && !/basic|forest|island|swamp|mountain|plains/.test(x));
  if (!reach && !small && !lands) return null;
  return x => { const ty = cpType(x); return (small && ty.includes("artifact") && (x.manaValue || 0) <= 1) || (lands && ty.includes("land")) || (!!reach && !small && (reach.has("any") || ty.some(k => reach.has(k)))); };
}

/* Loops the app reads from the cards themselves, because Commander Spellbook doesn't list every version of them.
   A creature that returns ALL lands from the graveyard when it enters (Lumra, Bellow of the Woods) goes infinite when:
     1. every land can be sacrificed for free (Zuran Orb), after tapping them all for mana;
     2. the lands come back untapped (Amulet of Vigor, Spelunking…), or each one makes mana as it lands (Lotus Cobra);
     3. the creature can enter again: back to hand with Sanctum of Eternity ({2} + {6}: 9 lands), sacrificed and picked up
        with Command Beacon, which also comes back (7–8 lands, no commander tax from hand), or copied by Springheart Nantuko.
   Each lap also mills four and puts every land milled onto the battlefield, so a land that hurts someone when it enters
   (Sunscorched Desert) turns up by itself and kills the table one player at a time. */
const CP_LANDS_BACK = /when(ever)? [^.]* enters[^.]*\.? ?[^.]*(then )?return all land cards from your graveyard to the battlefield/;
const cpText = cd => (cd.oracleText || "").toLowerCase().replace(/\s*\n\s*/g, " | ");
const cpLandPing = cd => /\bLand\b/.test(cd.typeLine || "") && /when (this land|[^.|]*) enters, (it deals \d+ damage to (target|any|each)|(target|each) (player|opponent) loses \d+ life)/.test(cpText(cd))
  || /whenever a land (you control )?enters[^.|]*, [^.|]*(deals \d+ damage to (target (player|opponent)|any target|each opponent)|(target|each) (player|opponent) loses \d+ life)/.test(cpText(cd));
function cpOwnLoops(rows) {
  const X = rows.map(r => ({ n: r.c.name, cmd: r.c.board === "commander", cd: r.cd, t: cpText(r.cd), creature: /Creature/.test((r.cd.typeLine || "").split(" // ")[0]) }));
  const out = [], pick = f => X.filter(f);
  const landSac = pick(x => /(^|\| )sacrifice a land: /.test(x.t));
  const untap = pick(x => /lands you control enter untapped|whenever a (permanent|land) you control enters tapped, (untap it|choose one — \| • untap that land)/.test(x.t));
  const perLand = pick(x => /whenever a land you control enters, (add one mana|[^.|]*create a[^.|]*treasure token)/.test(x.t));
  const toHand = pick(x => /return target commander you own from the battlefield to your hand/.test(x.t));
  const beacon = pick(x => /sacrifice this land: put your commander into your hand from the command zone/.test(x.t));
  const bodySac = pick(x => /(^|\| )(\{t\}, )?sacrifice a creature: /.test(x.t));
  const copy = pick(x => /whenever a land you control enters, you may pay \{1\}\{g\} if this permanent is attached[^|]*token that's a copy of that creature/.test(x.t));
  const ping = X.find(x => cpLandPing(x.cd));
  const add = (fam, cards, lands) => { const names = [...new Set(cards.map(x => x.n))]; if (names.length !== cards.length) return;
    out.push({ id: null, own: true, fam, slots: cards.map(x => x.n), cards: names, needs: [`about ${lands} lands`], lands, results: [ping ? `Infinite damage with ${cpShort(ping.n)}` : null, "Infinite mana", "Infinite self-mill", "Infinite landfall triggers"].filter(Boolean),
      twoCard: false, arguablyTwoCard: false, speed: null, salt: null }); };
  for (const e of X.filter(x => x.creature && CP_LANDS_BACK.test(x.t))) for (const s of landSac) {
    // Sylvan Safekeeper gives its target shroud, which would stop Sanctum of Eternity
    if (e.cmd && !/gains shroud/.test(s.t)) for (const h of toHand) for (const u of untap) add(`${e.n}~${h.n}`, [e, h, s, u], 9);
    if (e.cmd) for (const b of beacon) for (const k of bodySac) for (const u of untap) add(`${e.n}~${b.n}`, [e, b, k, s, u], /\bLand\b/.test(k.cd.typeLine) ? 8 : 7);
    for (const c of copy) for (const u of [...untap, ...perLand]) if (u.n !== c.n) add(`${e.n}~${c.n}`, [e, c, s, u], 3);
  }
  return out;
}

/* Two creatures that each bring back "another" artifact when they die (Junk Diver, Myr Retriever, Workshop Assistant) keep
   returning each other: Krark-Clan Ironworks sacrifices one, the other comes back to hand, cast it, sacrifice it, and so on.
   One of them alone never loops, because it can't return itself. A lap costs both casts and Ironworks pays {C}{C} for each,
   so it needs a discount (Foundry Inspector) or a token per artifact cast to feed Ironworks (Ravenous Robots, Sai). Commander
   Spellbook lists it with some helpers and not others. With a card that drains on every death it's a kill. */
const CP_ART_BACK = [["Myr Retriever", 2], ["Workshop Assistant", 3], ["Junk Diver", 3]].map(([name, manaValue]) => ({ name, manaValue, typeLine: "Artifact Creature", oracleText: "When this creature dies, return another target artifact card from your graveyard to your hand." }));
function cpArtifactLoops(cards) {
  const X = cards.map(cd => ({ n: cd.name, cd, t: cpText(cd), mv: cd.manaValue || 0 })), pick = re => X.filter(x => re.test(x.t)), out = [];
  const iron = pick(/sacrifice an artifact: add \{c\}\{c\}/), back = pick(/when [^.|]* dies, return another target artifact card from your graveyard to your hand/);
  if (!iron.length || back.length < 2) return out;
  const cheap = pick(/(^|\| )artifact spells you cast cost \{1\} less/).map(x => ({ ...x, gain: 2 })), maker = pick(/whenever you cast an artifact spell, create a \d+\/\d+ [^.|]*artifact creature token/).map(x => ({ ...x, gain: 4 }));
  const drain = pick(/whenever [^.|]*(artifact|creature)[^.|]* (dies|(is|are) put into a graveyard)[^.|]*, [^.|]*(opponent|player)s? loses? \d+ life/), storm = X.filter(x => /whenever you cast a spell, you gain 1 life for each spell/.test(x.t) && /pay 50 life/.test(x.t));
  const add = (fam, xs, results) => { const cs = xs.map(x => x.n); if (new Set(cs).size === cs.length) out.push({ id: null, own: true, fam, slots: cs, cards: cs, needs: [], lands: 0, results, twoCard: false, arguablyTwoCard: false, speed: null, salt: null }); };
  for (const k of iron) back.forEach((a, i) => { for (const b of back.slice(i + 1)) { const net = 4 - a.mv - b.mv;
    for (const h of net >= 0 ? [null] : [...cheap, ...maker].filter(h => net + h.gain >= 0)) {
      const xs = [a, b, k, ...(h ? [h] : [])], res = [net + (h?.gain || 0) > 0 ? "Infinite colorless mana" : null, "Infinite death triggers", "Infinite storm count"].filter(Boolean), fam = `iron~${xs.length}`;
      add(fam, xs, res);
      for (const w of drain) add(`${fam}~drain`, [...xs, w], ["Infinite life loss", ...res]);
      for (const w of storm) add(`${fam}~storm`, [...xs, w], ["Infinite damage", "Infinite lifegain", ...res]);
    } } });
  return out;
}

/** The deck's cards with their data, and every combo that wins or loops: Spellbook's plus the ones read from the cards. */
function cpWins(d, cs) {
  const sb = BK.cache[d.id], ok = sb && sb.sig === deckSig(cs) && !sb.error;
  const rows = cs.filter(c => c.board === "main" || c.board === "commander").map(c => ({ c, cd: DV.cards.get(c.card_id) })).filter(r => r.cd);
  const key = cs2 => cs2.slice().sort().join("|"), seen = new Set(), wins = [], deckNames = new Map();
  for (const r of rows) { deckNames.set(r.c.name, r); deckNames.set(r.c.name.split(" // ")[0], r); }
  const ping = rows.find(r => cpLandPing(r.cd)), back = new Set(rows.filter(r => CP_LANDS_BACK.test(cpText(r.cd))).map(r => r.c.name));
  const landSac = new Set(rows.filter(r => /(^|\| )sacrifice a land: |sacrifice any number of (other )?lands/.test(cpText(r.cd))).map(r => r.c.name));
  for (const x of ok ? bkCombos(sb) : []) {
    if (!x.cards?.length || !x.results?.length) continue;
    let results = x.results, hard = results.some(r => CP_HARD_WIN.test(r));
    // returning every land over and over, with a land that hurts someone when it enters, is a kill
    // (only when the loop also sacrifices its lands: otherwise that land comes in once and stays)
    if (!hard && ping && x.cards.some(n => back.has(n)) && x.cards.some(n => landSac.has(n) || landSac.has(deckNames.get(n)?.c.name)) && results.some(r => /infinite [^,]*(etb|landfall)/i.test(r))) { hard = true; results = [`Infinite damage with ${cpShort(ping.c.name)}`, ...results]; }
    if (!hard && !cpLock(x) && !results.some(r => CP_WIN.test(r) || CP_SOFT.test(r))) continue;
    seen.add(key(x.cards)); wins.push({ ...x, results, hard });
  }
  for (const x of [...cpOwnLoops(rows), ...cpArtifactLoops(rows.map(r => r.cd))]) if (!seen.has(key(x.cards))) { seen.add(key(x.cards)); wins.push({ ...x, hard: x.results.some(r => CP_HARD_WIN.test(r)) }); }
  return { ok, rows, wins, deckNames };
}

/* How often the deck actually has a combo. Counting combos isn't enough: one three-card combo in a casual deck almost
   never shows up, while a deck with ten interchangeable pieces has one most games. So this deals 1,500 hands from the real
   list, looks at the cards seen by turn 6 (7 + 6 draws + a few more for card draw), and counts the games where some combo is
   complete, using up to two tutors for missing pieces. The commander is always available. Combos that only loop, without a
   win of their own, count for 60%, locks 80%, and weak loops (self-mill, lifegain) for 20%. The dealing is seeded, so the same list always gets the same number.
   { odds: 0–1 (weighted, for the score), any: 0–1 (games with any of them, for showing), wins, hard, score: 1–10, salt } */
const CP_DENSE = 0.3;
const CP_ODDS = { sig: "", v: null };
function comboOdds(d, cs) {
  const W = cpWins(d, cs), sig = [d.id, deckSig(cs), W.ok, W.wins.length, W.rows.length, cs.map(c => c.qty).join()].join("~");
  if (CP_ODDS.sig === sig) return CP_ODDS.v;
  const cmd = new Set(W.rows.filter(r => r.c.board === "commander").map(r => r.c.name)), lib = W.rows.filter(r => r.c.board === "main");
  const at = new Map(lib.map((r, i) => [r.c.name, i])), idx = n => at.get(n) ?? at.get(W.deckNames.get(n)?.c.name);
  const isCmd = n => cmd.has(n) || cmd.has(W.deckNames.get(n)?.c.name);
  const lines = W.wins.map(w => ({ w, need: w.cards.filter(n => !isCmd(n)).map(idx) })).filter(l => l.need.every(i => i != null));
  let odds = 0, any = 0;
  if (lines.length && lib.length) {
    const pile = lib.flatMap((r, i) => Array(Math.max(1, r.c.qty || 1)).fill(i)); while (pile.length < 99) pile.push(-1);
    const finds = lib.map(r => cpFinds(r.cd)), draws = lib.filter(r => cardRoles(r.cd).draw).length;
    const canFind = finds.map(f => f && lib.map(r => f(r.cd)));
    const see = Math.min(pile.length, 13 + Math.min(4, Math.round(draws * 0.3))), GAMES = 1500;
    // a commander that mills and puts the lands into play (Lumra) finds the land pieces on its way in
    const mills = W.rows.some(r => r.c.board === "commander" && CP_LANDS_BACK.test(cpText(r.cd))) ? 4 : 0, isLand = lib.map(r => cpType(r.cd).includes("land"));
    let seed = 7, sum = 0, hits = 0; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let g = 0; g < GAMES; g++) {
      for (let i = 0; i < Math.min(pile.length, see + mills); i++) { const j = i + Math.floor(rnd() * (pile.length - i)), t = pile[i]; pile[i] = pile[j]; pile[j] = t; }
      const seen = new Set(pile.slice(0, see).concat(pile.slice(see, see + mills).filter(i => i >= 0 && isLand[i]))), tut = [...seen].filter(i => i >= 0 && canFind[i]);
      let best = 0;
      for (const l of lines) {
        const v = cpWorth(l.w); if (v <= best) continue;
        const miss = l.need.filter(i => !seen.has(i)); if (miss.length > 2) continue;
        const T = tut.filter(i => !l.need.includes(i));
        const okay = !miss.length || (miss.length === 1 ? T.some(a => canFind[a][miss[0]]) : T.some(a => canFind[a][miss[0]] && T.some(b => b !== a && canFind[b][miss[1]])));
        if (okay) best = v;
        if (best === 1) break;
      }
      sum += best; if (best) hits++;
    }
    odds = sum / GAMES; any = hits / GAMES;
  }
  const v = { ok: W.ok, odds, any, wins: W.wins.length, hard: W.wins.filter(w => w.hard).length, own: W.wins.filter(w => w.own), score: 1 + 9 * (1 - Math.exp(-odds / 0.15)), salt: Math.round(25 * (1 - Math.exp(-((odds / 0.25) ** 1.5))) * 10) / 10 };
  CP_ODDS.sig = sig; CP_ODDS.v = v; return v;
}

const pctOdds = o => o >= 0.01 ? `${Math.round(o * 100)}%` : o > 0 ? "under 1%" : "0%";

/** The deck's combo plan, from what's cached (call cpEnsure to fetch). null while unknown. */
function comboPlan(d, cs) {
  const W = cpWins(d, cs), rows = W.rows, wins = W.wins; if (!W.ok) return null;
  const byName = new Map(rows.map(r => [r.c.name, r])); for (const r of rows) byName.set(r.c.name.split(" // ")[0], r);
  const cmdNames = new Set(rows.filter(r => r.c.board === "commander").map(r => r.c.name));
  const nonland = rows.filter(r => !/Land/.test((r.cd.typeLine || "").split(" // ")[0]));
  // tutors and what they can find
  const tutors = nonland.map(r => ({ r, reach: cpReach(r.cd) })).filter(x => x.reach);
  const finders = rows.filter(r => !cmdNames.has(r.c.name)).map(r => ({ r, f: cpFinds(r.cd) })).filter(x => x.f);      // land tutors too, for combos with lands in them
  const waysTo = name => { const r = byName.get(name) || byName.get(name.split(" // ")[0]); if (!r || cmdNames.has(r.c.name)) return Infinity;
    const ty = cpType(r.cd); return tutors.filter(x => x.r !== r && (x.reach.has("any") || ty.some(t => x.reach.has(t)))).length; };
  // win lines, grouped so alternatives read as one line ("Thassa's Oracle + Demonic Consultation or Tainted Pact")
  const groups = [], fams = new Map();
  for (const w of wins) {
    const set = w.cards.slice().sort();
    if (w.own) {                                                                               // one line per loop, however many cards can fill each slot
      let g = fams.get(w.fam); if (!g) { fams.set(w.fam, g = { size: set.length, combos: [], hard: false, results: [], own: true, lands: w.lands, slots: w.slots.map(() => []) }); groups.push(g); }
      g.combos.push(set); g.hard ||= w.hard; g.results.push(...w.results); g.lands = Math.min(g.lands, w.lands); w.slots.forEach((n, i) => { if (!g.slots[i].includes(n)) g.slots[i].push(n); });
      continue;
    }
    const g = groups.find(g => !g.own && g.size === set.length && g.combos.some(o => o.filter(n => set.includes(n)).length >= set.length - 1));
    if (g) g.combos.push(set), g.hard ||= w.hard, g.results.push(...w.results);
    else groups.push({ size: set.length, combos: [set], hard: w.hard, results: [...w.results] });
    const at = g || groups[groups.length - 1], nd = w.needs || []; at.needs = at.needs ? at.needs.filter(n => nd.includes(n)) : nd.slice();      // what every version of it needs besides its named cards
  }
  for (const g of groups) {
    const all = [...new Set(g.combos.flat())], core = all.filter(n => g.combos.every(c => c.includes(n))), alt = all.filter(n => !core.includes(n));
    g.core = core; g.alt = alt; g.pieces = all;
    g.text = g.slots ? g.slots.map(s => s.map(cpShort).join(" or ")).join(" + ") : core.map(cpShort).join(" + ") + (alt.length ? ` + ${alt.map(cpShort).join(" or ")}` : "") + (g.needs || []).map(n => ` + ${n.toLowerCase().replace(/\{\w\}/g, m => m.toUpperCase())}`).join("");
    const need = core.filter(n => !cmdNames.has(n));
    g.ways = need.length ? Math.min(...need.map(waysTo)) : 99;                              // the hardest core piece to find
    g.findAny = finders.filter(x => g.pieces.some(n => { const r = byName.get(n) || byName.get(n.split(" // ")[0]); return r && r !== x.r && !cmdNames.has(r.c.name) && x.f(r.cd); })).length;
    g.hand = Math.min(...g.combos.map(c => c.filter(n => !cmdNames.has(n)).length));           // cards to find: the commander is always there
    g.results = [...new Set(g.results)].sort((a, b) => CP_HARD_WIN.test(b) - CP_HARD_WIN.test(a)).slice(0, 3);
    g.score = (g.hard ? 6 : 2) + (5 - Math.min(4, g.hand)) * 2 + Math.min(g.findAny, 12) * 0.4 + g.alt.length * 0.5 + Math.min(g.combos.length, 5) * 0.2;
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
  const O = comboOdds(d, cs);
  const nTut = new Set([...tutors.map(x => x.r), ...finders.filter(x => groups.some(g => g.pieces.some(n => { const r = byName.get(n); return r && r !== x.r && !cmdNames.has(r.c.name) && x.f(r.cd); }))).map(x => x.r)]).size;
  const m = { odds: O.odds, any: O.any, tutors: nTut, fast, cheapInt, avgMV: Math.round(avgMV * 100) / 100, lands, power: p };
  // the verdict: cEDH only when the deck is built to assemble a win every game. Two ways to get there: a compact win with
  // the tutors, fast mana and interaction to force it, or so many interchangeable pieces that a win shows up most games
  // without tutors (Eric's Lumra deck, Dec 30 2026)
  const need = [];
  if (!best) need.push("no combo that wins the game");
  else { if (best.hand > 3) need.push(`its best line takes ${best.hand} cards`); if (best.findAny < 5) need.push(`only ${best.findAny} tutor${best.findAny === 1 ? "" : "s"} can find a piece`); }
  if (nTut < 6) need.push(`${nTut} tutor${nTut === 1 ? "" : "s"} (cEDH decks run about 9)`);
  if (fast < 5) need.push(`${fast} fast mana pieces`);
  if (cheapInt < 6) need.push(`${cheapInt} cheap or free interaction`);
  if (avgMV > 2.6) need.push(`average mana value ${m.avgMV} (cEDH is about 2.2)`);
  if (p != null && p < 8.5) need.push(`power ${p.toFixed(1)}`);
  const dense = !!best?.hard && O.odds >= CP_DENSE && (p ?? 0) >= 8.5;
  const verdict = !best ? "none" : !need.length || dense ? "cedh" : (best.hard && (p ?? 0) >= 7 && ((best.hand <= 3 && nTut >= 4) || O.odds >= 0.12)) ? "combo" : "has";
  return { lines: groups.slice(0, 4), m, verdict, dense, need, have: wins.length };
}

/** Fetch the combo check if it isn't cached, then redraw. */
function cpEnsure(d, cs) {
  const sb = BK.cache[d.id]; if (sb && sb.sig === deckSig(cs)) return;
  // already running (the Info tab started it): bracketCheck redraws when it lands. Asking again here froze the page.
  if (cpEnsure.busy === d.id || BK.busy.has(d.id)) return; cpEnsure.busy = d.id;
  bracketCheck(d, cs).finally(() => { cpEnsure.busy = null; });
}

/** The "How it wins" card: a combo deck's lines, or for every other deck its ways to win (the same list "Wins by" reads). */
function cpCard(d, cs) {
  if (cs.some(c => c.board !== "maybe" && !DV.cards?.get(c.card_id))) return "";
  const C = comboPlan(d, cs), isCombo = C?.verdict === "cedh" || C?.verdict === "combo", row = (k, v, note = "") => `<div style="padding:7px 0"><b>${k}:</b> ${esc(v)}${note ? ` <span class="muted small">· ${esc(note)}</span>` : ""}</div>`;
  const line = (g, k) => row(k, g.text, `${g.size} cards${g.lands ? ` and about ${g.lands} lands` : ""} · ${g.findAny} tutor${g.findAny === 1 ? "" : "s"} can find a piece · ${g.results.slice(0, 2).join(", ")}`);
  const foot = C?.lines.length ? `<div class="muted small" style="margin-top:8px">A combo is ready by turn 6 in about ${pctOdds(C.m.any)} of games · ${C.m.tutors} tutors · ${C.m.fast} fast mana · ${C.m.cheapInt} cheap/free interaction · average mana value ${C.m.avgMV}${C.m.power != null ? ` · power ${C.m.power.toFixed(1)}` : ""}</div>` : "";
  const card = (head, rows) => `<div class="card-s" style="margin-top:10px"><div class="t" style="text-align:left">How it wins</div>${head ? `<div class="small">${head}</div>` : ""}<div class="divs">${rows.join("")}</div>${foot}</div>`, cap = s => s[0].toUpperCase() + s.slice(1);
  if (isCombo) return card(C.verdict === "cedh" ? `<b>cEDH combo deck.</b> ${C.dense && C.need.length ? `It has ${C.have} winning combinations, and so many cards fill the same slots that one is ready by turn 6 in about ${Math.round(C.m.any * 100)}% of games.` : `It's built to assemble a win on the spot: everything else finds the combo, speeds it up, or stops other players.`}`
    : `<b>High-power combo deck.</b> It has a compact win, but isn't fully built to assemble it every game yet: ${esc(C.need.slice(0, 3).join(", "))}.`, C.lines.slice(0, 3).map((g, i) => line(g, i ? "Backup" : "Main win")));
  return card("", winWays(deckRead(cs), C).map((w, i) => w.k === "combo" ? line(C.lines[0], i ? "Backup combo" : "Main win") : row(i ? "Also" : "Main win", cap(w.text))));
}

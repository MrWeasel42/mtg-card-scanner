/* Deck power (1–10) and salt scores, shown under the bracket on a deck's Info tab.
   None of the popular power calculators publish their formulas, so this blends four methods modeled on what each one
   looks at, and shows every part so it's clear where the number comes from:
   • Bracket   (Draftsim / Playgroup style): the official bracket floor (Game Changers, two-card combos, land denial…) as 1–10.
   • Deck stats (CardsRealm style): ramp, draw, tutors, removal, counterspells, combo pieces, stax, total mana value,
                 each scored against the ranges CardsRealm recommends.
   • Card quality (EDHPowerLevel style): points for high-impact cards: Game Changers, fast mana, tutors, free and cheap
                 interaction, combos.
   • Speed & interaction (Commander Salt style): curve, fast mana, tutors, interaction density and combo speed.
   Combos: a fifth score that can only raise the number. The brackets don't count combos of three or more cards, so a deck
   full of them can be Bracket 3 and still win on the spot most games. comboOdds (comboplan.js) deals the deck 1,500 times
   and counts how often a combo is ready by turn 6; when that says more than the four methods, power moves most of the way
   up to it. One stray combo in a casual deck almost never shows up, so it changes nothing.
   Salt: EDHREC's community salt scores (saved weekly to /data/salt.json), added up over the deck, plus up to 25 for how often it combos off; also shows the saltiest combos
   from Commander Spellbook's combo salt votes. */
"use strict";

const SALT = { map: null, loading: false };
async function loadSalt() {
  if (SALT.map || SALT.loading) return; SALT.loading = true;
  for (const u of ["data/salt.json", "https://raw.githubusercontent.com/MrWeasel42/mtg-card-scanner/main/app/data/salt.json"]) {
    try { const r = await fetch(u, { cache: "no-cache" }); if (r.ok) { SALT.map = await r.json(); break; } } catch { /* try the next */ }
  }
  SALT.loading = false; if (SALT.map && route.v === "deck" && DV.tab === "info") redrawBehind();
}
const saltOf = name => SALT.map ? (SALT.map[name] ?? SALT.map[(name || "").split(" // ")[0]] ?? 0) : 0;

const FAST_MANA = new Set(["Sol Ring", "Mana Crypt", "Jeweled Lotus", "Lotus Petal", "Dark Ritual", "Cabal Ritual", "Rite of Flame", "Simian Spirit Guide", "Elvish Spirit Guide",
  "Chrome Mox", "Mox Diamond", "Mox Opal", "Mox Amber", "Grim Monolith", "Mana Vault", "Lion's Eye Diamond", "Ancient Tomb", "Gemstone Caverns", "Carpet of Flowers",
  "Springleaf Drum", "Gaea's Cradle", "Mishra's Workshop", "Serra's Sanctum", "Mox Tantalite", "Basalt Monolith", "Culling the Weak", "Pyretic Ritual", "Desperate Ritual", "Seething Song"]);
const STAX = new Set(["Winter Orb", "Static Orb", "Stasis", "Rule of Law", "Drannith Magistrate", "Grand Arbiter Augustin IV", "Sphere of Resistance", "Thorn of Amethyst", "Trinisphere",
  "Blood Moon", "Magus of the Moon", "Back to Basics", "Hokori, Dust Drinker", "Smokestack", "Tangle Wire", "Collector Ouphe", "Null Rod", "Stony Silence", "Cursed Totem", "Torpor Orb",
  "Hushbringer", "Linvala, Keeper of Silence", "Opposition Agent", "Notion Thief", "Narset, Parter of Veils", "Archon of Emeria", "Deafening Silence", "Ethersworn Canonist",
  "Eidolon of Rhetoric", "Aven Mindcensor", "Root Maze", "Kismet", "Archon of Valor's Reach", "Lavinia, Azorius Renegade", "Thalia, Guardian of Thraben", "Glowrider", "Vryn Wingmare",
  "Esper Sentinel", "Rhystic Study", "Propaganda", "Ghostly Prison", "Humility", "Teferi, Time Raveler", "Archon of Absolution", "Sanctum Prelate", "Void Winnower", "Tergrid, God of Fright"]);

/** What a card does, from its rules text: {tutor, ramp, draw, removal, wipe, counter, stax, free, fast}. */
function cardRoles(cd) {
  const t = (cd.oracleText || "").toLowerCase().replace(/\s+/g, " "), type = (cd.typeLine || "").split(" // ")[0], land = /Land/.test(type), name = cd.name;
  const r = {};
  r.fast = FAST_MANA.has(name) || gcCategory(name) === "Permanent Fast Mana";
  const tut = t.match(/search your library for ([^.]*?)(,|\.| and put| and reveal| then)/g) || [];
  r.tutor = !land && tut.some(x => !/\bland\b|forest|island|swamp|mountain|plains|basic/.test(x));
  r.ramp = !land && !r.fast && (/\{t\}(, [^:]*)?: add \{|add (one|two|three|x) mana|add \{[wubrgc]\}|create (a|two|three|x) treasure/.test(t) || /search your library for [^.]*land[^.]*onto the battlefield/.test(t) || /put (a|up to \w+) land cards? from your hand onto the battlefield/.test(t));
  r.draw = /draws? (a|an|two|three|four|five|seven|x|that many|\d+) cards?|draw cards equal/.test(t);
  r.counter = /counter target/.test(t);
  r.wipe = /(destroy|exile) all (other )?(creatures|nonland permanents|permanents|artifacts|enchantments|planeswalkers)|each (other )?creature gets -|deals? (\d+|x) damage to each (other )?creature|return all (nonland |other )?(permanents|creatures) to/.test(t);
  r.removal = !r.wipe && /(destroy|exile) (up to (one|two) )?target|deals? (\d+|x) damage to (any target|target creature|target planeswalker|any one target)|return (up to one )?target (nonland )?(creature|permanent|artifact|enchantment)[^.]* to (its|their) owner'?s? hand|target (player|opponent) sacrifices|fights? target/.test(t);
  r.stax = STAX.has(name) || /(each player|players|your opponents|each opponent) can't (cast|search|draw|untap|activate)|don't untap during|cost \{\d\} more to cast|spells your opponents cast cost/.test(t);
  r.free = /without paying (its|this spell's) mana cost|rather than pay this spell's mana cost|if you control a commander,? you may cast this spell without/.test(t) && (r.counter || r.removal || /change the target|redirect/.test(t));
  return r;
}
const clamp01 = x => Math.max(0, Math.min(1, x));
/** Score inside CardsRealm's recommended range: under the low end ramps up to 0.5, inside the range 0.5–1. */
const inRange = (v, lo, hi) => lo <= 0 ? clamp01(v / hi) : v <= 0 ? 0 : v < lo ? 0.5 * v / lo : clamp01(0.5 + 0.5 * (v - lo) / (hi - lo));
const COMBO_PULL = 0.85;      // how far a combo score above the average pulls the power up to it
const POWER_BANDS = [[8.5, "cEDH"], [7, "Optimized"], [5, "Upgraded"], [3, "Precon"], [0, "Casual pile"]];

function deckPower(d, cs) {
  const play = cs.filter(c => c.board === "main" || c.board === "commander"), get = c => DV.cards?.get(c.card_id);
  if (!play.length) return null;
  const missing = play.filter(c => !get(c)).length; if (missing) return { loading: missing };
  const sb = BK.cache[d.id]?.sig === deckSig(cs) ? BK.cache[d.id] : null;
  const combos = sb && !sb.error ? sb.combos || [] : [];
  const n = { fast: 0, tutor: 0, ramp: 0, draw: 0, removal: 0, wipe: 0, counter: 0, life: 0, stax: 0, free: 0, gc: 0, cheapInt: 0, lands: 0 };
  let mvTotal = 0, nonland = 0;
  const lists = { fast: [], tutor: [], stax: [], free: [] };
  for (const c of play) { const cd = get(c), q = c.qty || 1, land = /Land/.test((cd.typeLine || "").split(" // ")[0]);
    if (land) n.lands += q; else { nonland += q; mvTotal += (cd.manaValue || 0) * q; }
    const r = cardRoles(cd);
    for (const k of ["fast", "tutor", "ramp", "draw", "removal", "wipe", "counter", "stax", "free"]) if (r[k]) { n[k] += q; if (lists[k] && !lists[k].includes(c.name)) lists[k].push(c.name); }
    if (!land && lifeOf((cd.oracleText || "").toLowerCase()) >= 0.5) n.life += q;
    if (gcCategory(c.name)) n.gc += q;
    if ((r.counter || r.removal) && (cd.manaValue || 0) <= 2) n.cheapInt += q; }
  const e = bracketEstimate(d, cs, sb), two = e.two, maybe2 = e.maybeTwo, more = [...e.three, ...e.four];
  // how fast a two-card combo can come down, 2–5: what its cards cost together (Commander Spellbook stopped sending a speed)
  const mvOf = new Map(play.map(c => [c.name.split(" // ")[0], get(c).manaValue || 0]));
  const speedOf = c => { if (c.speed) return c.speed; const mv = c.cards.reduce((t, x) => t + (mvOf.get(x.split(" // ")[0]) ?? 3), 0); return mv <= 4 ? 5 : mv <= 6 ? 4 : mv <= 9 ? 3 : 2; };
  const pieces = new Set(combos.flatMap(c => c.cards)).size, avgMv = nonland ? mvTotal / nonland : 0;
  const fastest = Math.max(0, ...two.map(speedOf), ...maybe2.map(c => speedOf(c) - 1));

  // 1. Bracket (Draftsim / Playgroup): the official floor as 1–10
  const bracket = Math.min(10, ({ 1: 3.5, 3: 5.5, 4: 7.5, 5: 9 }[e.b] ?? 3.5) + (two.some(c => speedOf(c) >= 4) ? 0.7 : 0) + Math.min(0.6, n.fast * 0.1));
  // 2. Deck stats (CardsRealm): counts against its recommended ranges (an unfinished deck is scaled up to 100 cards)
  const size = play.reduce((t, c) => t + (c.qty || 1), 0), k = size < 90 ? 100 / Math.max(size, 20) : 1, sc = v => v * k;
  const W = [[inRange(sc(n.ramp + n.fast), 12, 23), 1.2], [inRange(sc(n.draw), 12, 20), 1.2], [inRange(sc(n.tutor), 5, 10), 1.5], [inRange(sc(n.removal + n.wipe), 5, 15), 1], [inRange(sc(n.counter), 0, 10), 0.8],
    [inRange(sc(pieces), 5, 15), 1.2], [inRange(sc(n.stax), 0, 15), 0.6], [clamp01((220 - sc(mvTotal)) / 120), 1.2]];
  const stats = 1 + 9 * W.reduce((t, [s, w]) => t + s * w, 0) / W.reduce((t, [, w]) => t + w, 0);
  // 3. Card quality (EDHPowerLevel): points for high-impact cards
  const pts = n.gc * 1.2 + n.fast * 1.2 + Math.max(0, n.tutor - lists.tutor.filter(x => gcCategory(x)).length) * 0.6 + n.free * 1 + n.cheapInt * 0.35 + n.draw * 0.15 + Math.min(3, two.length) * 2 + Math.min(3, maybe2.length) * 1 + Math.min(3, more.length) * 0.6;
  const quality = 1 + 9 * (1 - Math.exp(-pts / 10));
  // 4. Speed & interaction (Commander Salt): curve, fast mana, tutors, interaction, combo speed
  const speed = 1 + 9 * (0.25 * clamp01((4.3 - avgMv) / 2.3) + 0.2 * clamp01(n.fast / 6) + 0.2 * clamp01(n.tutor / 8) + 0.15 * clamp01((n.removal + n.counter + n.wipe) / 22) + 0.2 * clamp01(fastest / 5));
  const parts = [["Bracket", bracket, "official bracket floor"], ["Deck stats", stats, "ramp, draw, tutors, removal… vs. recommended counts"], ["Card quality", quality, "Game Changers, fast mana, tutors, free spells, combos"], ["Speed & interaction", speed, "curve, fast mana, tutors, interaction, combo speed"]];
  const base = parts.reduce((t, [, v]) => t + v, 0) / parts.length, O = comboOdds(d, cs), lift = Math.max(0, O.score - base) * COMBO_PULL;
  const power = Math.round((base + lift) * 10) / 10;
  if (O.wins) parts.push(["Combos", O.score, `a combo is ready by turn 6 in about ${pctOdds(O.any)} of games`]);
  // salt
  const salty = play.filter(c => !isBasic(c)).map(c => ({ name: c.name, s: saltOf(c.name) * (c.qty || 1) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
  const cardSalt = salty.reduce((t, x) => t + x.s, 0), salt = Math.round((cardSalt + O.salt) * 10) / 10;
  const saltyCombos = combos.filter(c => c.salt != null && c.salt > 0).sort((a, b) => b.salt - a.salt).slice(0, 3);
  return { power, band: POWER_BANDS.find(([min]) => power >= min)[1], parts, n, scaled: k > 1 ? size : 0, avgMv, mvTotal, pieces, combosChecked: !!sb, lists, base, lift, odds: O, cardSalt, comboSalt: O.salt, salt, salty, saltyCombos, saltReady: !!SALT.map };
}
const SALT_BANDS = [[45, "Salt mine"], [30, "Very salty"], [15, "Salty"], [0, "Mild"]];
function powerCard(d, cs) {
  loadSalt();
  const p = deckPower(d, cs); if (!p) return "";
  if (p.loading) return `<div class="card-s"><div class="t">Power & salt</div><div class="muted"><span class="spinner" style="width:14px;height:14px;border-width:2px"></span> loading ${p.loading} cards…</div></div>`;
  const bar = v => `<div class="pbar"><i style="width:${(v - 1) / 9 * 100}%"></i></div>`;
  const stat = (l, v) => `<div class="pst"><b>${v}</b><span>${l}</span></div>`;
  const saltBand = SALT_BANDS.find(([min]) => p.salt >= min)[1];
  return `<div class="card-s"><div class="t">Power & salt <small>(estimate)</small></div>
    <div class="prow"><div class="pbig"><div class="v">${p.power.toFixed(1)}<small>/10</small></div><div class="muted">${p.band}</div></div>
      <div class="pbig"><div class="v" style="color:var(--gold)">${p.saltReady ? p.salt.toFixed(1) : "–"}</div><div class="muted">${p.saltReady ? saltBand + " salt" : "salt loading…"}</div></div></div>
    <div class="bsec teal">How it's scored</div><div class="parts">${p.parts.map(([l, v, why]) => `<div class="part"><div class="row"><span class="grow">${l} <small class="muted">${why}</small></span><b>${v.toFixed(1)}</b></div>${bar(v)}</div>`).join("")}</div>
    ${p.lift >= 0.05 ? `<div class="small" style="margin-top:10px"><b>Raised from ${p.base.toFixed(1)} to ${p.power.toFixed(1)} by its combos.</b> ${p.odds.wins} combination${p.odds.wins > 1 ? "s" : ""} of cards win${p.odds.wins > 1 ? "" : "s"} or loop${p.odds.wins > 1 ? "" : "s"}, which the bracket rules don't fully count.</div>` : ""}
    <div class="bsec teal">What's in the deck</div><div class="pstats">${stat("ramp", p.n.ramp)}${stat("draw", p.n.draw)}${stat("tutors", p.n.tutor)}${stat("fast mana", p.n.fast)}${stat("removal", p.n.removal)}${stat("wipes", p.n.wipe)}${stat("counters", p.n.counter)}${stat("lifegain", p.n.life)}${stat("stax", p.n.stax)}${stat("free spells", p.n.free)}${stat("avg MV", p.avgMv.toFixed(2))}${stat("lands", p.n.lands)}${stat("combo pieces", p.combosChecked ? p.pieces : "…")}</div>
    ${p.comboSalt >= 0.5 && p.saltReady ? `<div class="bsec gold">Where the salt comes from</div><div class="small divs"><div class="row"><span class="grow">Cards</span><span class="warn">${p.cardSalt.toFixed(1)}</span></div><div class="row"><span class="grow">Winning with combos</span><span class="warn">${p.comboSalt.toFixed(1)}</span></div></div>` : ""}
    ${p.salty.length ? `<div class="bsec gold">Saltiest cards</div><div class="small divs">${p.salty.slice(0, 6).map(x => `<div class="row"><span class="grow">${esc(x.name)}</span><span class="warn">${x.s.toFixed(2)}</span></div>`).join("")}</div>` : ""}
    ${p.saltyCombos.length ? `<div class="bsec gold">Saltiest combos</div><div class="small divs">${p.saltyCombos.map(c => `<div class="row"><span class="grow">${c.cards.map(esc).join(" + ")}</span><span class="warn">${Number(c.salt).toFixed(2)}</span></div>`).join("")}</div>` : ""}
    ${p.scaled ? `<div class="muted small" style="margin-top:8px">The deck has ${p.scaled} cards so far: deck stats are scaled up to 100.</div>` : ""}
    <div class="muted small bfoot">Power averages four methods modeled on Draftsim/Playgroup (bracket), CardsRealm (deck stats), EDHPowerLevel (card quality) and Commander Salt (speed & interaction), then goes up if combos come together often. The combo odds are a count of cards seen, with tutors, not a full game: they don't check mana or what opponents do. Card roles are read from rules text, so a few may be miscounted. Salt: EDHREC's community salt votes${p.saltyCombos.length ? " and Commander Spellbook's combo salt" : ""}. For rule 0 talks, not a verdict.</div></div>`;
}

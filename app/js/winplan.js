/* How a deck wins, and what that makes each card worth (used by Swaps; the lifegain count is used everywhere).
   Swaps used to look at five jobs (ramp, draw, removal, wipes, counterspells) and at what feeds what. A finisher, an extra
   combat or "all your creatures have flying" had no job, so it read as dead weight. Here every card is read for:
     finish   ends games: damage doubled or tripled, big team pumps, extra turns, "you win", big drains
     combat   an extra combat phase
     evade    makes the team (or one creature) hard to block
     speed    creatures out faster or swinging sooner: haste for the team, cheating them in, reanimation, cheaper, several at once
     clear    clears THEIR board and leaves yours
     protect  keeps your board or you safe
     threat   a scary body: big, evasive or growing
     life     lifegain
     copy     token copies of your own best creature or artifact
   A card gets credit for everything it does, by how well it does it (1 = a normal card for that job).
   deckValue adds all of it up for a whole deck, so a swap is judged as deck after minus deck before. Each job is worth a lot
   while the deck is short on it and little once there's plenty. The amounts are rules of thumb, not measured. */
"use strict";

const WP_LABEL = { finish: "Finishers", combat: "Extra combats", evade: "Hard to block", speed: "Faster creatures", clear: "One-sided wipes", protect: "Protection", threat: "Scary creatures", copy: "Copies" };
const WP_SAY = { ramp: "ramp", draw: "card draw", removal: "removal", wipe: "a board wipe", counter: "a counterspell", tutor: "a tutor", life: "lifegain", lands: "land",
  finish: "a finisher", combat: "an extra combat", evade: "evasion", speed: "faster creatures", clear: "a one-sided wipe", protect: "protection", threat: "a scary creature", copy: "copies of your best cards" };
const noReminder = t => t.replace(/\([^)]*\)/g, " ");
const EVADE = "(flying|trample|menace|shadow|horsemanship|fear|intimidate|skulk|\\w+walk)";
const RE_EVADE_TEAM = new RegExp(`(creatures|[a-zà-ÿ'-]+s|nazgûl)( and [a-zà-ÿ'-]+s)? you control( that [^.]*?| of the chosen type)? (have|gain|get [^.]*and (have|gain))[^.]*\\b${EVADE}\\b|creatures you control[^.]*can't be blocked|(creatures|each creature) (your opponents control|you don't control|target (player|opponent) controls|without flying)? ?can't block`);
const RE_EVADE_ONE = new RegExp(`(target|equipped|enchanted|that|another)( \\w+)? ?creature[^.]*((has|gains?|have) [^.]*\\b${EVADE}\\b|can't be blocked)|it (has|gains) [^.]*\\b${EVADE}\\b`);
const RE_MULT = /deals? (double|triple|twice|three times) (that|the) (damage|much)|(double|triple)s? (that|the) damage|deals that much damage plus/;
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, x: 4 }, wNum = s => NUM[s] ?? (+s || 1);

/** How much lifegain a card brings: 1 = steady or big, under 0.5 = too small to count. t = lowercase rules text. */
function lifeOf(t) {
  t = noReminder(t); let s = 0;
  if (/(^|\n|, )lifelink\b|(have|has) [^."]*lifelink/.test(t)) s = 1; else if (/gains? [^."]*lifelink|lifelink counter|with [^."]*lifelink/.test(t)) s = 0.7;
  for (const line of t.split("\n")) for (const m of line.matchAll(/you (?:each )?gain (\d+|x|that much|twice that much) life|you gain life equal|(?:and|then) gain (\d+|x) life/g)) {
    if (/for each/.test(line.slice(m.index)) || !/^\d+$/.test(m[1] || m[2] || "")) { s = Math.max(s, 1); continue; }
    const n = +(m[1] || m[2]), again = /\b(whenever|at the beginning|would)\b/.test(line.slice(0, m.index)) || /:/.test(line.slice(0, m.index)); s = Math.max(s, again ? 1 : n >= 4 ? 0.7 : n >= 3 ? 0.5 : 0.2);
  }
  if (/create[^.]*food tokens?/.test(t)) s = Math.max(s, /whenever|at the beginning|two|three/.test(t) ? 0.8 : 0.4);
  return s;
}
/** Everything a card does, with how well it does it: { ramp: 1.5, draw: 1, … }. t = its rules text from cardT. */
function cardWork(cd, t = cardT(cd)) {
  if (isType(cd, /Land/)) return {};
  t = noReminder(t); const w = {}, put = (k, v) => { if (v > (w[k] || 0)) w[k] = v; }, jobs = balJobs(cd), mv = cd.manaValue || 0, creature = isType(cd, /Creature/), pow = ftNum(cd.power) ?? 0, once = isType(cd, /Instant|Sorcery/);
  const life = lifeOf(t); if (life) put("life", life);
  for (const k of jobs) if (k !== "life") put(k, 1);
  if (w.ramp) { const two = /add (two|three|\{\w\}\{\w\})|add x mana/.test(t); w.ramp = (two ? 1.5 : 1) * (mv <= 2 ? 1.2 : mv >= 5 ? 0.7 : 0.9) * (/spend this mana only/.test(t) ? 0.7 : 1);
    if (/(instant|sorcery|noncreature|artifact|enchantment)( and \w+| or \w+)? spells you cast[^.]*cost \{\d\} less/.test(t)) w.ramp = 0.4;          // only helps some of the deck
    if (/\{\d\}(, [^:]*)?: add/.test(t) && !/\{t\}: add|treasure|search/.test(t)) w.ramp = 0.2; }                                          // pays mana to change its color
  const modes = /worth of modes/.test(t);      // the Seasons: pick modes until the budget is spent, the same one as often as you like
  if (w.draw) w.draw = modes ? 1 : /draws? a card for each/.test(t) ? 1.5 : /draws? (three|four|five|six|seven|x|that many)|draw cards equal|whenever|at the beginning|\{t\}[^.]*: draw|: draw/.test(t) ? (/draw a card, then discard/.test(t) ? 0.5 : 1.2) : 0.9; else if (/draws? a card/.test(t)) put("draw", 0.3);
  if (/draw (two|three) cards, then discard (two|three|a) card/.test(t) || /discards? (two|three) cards?[^.]*draws?/.test(t)) w.draw = Math.min(w.draw || 0, 0.7);
  if (/put (all|any number of) [^.]*cards? [^.]*(revealed this way|from among them) into your hand/.test(t)) put("draw", 1);                          // Goblin Ringleader
  if (w.tutor && !/search your library for (a|two|up to two) cards?\b/.test(t)) w.tutor = 0.7;
  if (w.ramp && /activate only if/.test(t)) w.ramp *= 0.6;
  if (w.removal) { const dmg = Math.max(0, ...[...t.matchAll(/deals? (\d+|x) damage to (any target|target creature|target planeswalker|any one target|up to)/g)].map(m => wNum(m[1]))), kill = /(destroy|exile|gain control of) (up to \w+ )?(another |other )?target (\w+ or )?(non\w+ )*(creature|permanent|attacking|tapped)|into (its|their) (owner's )?library|on (top|the bottom) of (its|their) owner's library/.test(t);
    w.removal = kill ? 1 : dmg ? Math.min(0.9, 0.15 + dmg * 0.17) : isType(cd, /Aura/) ? 0.7 : /sacrifices/.test(t) ? 0.7 : 0.6; if (mv >= 5 && once) w.removal *= 0.8; }
  // ---- ends games
  if (RE_MULT.test(t) && !/damage[^.]*to you\b[^.]*double/.test(t)) put("finish", /noncombat damage|damage plus/.test(t) ? 0.4 : once ? 1.5 : 1.3);
  if (/you win the game/.test(t)) put("finish", 1); else if (/takes? (an|two) extra turns?/.test(t)) put("finish", /\bvotes?\b|flip a coin/.test(t) ? 0.4 : 1);
  if (/(creatures|[a-zà-ÿ'-]+s) you control (have|gain) [^.]*double strike|double the power of/.test(t)) put("finish", 1.2);
  for (const m of t.matchAll(/(?:(?:creatures|[a-zà-ÿ'-]+s)(?: and [a-zà-ÿ'-]+s)? you control|other [a-zà-ÿ'-]+(?: creatures?)?) (?:each )?gets? \+(\d+|x)\/\+/g)) put("finish", m[1] === "x" ? 1.2 : Math.min(1.2, 0.35 * m[1]));
  for (const m of t.matchAll(/each opponent loses (\d+|x|half|life equal|that much)/g)) put("finish", /^\d+$/.test(m[1]) ? Math.min(1, m[1] / 5) : 0.9);
  if (/gets? \+\d\/\+\d for each other (attacking )?creature/.test(t)) put("finish", 1.2);                     // Coat of Arms, Shared Animosity
  if (/additional combat phase/.test(t)) put("combat", 1);
  // ---- gets through
  // "Goblins you control have menace" only helps part of the team
  if (RE_EVADE_TEAM.test(t)) put("evade", !/creatures you control|chosen type|creatures|can't block/.test((t.match(RE_EVADE_TEAM) || [""])[0]) ? 0.6 : /can't be blocked|flying/.test(t) ? 1.3 : 0.8);
  else if (RE_EVADE_ONE.test(t)) put("evade", /whenever|equipped|at the beginning|:/.test(t) ? 0.5 : 0.35);
  // ---- faster
  if (/(creatures|[a-zà-ÿ'-]+s) you control (have|gain) [^.]*haste/.test(t)) put("speed", 1.2);
  if (/put (a|an|any number of|up to \w+|all) [^.]*(creature|permanent) cards? [^.]*onto the battlefield/.test(t) || (DO.rean(t) && !/mana value [0-3] or less/.test(t))) put("speed", 1);
  else if (DO.rean(t)) put("speed", 0.6);
  if (/(creature|chosen type|[a-zà-ÿ'-]+)( creature)? spells you cast[^.]*cost \{\d\} less|spells you cast of the chosen type cost/.test(t) && !/(instant|sorcery|artifact|enchantment|noncreature)[^.]*cost \{\d\} less/.test(t)) put("speed", 0.8);
  { const m = t.match(/create (two|three|four|five|x|that many|a number of|\d+) [^.]*creature tokens?/); if (m) put("speed", Math.min(1.1, 0.3 * (NUM[m[1]] || 4))); }
  if (/create (a|an) [^.]*creature tokens? for each/.test(t)) { put("speed", 1); put("finish", 0.7); }      // Rise from the Tides: an army at once
  if (/(whenever|at the beginning|\bi, ii)[^.]*(create a[^.]*creature token|amass)/.test(t)) put("speed", 0.6); else if (/create a[^.]*creature token|\bamass\b/.test(t)) put("speed", 0.3);
  // ---- their board, not yours
  const foe = "(you don't control|your opponents control|an opponent controls|opponents control|that player controls|they control|target (player|opponent) controls)";
  if (new RegExp(`(destroy|exile|return|tap) (all|each) [^.]*(creature|permanent)s? [^.]*${foe}|damage[^.]* to each (other )?creature[^.]*${foe}|(creatures|each creature) ${foe} (each )?gets? -(\\d+|x)\\/-(?!0)|(destroy|exile) all [^.]*(aren't|isn't|not) of the (chosen )?(type|creature type)|creatures? [^.]*not of the chosen type`).test(t)) { const small = /deals? [12] damage to each|gets? -[12]\/-[12]\b/.test(t); put("clear", small ? 0.4 : 1.1); if (!w.wipe && !small) put("wipe", 0.6); else if (small) w.wipe = Math.min(w.wipe || 0, 0.3); }
  else if (w.wipe && /deals? [12] damage to each|gets? -[12]\/-[12]\b/.test(t)) w.wipe = 0.4;
  else if (/\boverload\b/.test(t) && /(creature|permanent) you don't control/.test(t)) put("clear", 1.2);
  if (/creatures you control with (power|toughness)[^.]*(1|2) or less can't be blocked/.test(t)) w.evade = 0.4;          // no help once they have counters on them
  // ---- stays safe
  if (/(creatures|permanents|[a-zà-ÿ'-]+s) you control (have|gain|phase out)[^.]*(hexproof|shroud|indestructible|protection from|phase)|creatures you control phase out/.test(t)) put("protect", 1.2);
  else if (/(has|have|gains?) [^.]*(hexproof|shroud|indestructible|protection from)|phases? out/.test(t)) put("protect", 0.7);
  if (/can't attack you|prevent all (combat )?damage|creatures [^.]*attack(ing)? you[^.]*(unless|get|loses)|you gain protection from everything|you have (hexproof|protection)/.test(t)) put("protect", 1);
  if (/creatures your opponents control have base power|tap all creatures (your opponents|target (player|opponent)) controls?/.test(t)) put("protect", 0.6);      // Flatline: their attack does nothing
  // ---- another one of your best card. "A copy of this" only makes more of itself
  { const m = t.match(/tokens? that(?:'s| is|'re| are) (?:a )?cop(?:y|ies) of (?!this\b|that card|a card|the exiled)([^.,]*)/);
    if (m && /you control|equipped creature/.test(t)) put("copy", /whenever|at the beginning|\{t\}[^.]*:/.test(t) ? 1.2 : 0.9); }
  // ---- scary
  if (creature) { const ev = new RegExp(`(^|\\n|, )${EVADE}\\b`).test(t) || /this can't be blocked/.test(t), grow = /(whenever|at the beginning)[^.]*\+1\/\+1 counters? on (this|it|each)/.test(t);
    const s = Math.max(0, pow - 2) * 0.22 + (ev ? 0.3 : 0) + (grow ? 0.5 : 0) + (pow >= 3 && /haste|double strike|\bmyriad\b/.test(t) ? 0.2 : 0) - Math.max(0, mv - pow - 1) * 0.15; if (s >= 0.3) put("threat", Math.min(1.3, s)); }
  if (/roll (a|two|x) d\d+/.test(t)) for (const k in w) w[k] *= 0.5;                                          // depends on the dice
  if (/as this( enchantment| permanent)? enters, choose [^.\n]* or /.test(t)) Object.entries(w).sort((a, b) => b[1] - a[1]).slice(1).forEach(([k]) => { w[k] *= 0.35; });      // the Sieges: you get one side, not both
  // a charm does one of these at a time
  if (/choose one( or both)? —/.test(t) && once) for (const k in w) w[k] *= 0.7;
  return w;
}

/** What a card really costs: "costs {1} less for each creature" is a cheap card with a big number on it. */
const realCost = (cd, t) => (cd.manaValue || 0) * (/this( spell)? costs \{[1x]\} less to cast,? (for each|where)/.test(t) ? 0.4 : 1);

/** Card worlds that people build a whole deck around ("Sauron's Army"): sets that belong together. */
const WORLDS = [["The Lord of the Rings", "LTR LTC HOB HOC"], ["Final Fantasy", "FIN FIC FCA"], ["Marvel", "MSH MSC SPM SPE MAR MDD"], ["Star Trek", "TRK TRC"], ["Avatar", "TLA TLE"], ["Ninja Turtles", "TMT TMC PZA"], ["Doctor Who", "WHO"], ["Fallout", "PIP"], ["Warhammer 40,000", "40K"], ["Assassin's Creed", "ACR"]].map(([label, s]) => ({ label, sets: new Set(s.split(" ")) }));
function deckWorld(R) {
  const own = R.cmdRows.concat(gUniq(R.main.filter(r => !isType(r.cd, /Land/)))); if (own.length < 12) return null;
  const w = WORLDS.map(w => ({ ...w, n: own.filter(r => w.sets.has(r.cd.setCode)).length })).sort((a, b) => b.n - a.n)[0];
  return w.n >= 10 && w.n >= own.length * 0.3 ? w : null;
}

/** How this deck wins. fight = how much it leans on attacking, 0 to 1. */
function winPlan(R, G = {}) {
  const goal = R.goals || {}, P = goalPicks(R), ids = [...P.main].map(e => e.th.id), n = R.main.concat(R.cmdRows).filter(r => isType(r.cd, /Creature/)).reduce((s, r) => s + (r.c.qty || 1), 0), share = n / Math.max(20, gQty(R.main) + 1);
  let fight = Math.max(0, Math.min(1, (share - 0.2) / 0.25));
  if (R.cmdRows.some(r => /combat damage|whenever [^.]*attacks?\b|attacking creatures?|additional combat/.test(r.t))) fight += 0.2;
  if (ids.some(id => id === "combat" || id === "eq" || id === "p1" || id === "tok" || id.startsWith("type:"))) fight += 0.15;
  const style = P.main.filter(e => e.th.fight != null).map(e => e.th.fight);                               // a picked playstyle says so itself
  if (style.includes(1)) fight = Math.max(fight + 0.15, 0.7);
  if (ids.some(id => ["spell", "counter", "altwin", "mill"].includes(id)) || (style.includes(0) && !style.includes(1))) fight *= 0.5;
  if (G.combo) fight *= 0.5; if (G.cedh) fight = 0;
  if (goal.main?.includes("combat") || (goal.fix || []).includes("evade")) fight = 1;
  fight = Math.min(1, fight);
  const how = G.cedh || G.combo ? "a combo" : fight >= 0.5 ? "combat damage" : ids.includes("altwin") ? "an alternate win" : "value and finishers";
  const trig = R.cmdRows.some(r => /when(ever)? this (enters|attacks)|whenever this or/.test(r.t));      // a copied commander does its thing again
  return { fight, how, trig, world: deckWorld(R) };
}
/** Every way this deck wins, the main one first: [{ k, short, text }]. "How it wins", "Wins by" and Swaps all read this one list.
    C = comboPlan(), or null while the combo check isn't in. A combo leads only in a deck built for it; otherwise it's the backup. */
function winWays(R, C = null) {
  const P = goalPicks(R), on = [...P.main, ...P.sub].map(e => e.th.id), asked = id => P.steer && !P.auto && P.main.some(e => e.th.id === id), isCombo = C?.verdict === "cedh" || C?.verdict === "combo";
  const W = winPlan(R, { combo: isCombo, cedh: C?.verdict === "cedh" }), fights = W.fight >= 0.5, out = [], add = (k, s, short, text) => out.push({ k, s, short, text });
  const nm = rs => gUniq(rs).slice(0, 3).map(r => `${R.copies.get(r.c.name) > 1 ? `${R.copies.get(r.c.name)} ` : ""}${cpShort(r.c.name)}`).join(", ");
  const often = C?.m.any >= 0.12;      // shows up often enough to be the plan, even in a deck that isn't a combo deck by the numbers (Lumra)
  if (C?.lines.length) add("combo", isCombo ? 100 : often ? 92 : 10, "a combo", `${isCombo || often ? "" : "as a backup, "}the combo ${C.lines[0].text}`);
  const inCombo = isCombo || often ? C.lines[0]?.pieces || [] : [], wins = R.wins.filter(r => !inCombo.includes(r.c.name));      // Thassa's Oracle is already in the combo
  if (wins.length) { const lib = wins.filter(r => /no cards in (it|your library)|cards in your library/.test(r.t));
    add("altwin", asked("altwin") ? 95 : 70, lib.length ? "drawing your whole library" : "an alternate win", lib.length ? `drawing your whole library with ${nm(lib)}${wins.length > lib.length ? `, or ${nm(wins.filter(r => !lib.includes(r)))}` : ""}` : `${nm(wins)} (says you win the game)`); }
  // a commander that gets big enough to kill someone alone (21 commander damage)
  for (const r of R.cmdRows.filter(r => isType(r.cd, /Creature/))) {
    const own = (r.cd.oracleText || "").match(/power (?:and toughness are each|is) equal to (the number of [^.]*)/i), pow = ftNum(r.cd.power) ?? 0, volt = on.includes("voltron") || on.includes("eq");
    if (own || volt || (pow >= 5 && new RegExp(`(^|\\n|, )${EVADE}\\b`).test(r.t))) add("cmd", asked("voltron") ? 95 : fights || volt ? 80 : 60, `commander damage with ${cpShort(r.c.name)}`, `commander damage with ${cpShort(r.c.name)}${own ? ` (its power is ${own[1]})` : ""}`);
  }
  if (on.includes("steal")) add("steal", fights ? 85 : 50, "the opponents' own creatures", "beating down with the opponents' own creatures");
  if (on.includes("tok")) add("tok", fights ? 85 : 50, "a wide board of tokens", "a wide board of tokens and a pump effect");
  const drain = R.main.concat(R.cmdRows).filter(r => /whenever [^.]*, [^.]*each opponent loses (\d+|x|that much) life/.test(r.t));
  if (drain.length) add("drain", 45, "draining the table", `draining the table with ${nm(drain)}`);
  const air = R.evasive.filter(r => (ftNum(r.cd.power) ?? 4) >= 2);      // Birds of Paradise doesn't beat anyone down
  if (fights || air.length || !out.length) add("combat", fights && air.length >= 4 ? 90 : 40, "combat damage", air.length ? `combat with ${air.length} evasive creature${air.length === 1 ? "" : "s"} (${nm(air)})` : `combat with ${R.creatures.length} creatures${out.length ? "" : ". No clear finisher: consider adding one"}`);
  return out.sort((a, b) => b.s - a.s);
}
/** What each job is worth: [value of one card, low end, usual, plenty]. The first five and tutors use the bracket's own numbers. */
function workWorth(BAL, W, fix = [], G = {}) {
  const f = W.fight, T = { finish: [1.8 + 2.2 * f, 2, 4, 6], combat: [4 * f, 3, 4, 6], evade: [0.4 + 3 * f, 4, 6, 8], speed: [0.3 + 2.2 * f, 5, 9, 12], clear: [1.4 + 1.8 * f, 2, 3, 5], protect: [1.4 + 1.2 * f, 3, 5, 7], threat: [0.1 + 2.5 * f, 6, 12, 18], copy: [W.trig ? 2.4 : 1.2, 1, 3, 5] };
  if (G.combo) T.finish[0] *= 0.4;                                                                          // the combo is the finisher
  const base = { ramp: 2.6, draw: 2.8, removal: 2.8 + 0.8 * f, wipe: 2.4 - f, counter: 2, tutor: 1.6, life: 2 };
  for (const r of BAL.rows) if (base[r.k]) T[r.k] = [base[r.k], r.lo, r.med, r.hi];
  for (const k of fix) if (T[k]) T[k] = [T[k][0] * 1.5, T[k][1] + 2, T[k][2] + 3, T[k][3] + 4];
  return T;
}
/** Value of having n of a job: full price up to the low end (and more when there are hardly any), then less and less. */
function worthOf([v, lo, med, hi], n) {
  let s = 0, at = 0; for (const [to, m] of [[lo, 1.6], [Math.max(lo, med), 0.9], [Math.max(lo, med, hi), 0.45], [Infinity, 0.12]]) { if (n <= at) break; s += (Math.min(n, to) - at) * m; at = to; }
  return s * v;
}
const workSum = rows => { const S = {}; for (const r of rows) for (const [k, v] of Object.entries(r.w ||= cardWork(r.cd, r.t))) S[k] = (S[k] || 0) + v * (r.c.qty || 1); return S; };
/** The whole deck's jobs, added up. */
const deckValue = (T, S) => Object.keys(T).reduce((s, k) => s + worthOf(T[k], S[k] || 0), 0);
/** Deck after minus deck before, for the jobs: out and inn are cardWork() results (either can be empty). */
function workDelta(T, S, out = {}, inn = {}) {
  // two jobs on one card are worth nearly twice as much; the fourth little thing it does is worth little (you cast it once)
  let d = 0; const each = []; for (const k of new Set([...Object.keys(out), ...Object.keys(inn)])) if (T[k]) each.push(worthOf(T[k], Math.max(0, (S[k] || 0) - (out[k] || 0) + (inn[k] || 0))) - worthOf(T[k], S[k] || 0));
  each.sort((a, b) => Math.abs(b) - Math.abs(a)).forEach((v, i) => d += v * [1, 0.85, 0.6, 0.35][Math.min(3, i)]);
  return d;
}
/** Searches for the parts a fighting deck needs. */
const WP_Q = {
  combat: `o:"additional combat phase"`,
  evade: `(o:"creatures you control" (o:"can't be blocked" or o:"have flying" or o:"gain flying" or o:"gain trample" or o:"have trample" or o:"have menace" or o:"gain menace")) -t:land`,
  clear: `(o:"creatures your opponents control get -" or o:"each creature your opponents control" or o:"each creature you don't control" or o:"creatures you don't control" or o:"all creatures your opponents control" or keyword:overload or o:"creatures that aren't of the chosen type" or o:"creatures of the chosen type") (t:instant or t:sorcery or t:creature or t:enchantment) -t:land`,
  speed: `(o:"creatures you control have haste" or o:"creatures you control gain haste" or o:"creature card from your hand onto the battlefield" or o:"creature spells you cast cost" or (o:"creature cards" o:graveyard o:"onto the battlefield")) -t:land`,
  finish: `(o:"double that damage" or o:"triple that damage" or o:"creatures you control gain double strike" or o:"creatures you control get +3" or o:"creatures you control get +x") -t:land`,
};
const planQs = W => { const q = W.fight >= 0.5 ? ["combat", "evade", "clear", "speed", "finish"].map(k => WP_Q[k]) : W.fight > 0.2 ? [WP_Q.finish, WP_Q.clear] : [WP_Q.clear];
  if (W.world) q.push(`(${[...W.world.sets].map(s => "set:" + s.toLowerCase()).join(" or ")}) -t:land`); return q; };

/* Fine tune: the "check as many boxes as possible" way of building (Plus1Plus1's style).
   1. Every payoff card in the deck (commander included) is read for exactly what it WANTS: creatures dying, colorless
      creatures dying, power 2 or less entering, a 5+ mana creature cast, a spell on an opponent's turn, something
      leaving without dying, any player discarding, a Dwarf attacking…
   2. Every card in the deck is checked against every want, so each payoff shows how many cards feed it.
   3. Suggestions are ranked by how many of the deck's payoffs they feed at once ("checks 4 boxes: Meren · Azlask…").
   4. Cards that feed nothing and aren't ramp/draw/removal are the weakest links (cut first).
   5. Combos one card away (Commander Spellbook), filtered to the deck's power level.
   Rough draft (synergy.js) stays the broad view; tapping a theme there opens this one filtered to it. */
"use strict";

const ftNum = s => { const m = String(s ?? "").match(/^\d+/); return m ? +m[0] : null; };
const ftCreature = cd => isType(cd, /Creature/);
const ftTokCreature = t => /create[^.]*creature tokens?|create[^.]*\d+\/\d+[^.]*tokens?|eldrazi (spawn|scion)|amass|populate/.test(t);
const BLINK_Q = `((o:"exile target creature you control" or o:"exile another target creature you control" or o:"exile up to one target creature you control" or o:"exile target nontoken creature you control" or o:"exile any number of target creatures you control") o:return)`;
const PLURAL = w => w.replace(/ves$/, "f").replace(/(ss)es$/, "$1").replace(/([^s])s$/, "$1");

/* Each want: what payoff text asks for (pay → true or a parameter), what feeds it, and a search for more feeders.
   th = the Rough-draft themes it belongs to (for the theme filter). */
const WANTS = [
  { id: "dies", gen: 0.9, th: ["sac"], label: "creatures dying",
    pay: t => /whenever (a|another|one or more)( other)?( nontoken)? creatures?( you control)? (dies|die)\b|whenever you sacrifice (a|another|one or more) (other )?(creature|permanent)s?|whenever (a|another) creature is put into (a|your) graveyard|whenever this or another creature dies/.test(t),
    feed: (t, cd) => DO.outlet(t) || ftTokCreature(t) || /\bpersist\b|\bundying\b|when this dies|\bexploit\b|\bblitz\b|sacrifice (a|another) creature|toughness 0|0 toughness/.test(t) || (ftCreature(cd) && ftNum(cd.toughness) === 0),
    q: () => `(o:"sacrifice a creature:" or o:"sacrifice another creature:" or keyword:persist or keyword:undying or (t:creature o:"when ~ dies" o:create))` },
  { id: "cdies", th: ["sac"], label: "colorless creatures dying",
    pay: t => /colorless creatures? (you control )?(dies|die)\b/.test(t),
    feed: (t, cd) => (ftCreature(cd) && !cd.colors) || /eldrazi (spawn|scion)|\bservo\b|\bthopter\b|colorless [^.]*creature tokens?|(all )?(permanents|creatures) (are|you control are) colorless/.test(t),
    q: () => `((t:creature c:c -t:vehicle (o:"when ~ dies" or o:create or keyword:modular)) or o:"eldrazi spawn" or o:"eldrazi scion")` },
  { id: "small", th: ["tok"], label: n => `power ${n} or less creatures`,
    pay: t => (t.match(/whenever [^.]*creatures? (?:you control )?with power (\d+) or less/) || [])[1] || null,
    feed: (t, cd, n) => (ftCreature(cd) && ftNum(cd.power) != null && ftNum(cd.power) <= +n) || ftTokCreature(t),
    q: n => `t:creature pow<=${n} (o:create or o:"when ~ dies" or o:"when ~ enters")` },
  { id: "big", th: [], label: n => `casting creatures with mana value ${n}+`,
    pay: t => (t.match(/cast a creature spell with mana value (\d+) or greater/) || [])[1] || null,
    feed: (t, cd, n) => ftCreature(cd) && ((cd.manaValue || 0) >= +n || /\{x\}/i.test(cd.manaCost || "")),
    q: n => `t:creature (mv>=${n} or m:x) (o:"when you cast" or o:"when ~ enters" or o:"when ~ dies")` },
  { id: "spells", th: ["spell"], label: "casting instants and sorceries",
    pay: t => /whenever you cast (an|a|your first|your second) (instant or sorcery|instant|sorcery)( spell)?|\bmagecraft\b|instant (and|or) sorcery spells you cast cost/.test(t),
    feed: (t, cd) => isType(cd, /Instant|Sorcery/),
    q: () => `(t:instant or t:sorcery) (m:x or o:draw or o:copy)` },
  { id: "noncre", th: ["spell"], label: "casting noncreature spells",
    pay: t => /whenever you cast a noncreature spell/.test(t),
    feed: (t, cd) => !ftCreature(cd) && !isType(cd, /Land/),
    q: () => `-t:creature -t:land (o:draw or o:create) mv<=3` },
  { id: "oppturn", th: ["counter", "spell"], label: "casting spells on opponents' turns",
    pay: t => /whenever you cast [^.]*during (an|each) opponent's turn|whenever you cast your first spell during each opponent's turn/.test(t),
    feed: (t, cd) => isType(cd, /Instant/) || /\bflash\b/.test(t),
    q: () => `(t:instant or keyword:flash) -t:land (m:x or o:draw or o:create or o:exile)` },
  { id: "combat", th: ["spell"], label: "casting spells during combat",
    pay: t => /whenever you cast a spell during combat/.test(t),
    feed: (t, cd) => isType(cd, /Instant/) || /\bflash\b/.test(t),
    q: () => `t:instant (m:x or o:"creatures you control get")` },
  { id: "nodie", th: ["etb"], label: "things leaving without dying", spells: false,
    pay: t => /leaves? the battlefield without dying|(is|are) put into exile from the battlefield/.test(t),
    feed: t => DO.blink(t) || /exile [^.]*target[^.]*(artifacts?|creatures?)[^.]*\. return (the exiled cards|those cards|them|it)|return (target|another target|up to one target) (creature|permanent|nonland permanent)s? you (control|own) to (its owner's|your) hand|\bmyriad\b|\bencore\b|exile (it|them|those tokens) at (the )?(beginning of the next end step|end of combat)/.test(t),
    q: () => BLINK_Q },
  { id: "leave", gen: 0.7, th: ["etb", "sac"], label: "your permanents leaving the battlefield",
    pay: t => /(a|another|one or more) (nontoken )?(permanents?|nonland permanents?|artifacts?|enchantments?) you control (leaves|left) the battlefield|\brevolt\b/.test(t),
    feed: (t, cd) => DO.outlet(t) || DO.blink(t) || (isType(cd, /Land/) && /search your library/.test(t) && /sacrifice this/.test(t)) || /create[^.]*(treasure|clue|food|blood) tokens?/.test(t),
    q: () => `(o:"sacrifice a creature:" or o:"sacrifice another creature:" or (o:create (o:"clue token" or o:"treasure token") (o:whenever or o:"at the beginning")))` },
  { id: "discard", th: ["rean"], label: "players discarding",
    pay: t => /whenever (a player|an opponent|you|one or more (players|opponents)) discards?|who discarded a card|discarded (a card )?this turn|for each card discarded/.test(t),
    feed: t => /(each|target) (player|opponent)s? discards?|each player discards|discards? (their|your) hand|then discards? (a|two|that many)|discard (a|two|x) cards?|\bwheel\b|\bmadness\b/.test(t),
    q: () => `(o:"each opponent discards" or o:"each player discards" or o:"target opponent discards" or o:"each player draws" o:discard)` },
  { id: "ench", th: ["ench"], label: "enchantments",
    pay: t => /whenever you cast an enchantment|\bconstellation\b|whenever (an|another|one or more) (nontoken )?enchantments? (you control )?enters?|for each enchantment you control|enchantments you control (get|have)/.test(t),
    feed: (t, cd) => isType(cd, /Enchantment/),
    q: () => `t:enchantment (o:draw or o:create or o:whenever) mv<=4` },
  { id: "art", gen: 0.8, th: ["art"], label: "artifacts",
    pay: t => /whenever you cast an artifact|whenever (an|another|one or more) (nontoken )?artifacts? (you control )?(enters?|are put)|for each artifact you control|\bmetalcraft\b|affinity for artifacts|\bimprovise\b|artifacts you control (get|have)|number of artifacts you control|whenever you sacrifice (an|another|one or more) artifacts?|whenever an artifact is put into a graveyard/.test(t),
    feed: (t, cd) => DO.art(t, cd) || isType(cd, /Artifact/),
    q: () => `t:artifact mv<=2 -t:equipment (o:draw or o:create or o:sacrifice or o:"{t}")` },
  { id: "treasure", th: ["art"], label: "Treasure",
    pay: t => /whenever you sacrifice (a|one or more) treasures?|for each treasure|treasures? you control|whenever (a|one or more) treasures?/.test(t),
    feed: t => /treasure tokens?/.test(t) && /create/.test(t),
    q: () => `o:create o:"treasure token" (o:whenever or o:"at the beginning")` },
  { id: "land", th: ["land"], label: "lands entering (landfall)",
    pay: t => DO.landUse(t) || /whenever (a|one or more) lands? (you control )?(enters?|is put into)/.test(t),
    feed: (t, cd) => DO.land(t) || (isType(cd, /Land/) && /search your library/.test(t)),
    q: () => `(o:"play an additional land" or o:"put a land card from your hand onto the battlefield" or ((t:sorcery or t:instant) o:"search your library" o:land o:"onto the battlefield"))` },
  { id: "oppdies", th: ["dt"], label: "opponents' creatures dying",
    pay: t => /creatures? an opponent controls (dies|die)|creatures? your opponents control (dies|die)|whenever a creature dealt damage by this[^.]*dies|whenever a creature dies\b(?! [^.]*you control)/.test(t),
    feed: (t, cd) => ROLES[2].test(t, cd) || ROLES[3].test(t, cd) || DO.dt(t),
    q: () => `((o:"destroy target creature" or o:"exile target creature" or o:"destroy all creatures") (t:instant or t:sorcery) mv<=4)` },
  { id: "attack", gen: 0.6, th: [], label: "attacking", noWeak: true,
    pay: t => /whenever (this|this and[^,]*|a creature you control|one or more (other )?creatures you control|you|another creature you control|(a|an|another|one or more) [a-zà-ÿ]+s? you control) attacks?\b(?! you)|whenever equipped creature attacks|whenever you attack|at the beginning of combat on your turn/.test(t),
    feed: t => /additional combat phase|creatures you control (have|gain) haste|untap all creatures you control/.test(t),
    q: () => `(o:"additional combat phase" or o:"creatures you control have haste" or o:"creatures you control gain haste")` },
  { id: "hits", gen: 0.35, th: ["eq"], label: "combat damage to players",
    pay: t => /whenever [^.]*deals? combat damage to (a player|an opponent|one or more players|that player)/.test(t),
    feed: (t, cd) => (ftCreature(cd) && /\b(flying|menace|trample|shadow|horsemanship)\b|can't be blocked/.test(t)) || (!ftCreature(cd) && /(has|have|gains?|gets? [^.]*and) (flying|menace|trample|double strike)|can't be blocked/.test(t)),
    q: () => `(o:"can't be blocked" or o:"gains flying" or o:"has flying" or o:"has double strike" or o:"have double strike") (t:equipment or t:aura or t:instant or t:sorcery)` },
  { id: "enter", gen: 0.7, th: ["etb", "tok"], label: "creatures entering",
    pay: t => /whenever (a|another|one or more)( other)?( nontoken)? creatures? (you control )?enters?\b|whenever (a|another) creature enters (the battlefield )?under your control/.test(t),
    feed: t => ftTokCreature(t) || DO.blink(t),
    q: () => `o:create o:"creature token" (o:whenever or o:"at the beginning")` },
  { id: "tok", gen: 0.8, th: ["tok"], label: "tokens",
    pay: t => /whenever you create (a|one or more) [^.]*tokens?|tokens? you control (get|have)|for each (creature )?token you control|if [^.]*tokens? would be created/.test(t),
    feed: t => DO.tok(t),
    q: () => `o:create o:token (o:whenever or o:"at the beginning")` },
  { id: "p1", th: ["p1"], label: "+1/+1 counters",
    pay: t => /whenever (one or more )?\+1\/\+1 counters? (are|is) put|with (a|one or more) \+1\/\+1 counters? on (it|them)|for each \+1\/\+1 counter|if [^.]*\+1\/\+1 counters? would be put/.test(t),
    feed: t => DO.p1(t) || /proliferate/.test(t),
    q: () => `(o:"+1/+1 counter" (o:whenever or o:"at the beginning") or o:proliferate)` },
  { id: "m1", th: ["p1", "dt"], label: "-1/-1 counters",
    pay: t => /whenever (you put )?one or more -1\/-1 counters? (are|is)? ?put|for each -1\/-1 counter|with (a|one or more) -1\/-1 counters? on (it|them)|if [^.]*-1\/-1 counters? would be put|creatures? with -1\/-1 counters/.test(t),
    feed: t => /put[^.]*-1\/-1 counters?|-1\/-1 counters? on (target|each|it|that|up to)|\bwither\b|\binfect\b|\bpersist\b/.test(t),
    q: () => `(o:"-1/-1 counter" or keyword:wither) -o:"with a -1/-1 counter on it"` },
  { id: "res", th: ["p1"], label: k => `more ${k} counters`,
    pay: t => (t.match(/(you get|you have|number of|for each) (an? |\w+ )?(experience|energy|rad|oil) counters?/) || [])[3] || null,
    feed: (t, cd, k) => /proliferate|double the number of (each kind of )?counters (you have|on each)|each kind of counter|twice that many [^.]*counters/.test(t) || (/that many plus one/.test(t) && /yourself|or you\b/.test(t)) || new RegExp(`you get (an?|\\w+) ${k} counters?`).test(t),
    q: () => `(o:proliferate or o:"double the number of" o:counters)` },
  { id: "draw", gen: 0.7, th: ["draw"], label: "drawing cards",
    pay: t => /whenever (you|a player|an opponent|each player) draws? (a|your second|one or more|\w+)? ?cards?|for each card you've drawn/.test(t),
    feed: t => DO.draw(t),
    q: () => `o:draw (o:whenever or o:"at the beginning") -t:land` },
  { id: "life", th: ["life"], label: "gaining life",
    pay: t => DO.lifeUse(t),
    feed: t => DO.life(t),
    q: () => `o:gain o:life (o:whenever or o:"at the beginning") t:creature` },
  { id: "equip", th: ["eq"], label: "equipment",
    pay: t => /equipped creatures? you control|whenever (an equipment|one or more equipment|equipment) (becomes attached|you control|enters)|for each equipment|equip abilit(y|ies) you activate|equip costs?|whenever you attach|equipment you control|equipment cards?|whenever (this|a creature you control) becomes equipped/.test(t),
    feed: (t, cd) => isType(cd, /Equipment/) || /equip abilit(y|ies)|equip costs?|equipment cards?|attach target equipment/.test(t),
    q: () => `t:equipment (o:"whenever equipped creature" or o:"equipped creature gets +")` },
  { id: "aura", th: ["eq"], label: "auras",
    pay: t => /enchanted creatures? you control|for each aura|whenever (an aura|you cast an aura)|aura spells/.test(t),
    feed: (t, cd) => isType(cd, /Aura/),
    q: () => `t:aura (o:"enchanted creature gets" or o:"enchanted creature has")` },
  { id: "historic", gen: 0.7, th: ["art"], label: "historic spells (artifacts, legends, sagas)",
    pay: t => /whenever you cast a historic spell|historic spells? you cast|\bstoried\b|artifacts, legendaries, and\/or sagas/.test(t),
    feed: (t, cd) => isType(cd, /Legendary|Artifact|Saga/),
    q: () => `(t:legendary or t:artifact) -t:land (o:draw or o:create) mv<=3` },
  { id: "wordy", th: ["spell"], label: "wordy spells (4+ lines of rules text)",
    pay: t => /\bwordy spell/.test(t),
    feed: (t, cd) => !isType(cd, /Land/) && (cd.oracleText || "").split("\n").filter(l => l.trim() && !/^\(.*\)$/.test(l.trim())).length >= 4,
    q: () => `-t:land (t:saga or t:class or t:case or o:"choose one —" or o:"choose two —" or o:"choose three —") mv<=4` },
  { id: "flood", th: ["land", "etb"], label: "more lands with a flood counter",
    pay: t => /flood counters?/.test(t),
    feed: t => /additional combat phase|counters? on (target|each|up to \w+ target) lands?/.test(t) || DO.blink(t) || DO.land(t),
    q: () => `(o:"additional combat phase" or ${BLINK_Q} or o:"play an additional land" or o:"put a land card from your hand onto the battlefield")` },
  { id: "retrig", th: ["etb"], cmdOnly: true, label: "your commander entering or attacking again",
    pay: t => /whenever this (enters or attacks|attacks or enters|enters)\b/.test(t),
    feed: t => DO.blink(t) || /additional combat phase/.test(t),
    q: () => `(o:"additional combat phase" or ${BLINK_Q})` },
  { id: "legend", th: [], label: "legendary spells",
    pay: t => /whenever you cast a legendary spell|legendary (creatures|permanents) you control|for each legendary/.test(t),
    feed: (t, cd) => isType(cd, /Legendary/),
    q: () => `t:legendary -t:land (o:draw or o:create) mv<=3` },
  { id: "typal", th: ["typal"], label: ty => /^(Eldrazi|Nazgûl|Sliver|Phyrexian)$/.test(ty) ? ty : ty.endsWith("f") ? ty.slice(0, -1) + "ves" : `${ty}s`,
    pay: (t, cd, types) => {
      const re = /(?:other|another|each|all) ([a-zà-ÿ'-]+?)s? you control|all ([a-zà-ÿ'-]+?)s? (?:have|get|gain)|number of ([a-zà-ÿ'-]+?)s? you control|sacrifice (?:a|an|another) ([a-zà-ÿ'-]+?)\b|that's (?:a token or )?an? ([a-zà-ÿ'-]+?)\b|([a-zà-ÿ'-]+?)s? you control (?:get|have|gain)|whenever (?:a|an|another|one or more)(?: other)? ([a-zà-ÿ'-]+?)s? (?:you control )?(?:attacks?|dies|die|enters?|deals)|([a-zà-ÿ'-]+?) spells? you cast|for each ([a-zà-ÿ'-]+?) you control|([a-zà-ÿ'-]+?) creatures? you control|untapped ([a-zà-ÿ'-]+?)s? you control|([a-zà-ÿ'-]+?)s you control/g;
      for (const m of t.matchAll(re)) for (const w of m.slice(1).filter(Boolean)) { const k = types.get(w) || types.get(PLURAL(w)) || types.get(PLURAL(w + "s")); if (k) return k; }
      return null; },
    feed: (t, cd, ty) => new RegExp(`\\b${ty}\\b`, "i").test((cd.typeLine || "").split(" // ")[0]) || /\bchangeling\b|chooses? a creature type/.test(t) || new RegExp(`create[^.]*\\b${ty.toLowerCase()}\\b[^.]*tokens?`).test(t),
    q: ty => `(t:"${ty}" or keyword:changeling) -t:land` },
  { id: "poison", th: ["poison"], label: "poison counters",
    pay: t => /(for each|has (\w+ )?or more|number of) poison counters?|whenever [^.]*poison counter|opponents? (with|who has) (\w+ )?poison/.test(t),
    feed: t => DO.poison(t) || /proliferate/.test(t),
    q: () => `(keyword:infect or keyword:toxic or o:"poison counter" or o:proliferate)` },
  { id: "dt", th: ["dt"], label: "deathtouch",
    pay: t => /creatures? (you control )?with deathtouch|deathtouch creatures/.test(t),
    feed: t => DO.dt(t),
    q: () => `((keyword:deathtouch t:creature) or o:"gains deathtouch" or o:"have deathtouch")` },
  { id: "crown", th: ["crown"], label: "the monarch",
    pay: t => /(you're|you are|isn't|is) the monarch|the monarch controls|attacks you[^.]*loses? \d+ life/.test(t),
    feed: t => DO.crown(t),
    q: () => `(o:"become the monarch" or o:"becomes the monarch")` },
  { id: "ring", th: [], label: "the Ring tempting you",
    pay: t => /whenever the ring tempts you|your ring-bearer|ring-bearer you control|if (you|your) ring-bearer/.test(t),
    feed: t => t.replace(/whenever the ring tempts you/g, "").includes("the ring tempts you"),
    q: () => `o:"the ring tempts you" -o:"whenever the ring tempts you"` },
  { id: "steal", th: ["steal"], label: "stolen cards",
    pay: t => DO.notOwn(t),
    feed: t => DO.steal(t) || DO.theirGy(t) || DO.theirCards(t) || /exile (another )?target [^.]*\.[^.]*you may cast that card/.test(t) || /copy target (instant or sorcery |instant |sorcery )?spell|copy target spell/.test(t),
    q: () => `(o:"gain control of target creature" or o:"from an opponent's graveyard" or o:"you don't own")` },
  { id: "gy", gen: 0.55, th: ["rean"], label: "a full graveyard",
    pay: t => /\bdelirium\b|\bthreshold\b|for each (creature )?card in your graveyard|(creature )?cards? in your graveyard|whenever one or more (creature )?cards (are put into|leave) your graveyard|creature cards? from your graveyard (on)?to the battlefield/.test(t),
    feed: t => DO.fill(t),
    q: () => `(o:mill or o:surveil or (o:discard o:draw)) (t:instant or t:sorcery or t:creature) mv<=3` },
];
const WANT = Object.fromEntries(WANTS.map(w => [w.id, w]));

/** Creature types the deck could care about: every subtype on a creature, kindred or token-maker in the deck, plus Gods. */
function ftTypes(rows) {
  const types = new Map([["god", "God"]]);
  for (const r of rows) for (const face of (r.cd.typeLine || "").split(" // ")) { const [sup, sub] = face.split(" — ");
    if (sub && /Creature|Kindred|Tribal/.test(sup)) for (const ty of sub.split(" ")) if (ty) types.set(ty.toLowerCase(), ty); }
  for (const w of ["creature", "token", "nontoken", "artifact", "enchantment", "land", "permanent", "spell", "card", "other", "attacking", "blocking", "legendary", "equipped", "enchanted", "tapped", "untapped"]) types.delete(w);
  return types;
}

/** Wording the deck repeats (e.g. 9 Nazgûl, or several cards that say "the Ring tempts you"): any 4–6 word phrase
    on 3+ cards (copies count) that isn't everyday rules text and isn't already a want becomes one. */
const FT_COMMON = /(look at the top|search your library|into your hand|onto the battlefield|untap another target|whenever a player casts|of your library|^whenever (a|an|another|one or more) (other )?creatures?|where x is|as an additional cost|activate only|this ability|you may pay|^(return|exile|destroy) target|^(it|that creature) (gains|gets)|^target (creature|player|opponent)|other creatures you control|top card of your library|counter on each|additional cost to cast|any number of cards named|creatures you control have)|^(until end of turn|at the beginning of|target creature you control|creatures you control get|you may|this turn|put a \+1\/\+1 counter|draw a card|each opponent|enters tapped|add one mana|of any color|you control|deals? \d+ damage|create a|it gains|the battlefield)/;
function ftShared(rows, have) {
  const count = new Map(), by = new Map();
  for (const r of rows) {
    const words = r.t.replace(/\([^)]*\)/g, " ").replace(/[^a-zà-ÿ0-9+/' -]+/g, " | ").split(/\s+/).filter(Boolean), seen = new Set();
    for (let n = 6; n >= 4; n--) for (let i = 0; i + n <= words.length; i++) { const g = words.slice(i, i + n); if ((i > 0 && words[i - 1] !== "|") || g.includes("|") || g.includes("this")) continue; /* phrases that start a sentence */ const k = g.join(" "); if (!seen.has(k)) { seen.add(k); count.set(k, (count.get(k) || 0) + Math.min(r.c.qty || 1, 4)); by.set(k, (by.get(k) || []).concat(r)); } }
  }
  const out = [], taken = [];
  for (const [k, c] of [...count.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)) {
    if (c < 3 || FT_COMMON.test(k) || /^(and|or|the|a|an|of|to|you|that|it|with|for|on|if|then)\b|\b(and|or|the|a|an|of|to|that|with|for|on|if|then|your|their|its)$/.test(k) || taken.some(t => t.includes(k) || k.includes(t))) continue;
    const rs = by.get(k); if (rs.length < 2 && taken.some(t => by.get(t).includes(rs[0]))) continue;     // one phrase per lone card
    if (have.some(I => I.payoffs.length && rs.every(r => I.payoffs.includes(r) || I.feeds?.includes(r)))) continue;
    taken.push(k);
    out.push({ w: { id: "shared", th: [], gen: 0.6, pay: () => null, feed: t => t.includes(k), q: () => `o:"${k.replace(/"/g, "")}"` }, p: k, key: "shared|" + k, label: `"${k}" (your cards keep saying it)`,
      payoffs: rs, feeds: rs, n: c, weight: Math.min(3, c), cmd: rs.some(r => r.cmd), weak: false });
    if (out.length >= 3) break;
  }
  return out;
}

/** Read the deck's payoffs and what feeds them. */
function ftRead(R) {
  const types = ftTypes(R.rows);
  const all = R.cmdRows.concat(R.main), feeders = R.main.concat(R.lands);
  const inst = new Map();                                       // "id|param" → { w, p, key, payoffs:[rows], label }
  for (const r of all) for (const w of WANTS) {
    if (!r.cmd && (w.cmdOnly || (isType(r.cd, /^(Instant|Sorcery)/) && !["gy", "steal"].includes(w.id)))) continue;   // one-shot spells aren't engines
    const p = w.pay(r.t, r.cd, types); if (!p) continue;
    const key = w.id + (p === true ? "" : "|" + p);
    if (!inst.has(key)) inst.set(key, { w, p: p === true ? null : p, key, payoffs: [], label: typeof w.label === "function" ? w.label(p) : w.label });
    const I = inst.get(key); if (!I.payoffs.includes(r)) I.payoffs.push(r);
  }
  const list = [...inst.values()];
  for (const I of list) {
    I.feeds = feeders.filter(r => !(I.payoffs.length === 1 && I.payoffs[0] === r && (r.c.qty || 1) === 1) && I.w.feed(r.t, r.cd, I.p));
    I.n = I.feeds.reduce((s, r) => s + (r.c.qty || 1), 0);            // 24 Rat Colony count as 24
    I.weight = I.payoffs.reduce((s, r) => s + (r.cmd ? 4 : Math.min(r.c.qty || 1, 4)), 0);   // 9 Nazgûl count as a big payoff
    I.cmd = I.payoffs.some(r => r.cmd);
    I.weak = !I.w.noWeak && I.n < Math.max(4, Math.min(10, I.weight * 3));
  }
  // thin deck (no strong payoff besides the commander): the commander's wants lead
  const strongest = Math.max(0, ...list.map(I => I.weight - (I.cmd ? 4 : 0)));
  if (strongest < 4) for (const I of list) if (I.cmd) I.weight += 3;
  list.sort((a, b) => b.weight - a.weight || b.n - a.n);
  const active = list;
  for (const I of ftShared(all, list)) list.push(I);
  // what each deck card feeds (for the cut list) and whether it's a payoff itself
  const fedBy = new Map(); for (const I of active) for (const r of I.feeds) fedBy.set(r, (fedBy.get(r) || []).concat(I));
  const isPay = new Set(active.flatMap(I => I.payoffs));
  const STAPLE = /(target|each) (player|opponent) (reveals|discards)|you control enchanted (creature|permanent|artifact)|exchange control|gains? control of|put (two|three|\w+) of them into your hand|into your hand and the rest|(destroy|exile) target (non\w+ )?(creature|artifact|enchantment|permanent|planeswalker|nonland)|gets? -\d+\/-\d+|-x\/-x|deals? (\d+|x) damage to (any target|target|each)|counter target|(target|each) (player|opponent) sacrifices|draw (a|two|three|x) cards?|add \{|search your library/;
  const FINISH = /creatures you control get \+\d+\/\+\d+|(white|blue|black|red|green|other|all|attacking|[a-z]+s you control) creatures? (you control )?get \+\d+\/\+\d+|[a-z]+s you control get \+\d+\/\+\d+|creatures you control (gain|have) (trample|double strike|indestructible)|additional combat phase|each opponent loses \d+|double the power|you win the game|\bannihilator\b/;
  const copies = R.main.some(r => (r.c.qty || 1) >= 5), COPY = /\bripple\b|same name|cards? named/;
  const CHEAT = /put (a|an|any number of) [^.]*(creature|permanent) cards? [^.]*from your hand onto the battlefield|(exile|destroy) all (attacking )?creatures|each creature/;
  const keep = r => FINISH.test(r.t) || CHEAT.test(r.t) || (copies && COPY.test(r.t)) || /\b(hexproof|shroud|indestructible|protection from|phase out)\b/.test(r.t) || (r.cd.edhrecRank ?? 99999) < 400;
  const role = r => keep(r) || ROLES.some(ro => ro.test(r.t, r.cd)) || STAPLE.test(r.t) || (typeof cardRoles === "function" && Object.values(cardRoles(r.cd)).some(Boolean));
  const cuts = R.main.filter(r => !fedBy.has(r) && !isPay.has(r) && !role(r)).sort((a, b) => (b.cd.edhrecRank ?? 99999) - (a.cd.edhrecRank ?? 99999));
  const keepHard = r => FINISH.test(r.t) || (copies && COPY.test(r.t)) || /\b(hexproof|shroud|indestructible|protection from|phase out)\b/.test(r.t) || DO.win(r.t);
  return { list, active, fedBy, isPay, cuts, types, keep, keepHard };
}

/** How competitive the deck reads (from the Info tab's power score) and what that means for suggestions. */
function ftGoal(d, cs) {
  const P = typeof deckPower === "function" ? deckPower(d, cs) : null, p = P && !P.loading ? P.power : null;
  const tags = p == null ? ["E", "C", "O", "P", "S", "R"] : p >= 8.5 ? ["R", "S", "P", "E", "C", "O"] : p >= 6.5 ? ["S", "P", "R", "E", "C", "O"] : p >= 4.5 ? ["P", "S", "E", "C", "O"] : ["E", "C", "O", "P"];
  const kind = p == null ? "" : p >= 8.5 ? "competitive combo" : p >= 6.5 ? "high power" : p >= 4.5 ? "upgraded / themed" : "casual / themed";
  const why = p == null ? "" : p >= 8.5 ? "combos and cheap interaction first, then synergy" : p >= 6.5 ? "strong synergy plus the combos that fit" : "synergy first; only casual-friendly combos";
  const C = typeof comboPlan === "function" ? comboPlan(d, cs) : null;
  if (C?.verdict === "cedh") return { p, band: P?.band, tags: ["R", "S", "P", "E", "C", "O"], kind: "cEDH combo", why: "it wins with its combo: suggestions find it faster, protect it and back it up", combo: true, cedh: true, C };
  if (C?.verdict === "combo") return { p, band: P?.band, tags, kind: "high-power combo", why: "combo pieces, tutors and protection first, then synergy", combo: true, C };
  return { p, band: P?.band, tags, kind, why, combo: false, C };
}

/* Deck balance by bracket: medians (and the middle half of decks) from ScrollVault's count of 6,532 Archidekt decks
   labeled Bracket 1–5 (scrollvault.net/guides/commander-deck-ratios.html, collected before the Dec 14 2026 bracket
   update, so their "5" is cEDH). Spot removal there is single-target only; counterspells count as interaction too. */
const FT_BAL = {
  1: { lands: [37, 35, 38], ramp: [10, 6, 15], draw: [8, 5, 12], removal: [5, 3, 7], wipe: [2, 1, 3], counter: [0, 0, 2], tutor: [3, 1, 5] },
  2: { lands: [36, 35, 37], ramp: [13, 9, 17], draw: [10, 7, 13], removal: [5, 3, 7], wipe: [2, 1, 3], counter: [0, 0, 2], tutor: [3, 2, 6] },
  3: { lands: [36, 34, 37], ramp: [13, 10, 18], draw: [10, 7, 13], removal: [5, 3, 7], wipe: [2, 1, 4], counter: [1, 0, 3], tutor: [4, 2, 7] },
  4: { lands: [35, 33, 37], ramp: [14, 10, 19], draw: [9, 7, 12], removal: [5, 3, 7], wipe: [2, 1, 3], counter: [2, 0, 5], tutor: [5, 3, 8] },
  5: { lands: [28, 26, 30], ramp: [21, 17, 25], draw: [9, 6, 11], removal: [4, 2, 6], wipe: [1, 0, 2], counter: [8, 2, 11], tutor: [9, 6, 12] },
};
const BAL_LABEL = { lands: "Lands", ramp: "Ramp", draw: "Card draw", removal: "Spot removal", wipe: "Board wipes", counter: "Counterspells", tutor: "Tutors" };
/** Same-job searches for swaps (wider than the gap-fillers) and a check that a found card really does the job. */
const SWAP = {
  removal: { q: `(o:"destroy target creature" or o:"exile target creature" or o:"target creature gets -" or (o:"-1/-1 counter" o:"target creature") or o:"fights target creature" or o:"damage to target creature" or o:"gain control of target creature" or o:"destroy target nonland permanent" or o:"exile target nonland permanent" or o:"target opponent sacrifices" or o:"each opponent sacrifices") -t:land mv<=5`,
    re: /(destroy|exile) target (non\w+ )?(creature|nonland permanent|permanent|artifact|enchantment)|target creature gets -|-1\/-1 counters? on target creature|fights? target creature|damage to (target creature|any target)|gain control of target creature|(target|each) (player|opponent) sacrifices/ },
  counter: { q: `(o:"counter target" or o:"copy target instant or sorcery" or o:"copy target spell" or o:"change the target") (t:instant or keyword:flash) mv<=4`,
    re: /counter target|copy target (instant or sorcery |instant |sorcery )?spell|change the target/ },
  draw: { q: `(o:"draw two cards" or o:"draw three cards" or o:"draw cards equal" or (o:"draw a card" (o:whenever or o:"at the beginning")) or (o:"exile the top" o:"you may play")) -t:land mv<=4`,
    re: /draws? (two|three|four|x|cards equal|that many|a card for each)|whenever[^.]*draw a card|at the beginning[^.]*draw|exile the top[^.]*you may (play|cast)/ },
  ramp: { q: `((t:artifact o:"{T}: Add" mv<=3 -t:land) or (o:"search your library for a basic land" (t:sorcery or t:instant)) or (t:creature o:"{T}: Add" mv<=2) or (o:create o:"treasure token" mv<=3))`,
    re: /\{t\}(, [^:]*)?: add \{|add (one|two) mana|search your library for [^.]*land|create[^.]*treasure/ },
  wipe: { q: `(o:"destroy all creatures" or o:"destroy all nonland" or o:"exile all creatures" or o:"return all nonland permanents" or o:"each creature gets -" or o:"-1/-1 counter on each creature" or (o:"damage to each creature"))`,
    re: /(destroy|exile) all (creatures|nonland)|return all nonland|each creature gets -|-1\/-1 counters? on each creature|damage to each creature|each player sacrifices all/ },
};
/** What a removal card can hit, so a swap answers the same things (Vandalblast isn't swapped for creature removal). */
const ftHits = t => { const m = t.match(/(destroy|exile|return|gain control of|sacrifices?|damage to|gets -|counters? on) (up to \w+ )?(target|all|each|another target)? ?(non\w+ )?([a-z ,/]+?)(\.|,| you| an opponent| with| that| until|$)/g) || [];
  const k = new Set(); for (const x of m) for (const w of ["creature", "artifact", "enchantment", "planeswalker", "land", "spell", "permanent"]) if (x.includes(w)) k.add(w === "permanent" ? "any" : w); return k; };
const ftSameHits = (a, b) => { if (a.has("any") || b.has("any")) return true; for (const x of a) if (b.has(x)) return true; return !a.size && !b.size; };
const BAL_Q = {
  ramp: `((t:artifact o:"{T}: Add" mv<=3 -t:land) or (o:"search your library for a basic land" (t:sorcery or t:instant)) or (t:creature o:"{T}: Add" mv<=2))`,
  draw: `(o:"draw two cards" or o:"draw three cards" or (o:"draw a card" (o:whenever or o:"at the beginning"))) -t:land`,
  removal: `((o:"destroy target" or o:"exile target") (o:creature or o:"nonland permanent" or o:permanent) (t:instant or t:sorcery) mv<=3)`,
  wipe: `(o:"destroy all creatures" or o:"destroy all nonland" or o:"exile all creatures" or o:"return all nonland permanents" or o:"each creature gets -")`,
  counter: `o:"counter target spell" t:instant mv<=3`,
};
/** Which bracket's numbers to hold the deck to: the cEDH column for competitive decks, else the bracket floor (1–2 → 2). */
function ftBracket(d, cs, G) {
  const sb = BK.cache[d.id]?.sig === deckSig(cs) ? BK.cache[d.id] : null;
  const e = typeof bracketEstimate === "function" ? bracketEstimate(d, cs, sb) : { b: 2 };
  return G.p != null && G.p >= 8.5 ? 5 : Math.min(4, Math.max(2, e.b));
}
function ftBalance(d, cs, G) {
  const B = ftBracket(d, cs, G), T = FT_BAL[B], n = { lands: 0, ramp: 0, draw: 0, removal: 0, wipe: 0, counter: 0, tutor: 0 }, who = {};
  for (const c of cs) { if (c.board !== "main" && c.board !== "commander") continue; const cd = DV.cards?.get(c.card_id); if (!cd) continue; const q = c.qty || 1;
    if (/Land/.test((cd.typeLine || "").split(" // ")[0])) { n.lands += q; continue; }
    const r = cardRoles(cd), t = (cd.oracleText || "").toLowerCase();
    r.draw = /draws? (two|three|four|five|six|seven|x|that many|\d+) cards|draw cards equal|draws? a card for each|(whenever|at the beginning of)[^.]*draws? a card|\{t\}[^.]*: draw a card|exile the top [^.]*you may (play|cast)/.test(t);
    for (const k of ["ramp", "draw", "removal", "wipe", "counter", "tutor"]) if (r[k] || (k === "ramp" && r.fast)) { n[k] += q; (who[k] = who[k] || []).push(c.name); } }
  const blue = /U/.test(deckIdent(d.id) || "");
  const size = cs.filter(c => c.board === "main" || c.board === "commander").reduce((t, c) => t + (c.qty || 1), 0), part = size < 95;
  const rows = Object.keys(T).filter(k => !(part && k === "lands")).map(k => { const [med, lo, hi] = T[k]; const v = n[k], sv = part ? Math.round(v * 100 / Math.max(size, 30)) : v;  // unfinished deck: judge it as if it were 100 cards
    let st = sv < lo - (k === "lands" || k === "ramp" || k === "draw" ? 1 : 0) ? "low" : k !== "tutor" && sv > hi + 1 && k !== "removal" && k !== "counter" && k !== "wipe" ? "high" : "ok";   // a card past the usual range is fine
    if (k === "tutor" && B <= 3 && st === "low") st = "ok";                                                              // casual decks don't need tutors
    if (k === "removal" && st === "low" && n.removal + n.counter >= lo + 2) st = "ok";            // counterspells cover for removal
    if (k === "counter" && !blue) st = "ok";
    return { k, label: BAL_LABEL[k], v, sv, med, lo, hi, st }; });
  return { B, rows, n, who, size, part };
}

const FT = { sig: "", busy: false, deck: null, read: null, cands: null, combos: null, err: "", theme: null, open: {} };
function ftSig(d, cs) { return d.id + "|" + cs.filter(c => c.board === "main" || c.board === "commander").map(c => c.name).sort().join(",") + "|" + SYN.budget + "|" + (FT.theme || ""); }

async function ftRun(d, cs) {
  const sig = ftSig(d, cs); if (FT.busy || (FT.sig === sig && FT.cands)) return;
  FT.busy = true; FT.err = ""; FT.sig = sig; FT.deck = d.id;
  try {
    const R = deckRead(cs), F = ftRead(R); FT.read = F;
    const ci = deckIdent(d.id), have = new Set(cs.map(c => c.name));
    const base = `${ci == null ? "" : `id<=${(ci || "c").toLowerCase()}`} ${deckFmt() ? `f:${deckFmt()}` : ""} game:paper -t:basic -is:digital ${NO_GIMMICK_Q} ${SYN.budget ? `usd<=${SYN.budget}` : ""}`;
    const poisonDeck = F.active.some(I => I.w.id === "poison");
    const inTheme = I => !FT.theme || I.w.th.includes(FT.theme);
    const act = F.active.filter(inTheme);
    // search the strongest wants (the weak ones a bit sooner), pool the results, score each by the payoffs it feeds
    const order = act.slice().sort((a, b) => b.weight * (a.weak ? 1 : 1.4) - a.weight * (b.weak ? 1 : 1.4)).slice(0, 9);
    const pool = new Map();
    for (const I of order) {
      const r = await Cards.api(`/cards/search?unique=cards&order=edhrec&q=${encodeURIComponent(`(${I.w.q(I.p)}) ${base}`)}`).catch(() => null);
      await new Promise(res => setTimeout(res, 110));
      const got = (r?.data || []).map(x => x.name); I.maxed = got.length > 0 && r.total_cards <= 175 && got.every(n => have.has(n) || have.has(n.split(" // ")[0]));
      for (const x of (r?.data || []).slice(0, 60)) { const c = Cards.fromScryfall(x); if (!have.has(c.name) && !pool.has(c.name) && (poisonDeck || !POISON_RE.test((c.oracleText || "").toLowerCase()))) pool.set(c.name, c); }
    }
    const cands = [];
    for (const c of pool.values()) {
      const t = cardT(c), fed = act.filter(I => I.w.feed(t, c, I.p));
      const pays = F.active.filter(I => { if (I.n < 6) return false; const v = I.w.pay(t, c, F.types); return I.p == null ? !!v : v === I.p; });     // it's a payoff for something the deck already does a lot
      if (!fed.length) continue;
      // a chip per want it feeds: the payoffs' names when there are a few, the want itself when there are many
      const who = [...new Set(fed.map(I => I.payoffs.length <= 2 ? I.payoffs.map(r => r.c.name.split(",")[0].split(" // ")[0]).join(" & ") : `${I.label} (${I.payoffs.length})`))];
      const score = fed.reduce((s, I) => s + Math.min(I.weight, 5) * (I.w.gen || 1) * (I.weak ? 1.3 : 1), 0) + pays.reduce((s, I) => s + Math.min(3, I.n / 4), 0) - Math.log10((c.edhrecRank ?? 30000) + 10) * 0.6;
      cands.push({ c, fed, pays, who, score });
    }
    cands.sort((a, b) => b.score - a.score);
    // deck balance: for each job the deck is short on, cards that do that job AND feed its payoffs
    const G = ftGoal(d, cs), BAL = ftBalance(d, cs, G); FT.bal = BAL; FT.fill = [];
    for (const row of BAL.rows.filter(r => r.st === "low" && BAL_Q[r.k])) {
      const r = await Cards.api(`/cards/search?unique=cards&order=edhrec&q=${encodeURIComponent(`(${BAL_Q[row.k]}) ${base}`)}`).catch(() => null);
      await new Promise(res => setTimeout(res, 110));
      const list = (r?.data || []).slice(0, 80).map(x => Cards.fromScryfall(x)).filter(c => !have.has(c.name) && (row.k !== "ramp" || !G.p || G.p >= 6.5 || !gcCategory(c.name)) && (G.p >= 6.5 || !gcCategory(c.name)))
        .map((c, k) => { const t = cardT(c), fed = act.filter(I => I.w.feed(t, c, I.p)); return { c, fed, who: [...new Set(fed.map(I => I.payoffs.length <= 2 ? I.payoffs.map(r => r.c.name.split(",")[0]).join(" & ") : I.label))], s: fed.reduce((s, I) => s + Math.min(I.weight, 5) * (I.w.gen || 1), 0) * 1.5 - k * 0.08 }; })
        .sort((a, b) => b.s - a.s).slice(0, 8);
      if (list.length) FT.fill.push({ row, list });
    }
    // trims: a job the deck is over-stuffed on gives up its card that feeds the fewest payoffs
    // only ramp or draw that's far past the usual range; never interaction, payoffs, feeders, finishers or win cards
    FT.trim = BAL.part ? [] : BAL.rows.filter(r => (r.k === "ramp" || r.k === "draw") && r.v > r.hi + 4).map(row => {
      const names = new Set(BAL.who[row.k] || []);
      const pool = R.main.filter(x => names.has(x.c.name) && !F.fedBy.has(x) && !F.isPay.has(x) && !DO.win(x.t) && !F.keep(x) && !(row.k === "ramp" && cardRoles(x.cd).fast));
      const by = pool.sort((a, b) => (b.cd.edhrecRank ?? 99999) - (a.cd.edhrecRank ?? 99999));
      return { row, cut: by.slice(0, Math.min(3, row.v - row.hi)).map(x => x.c.name) }; }).filter(t => t.cut.length);
    // synergy swaps: a card that does a job (removal, counter, draw, ramp, wipe) but feeds nothing, for one that does
    // the same job AND feeds payoffs (Counterspell → Narset's Reversal in a steal deck)
    FT.swaps = []; const strong = (G.p ?? 0) >= 6.5, rare = x => !gcCategory(x.c.name) && (!strong || (x.cd.edhrecRank ?? 99999) > 1500);
    let sb = BK.cache[d.id]; if (!sb || sb.sig !== deckSig(cs)) sb = await bracketCheck(d, cs).catch(() => null);
    const comboCards = new Set((sb && !sb.error ? sb.combos || [] : []).flatMap(c => c.cards)); FT.comboCards = comboCards;
    const MAIN_JOB = cd => { const r = cardRoles(cd); return r.fast || r.ramp ? "ramp" : r.wipe ? "wipe" : r.removal ? "removal" : r.counter ? "counter" : r.draw ? "draw" : null; };
    const used = new Set(cands.slice(0, 16).map(x => x.c.name));
    for (const k of Object.keys(SWAP)) {
      const mine = R.main.filter(x => !F.fedBy.has(x) && !F.isPay.has(x) && !F.keepHard(x) && !cardRoles(x.cd).fast && !isType(x.cd, /Planeswalker|Battle/) && !comboCards.has(x.c.name) && rare(x) && (k === "counter" ? SWAP.counter.re.test(x.t) && MAIN_JOB(x.cd) !== "ramp" : MAIN_JOB(x.cd) === k))
        .sort((a, b) => (b.cd.edhrecRank ?? 99999) - (a.cd.edhrecRank ?? 99999));
      if (!mine.length) continue;
      const r = await Cards.api(`/cards/search?unique=cards&order=edhrec&q=${encodeURIComponent(`(${SWAP[k].q}) ${base}`)}`).catch(() => null);
      await new Promise(res => setTimeout(res, 110));
      const opts = (r?.data || []).map(x => Cards.fromScryfall(x)).filter(c => !have.has(c.name) && !used.has(c.name) && (G.p >= 6.5 || !gcCategory(c.name)) && (poisonDeck || !POISON_RE.test((c.oracleText || "").toLowerCase())))
        .map((c, i) => { const t = cardT(c); if (!SWAP[k].re.test(t.replace(/exile (up to \w+ )?target [^.]*cards? from (a|your|an opponent's|target player's) graveyard/g, "")) || isType(c, /Planeswalker|Battle/) || (k !== "counter" && MAIN_JOB(c) !== k) || (k === "ramp" && (isType(c, /Equipment|Aura/) || (c.manaValue || 0) > 4))) return null; const fed = act.filter(I => I.w.feed(t, c, I.p));
          const s = fed.reduce((s, I) => s + Math.min(I.weight, 5) * (I.w.gen || 1), 0); return s >= 2.5 ? { c, t, fed, s: s - i * 0.02, who: [...new Set(fed.map(I => I.payoffs.length <= 2 ? I.payoffs.map(r => r.c.name.split(",")[0]).join(" & ") : I.label))] } : null; })
        .filter(Boolean).sort((a, b) => b.s - a.s);
      // pair each weak deck card with the best unused option, closest in mana value
      for (const x of mine.slice(0, 3)) { const hx = ftHits(x.t), mv = x.cd.manaValue || 0, spell = isType(x.cd, /Instant|Sorcery/);
        const pick = opts.filter(o => !used.has(o.c.name) && ((x.cd.edhrecRank ?? 99999) > 300 || o.s >= 3.5) && Math.abs((o.c.manaValue || 0) - mv) <= 2 && (k !== "removal" && k !== "wipe" || ftSameHits(hx, ftHits(o.t)))
          && (k !== "ramp" || isType(o.c, /Artifact|Creature|Land/) === isType(x.cd, /Artifact|Creature|Land/) || spell === isType(o.c, /Instant|Sorcery/))).sort((a, b) => (b.s - a.s) - 0.4 * (Math.abs((a.c.manaValue || 0) - (x.cd.manaValue || 0)) - Math.abs((b.c.manaValue || 0) - (x.cd.manaValue || 0))))[0];
        if (pick) { used.add(pick.c.name); FT.swaps.push({ k, out: x.c.name, ...pick }); } }
    }
    FT.swaps.sort((a, b) => b.s - a.s); FT.swaps = FT.swaps.slice(0, 10);
    // combo decks: more ways to find the win, ways to protect it, faster mana
    FT.cedh = null; const CPn = comboPlan(d, cs);
    if (CPn && (CPn.verdict === "cedh" || CPn.verdict === "combo")) {
      const pieces = CPn.lines.slice(0, 2).flatMap(g => g.pieces), types = new Set(pieces.flatMap(n => { const r = R.cmdRows.concat(R.main).find(x => x.c.name === n || x.c.name.split(" // ")[0] === n.split(" // ")[0]); return r ? cpType(r.cd) : []; }));
      const look = async q => { const r = await Cards.api(`/cards/search?unique=cards&order=edhrec&q=${encodeURIComponent(`(${q}) ${base}`)}`).catch(() => null); await new Promise(res => setTimeout(res, 110)); return (r?.data || []).map(x => Cards.fromScryfall(x)).filter(c => !have.has(c.name) && !isGimmick(c)); };
      const tut = (await look(`o:"search your library for" -o:land -t:land mv<=3`)).filter(c => { const re = cpReach(c); return re && (re.has("any") || [...types].some(t => re.has(t))); }).slice(0, 8);
      const prot = (await look(`t:instant (o:"counter target" or o:"change the target" or o:"phase out" or o:"can't be countered" or o:"hexproof") (mv<=1 or o:"rather than pay this spell's mana cost" or o:"without paying its mana cost" or o:"exile a" o:"from your hand")`)).slice(0, 8);
      const fastM = (await look(`((t:artifact mv<=1 o:"add {") or ((t:instant or t:sorcery) (o:"add {b}{b}{b}" or o:"add {r}{r}{r}" or o:"add {u}{u}{u}" or o:"add {g}{g}{g}")) or o:"rather than pay this spell's mana cost" o:add) -t:land`)).slice(0, 8);
      FT.cedh = { pieces, tut, prot, fast: fastM };
    }
    FT.cands = cands;
    // combos one card away, for this deck's power level
    FT.combos = null; ftCombos(d, cs);
  } catch (e) { FT.err = e.message || String(e); FT.cands = []; }
  finally { FT.busy = false; if (route.v === "deck" && DV.tab === "suggest") redraw(); }
}

async function ftCombos(d, cs) {
  let sb = BK.cache[d.id]; if (!sb || sb.sig !== deckSig(cs)) sb = await bracketCheck(d, cs);
  if (!sb || sb.error || !sb.almost) { FT.combos = { list: [], hidden: 0, have: sb?.combos?.length || 0, err: sb?.error || (sb && !sb.almost ? "old" : "") }; return ftRedraw(); }
  const G = ftGoal(d, cs), Bk = ftBracket(d, cs, G), ok = x => G.tags.includes(x.tag || "E") && !(Bk <= 3 && x.cards.length <= 2 && x.results.some(r => /infinite/i.test(r)));
  const fits = sb.almost.filter(ok), hidden = sb.almost.length - fits.length;
  fits.sort((a, b) => (G.tags.indexOf(a.tag || "E") - G.tags.indexOf(b.tag || "E")) * (G.combo ? 3 : 0.5) + Math.log10((b.popularity || 1) + 1) - Math.log10((a.popularity || 1) + 1));
  const top = fits.slice(0, 16), names = [...new Set(top.map(x => x.missing[0]))];
  const cards = new Map();
  if (names.length) { const r = await Cards.api("/cards/collection", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifiers: names.map(name => ({ name: name.split(" // ")[0] })) }) }).catch(() => null);
    for (const x of r?.data || []) { const c = Cards.fromScryfall(x); cards.set(c.name, c); cards.set(c.name.split(" // ")[0], c); } }
  const F = FT.read, keyNames = new Set((F?.active || []).flatMap(I => I.payoffs.map(r => r.c.name)).concat(cs.filter(c => c.board === "commander").map(c => c.name)));
  const list = top.map(x => ({ ...x, card: cards.get(x.missing[0]) || cards.get(x.missing[0].split(" // ")[0]) })).filter(x => x.card).map(x => {
    const t = cardT(x.card), fit = (F?.active || []).filter(I => I.w.feed(t, x.card, I.p)).reduce((s, I) => s + Math.min(I.weight, 4) * (I.w.gen || 1), 0);
    const engine = x.cards.filter(n => keyNames.has(n)).length;
    return { ...x, rank: fit + engine * 3 + Math.log10((x.popularity || 1) + 1) - (G.combo ? G.tags.indexOf(x.tag || "E") : 0) };
  }).filter(x => !isGimmick(x.card)).sort((a, b) => b.rank - a.rank).filter((x, i, arr) => {          // one line per card: its other combos join that line
    const first = arr.findIndex(y => y.missing[0] === x.missing[0]); if (first === i) return true;
    const f = arr[first]; f.also = (f.also || []).concat(x.cards.filter(n => n !== x.missing[0]).map(n => n.split(",")[0]).join(" + ")); return false; });
  FT.combos = { list, hidden, have: (sb.combos || []).length, mine: (sb.combos || []).slice().sort((a, b) => a.cards.length - b.cards.length).slice(0, 6) };
  ftRedraw();
}
function ftRedraw() { if (route.v === "deck" && DV.tab === "suggest" && SYN.mode === "fine") redraw(); }
function ftOpen(theme) { SYN.mode = "fine"; FT.theme = theme || null; FT.cands = null; redraw(); }

const TAG_NAME = { R: "competitive", S: "spicy", P: "powerful", O: "oddball", C: "casual", E: "precon-friendly" };
function ftLine(c, d, extra) {
  const pr = Cards.price(c);
  return `<div class="dline" onclick="resView('${c.id}')"><div class="art full" style="background-image:url('${esc(c.image || cardImg(c.id))}')">${pr != null ? `<span class="badge p">${moneyK(pr)}</span>` : ""}${sugIllegal(c, d) ? `<span class="badge tl" style="font-size:13px">Not legal</span>` : ""}</div>
    <div class="info"><div class="n">${esc(c.name)}</div><div style="margin-top:4px">${mana(c.manaCost)}</div>${extra}${sugLegalNote(c, d)}</div><div class="qc">${resCtl(c, d.id)}</div></div>`;
}
function ftMore(key, n, total) { return total > n ? `<button class="btn text small" onclick="FT.open['${key}']=${!FT.open[key]};redraw()">${FT.open[key] ? "Show fewer" : `Show ${total - n} more`}</button>` : ""; }

function ftTab(d, cs) {
  if (FT.deck !== d.id) { FT.cands = null; FT.sig = ""; FT.theme = null; FT.open = {}; FT.combos = null; }
  ftRun(d, cs);
  const R = SYN.read || deckRead(cs), F = FT.read && FT.deck === d.id ? FT.read : ftRead(R), G = ftGoal(d, cs);
  const short = r => r.c.name.split(" // ")[0].split(",")[0];
  const themes = R.themes.filter(t => F.active.some(I => I.w.th.includes(t.th.id))).slice(0, 6);
  const head = `<div class="card-s"><div class="t" style="text-align:left">Fine tune</div>
    <div class="muted small">Every payoff in your deck is read for exactly what it wants. Suggestions are ranked by how many of those payoffs they feed at once.</div>
    ${G.kind ? `<div class="small" style="margin-top:8px"><b>Reads as:</b> ${esc(G.kind)} (power ${G.p.toFixed(1)}) · ${esc(G.why)}</div>` : ""}
    ${themes.length ? `<div class="chips" style="margin-top:10px"><button class="chip ${!FT.theme ? "on" : ""}" onclick="ftOpen(null)">Everything</button>${themes.map(t => `<button class="chip ${FT.theme === t.th.id ? "on" : ""}" onclick="ftOpen('${t.th.id}')">${esc(t.th.label)}</button>`).join("")}</div>` : ""}
    <div class="chips" style="margin-top:6px">${BUDGETS.map(([v, l]) => `<button class="chip ${SYN.budget === v ? "on" : ""}" onclick="SYN.budget=${v};FT.cands=null;SYN.groups=null;redraw()">${l}</button>`).join("")}</div></div>`;
  // payoff map
  const shown = F.active.filter(I => !FT.theme || I.w.th.includes(FT.theme));
  const mapOpen = FT.open.map, mapRows = mapOpen ? shown : shown.slice(0, 8);
  const map = shown.length ? `<div class="card-s" style="margin-top:10px"><div class="t" style="text-align:left">What your payoffs want</div><div class="divs">
    ${mapRows.map(I => `<div style="padding:8px 0"><b>${esc(I.label[0].toUpperCase() + I.label.slice(1))}</b> <span class="muted small">· ${I.w.noWeak ? `${I.payoffs.length} trigger on it` : `${I.n} card${I.n === 1 ? "" : "s"} feed it`}${I.maxed ? ` · <b>you already run every card in your colors that does this</b>` : I.weak ? ` · <b style="color:var(--warn,#d98b00)">needs more</b>` : ""}</span>
      <div class="small">Wanted by ${esc(I.payoffs.slice(0, 4).map(short).join(", "))}${I.payoffs.length > 4 ? ` +${I.payoffs.length - 4}` : ""}${I.feeds.length ? `. Fed by ${esc(I.feeds.slice(0, 4).map(short).join(", "))}${I.feeds.length > 4 ? "…" : ""}` : ". Nothing in the deck feeds it yet"}.</div></div>`).join("")}</div>
    ${shown.length > 8 ? `<button class="btn text small" onclick="FT.open.map=${!mapOpen};redraw()">${mapOpen ? "Show fewer" : `Show all ${shown.length}`}</button>` : ""}</div>`
    : `<div class="card-s" style="margin-top:10px"><div class="muted small">No payoffs with clear conditions${FT.theme ? " in this theme" : ""} yet. Rough draft has the broad suggestions.</div></div>`;
  const BAL = FT.bal && FT.deck === d.id ? FT.bal : null;
  const balCard = BAL ? `<div class="card-s" style="margin-top:10px"><div class="t" style="text-align:left">Deck balance <span class="muted small">vs. Bracket ${BAL.B === 5 ? "5 (cEDH)" : BAL.B} decks</span></div><div class="divs">
    ${BAL.rows.map(r => `<div class="small" style="display:flex;justify-content:space-between;gap:10px;padding:6px 0"><span>${esc(r.label)}</span><span><b>${r.v}</b>${BAL.part ? ` <span class="muted">(≈${r.sv} at 100)</span>` : ""} <span class="muted">· most run ${r.lo}–${r.hi}</span> ${r.st === "low" ? `<b style="color:var(--warn,#d98b00)">low</b>` : r.st === "high" ? `<b style="color:var(--warn,#d98b00)">high</b>` : "✓"}</span></div>`).join("")}</div>
    <div class="muted small" style="margin-top:8px">${BAL.part ? `Your deck has ${BAL.size} cards, so counts are scaled to 100 and lands aren't judged yet. ` : ""}From 6,532 real decks by bracket (ScrollVault). Interaction is never marked as too much: more is fine.</div></div>` : "";
  if (FT.busy || FT.cands == null) return head + map + `<div class="empty"><span class="spinner"></span> Checking cards against every payoff…</div>`;
  if (FT.err) return head + map + `<div class="empty">Couldn't search right now: ${esc(FT.err)}</div>`;
  const cpHtml = typeof cpCard === "function" ? cpCard(d, cs) : "";
  const out = G.cedh ? [head, cpHtml, balCard] : [head, cpHtml, map, balCard];
  const sec = (cls, title, sub) => `<div class="bsec ${cls}" style="margin-top:22px">${esc(title)}<div class="bsub">${esc(sub)}</div></div>`;
  const comboBlock = () => {
    const C = FT.combos;
    if (!C) return sec("red", "Combos one card away", "") + `<div class="empty small"><span class="spinner"></span> Asking Commander Spellbook…</div>`;
    if (C.err) return sec("red", "Combos one card away", C.err === "old" ? "open the Info tab once to refresh the combo check" : `couldn't check: ${C.err}`);
    const mine = C.mine?.length ? `<div class="card-s" style="margin-top:8px"><div class="small"><b>Combos you already run:</b></div><div class="divs">${C.mine.map(x => `<div class="small" style="padding:6px 0">${esc(x.cards.map(n => n.split(",")[0]).join(" + "))}: ${esc(x.results.slice(0, 2).join(", "))}${x.tag ? ` · <i>${esc(TAG_NAME[x.tag] || x.tag)}</i>` : ""}</div>`).join("")}</div><div class="muted small" style="margin-top:6px">Protect and find these pieces: they win games on their own.</div></div>` : "";
    if (!C.list.length) return sec("red", "Combos", `none one card away that fit this deck's power level${C.hidden ? ` (${C.hidden} competitive ones hidden)` : ""}`) + mine;
    const n = FT.open.combo ? C.list.length : 4;
    return sec("red", "Combos one card away", `${C.hidden ? `${C.hidden} too competitive for this deck hidden` : "each needs just the card shown"}`) + mine
      + C.list.slice(0, n).map(x => ftLine(x.card, d, `<div class="muted small" style="margin-top:4px"> ${G.C?.lines?.[0]?.pieces.some(p => x.cards.includes(p)) ? "<b>backup for your main win</b> · " : ""}+ ${esc(x.cards.filter(n => n !== x.missing[0]).map(n => n.split(",")[0]).join(" + "))}: ${esc(x.results.slice(0, 2).join(", "))}${x.tag ? ` · <i>${esc(TAG_NAME[x.tag] || x.tag)}</i>` : ""}${x.also ? `<br>also combos with ${esc(x.also.join("; "))}` : ""}</div>`)).join("") + ftMore("combo", 4, C.list.length);
  };
  if (G.combo && FT.cedh) {
    const blk = (key, title, sub, list, note) => list.length ? sec("red", title, sub) + list.slice(0, FT.open[key] ? 8 : 3).map(c => ftLine(c, d, note ? note(c) : "")).join("") + ftMore(key, 3, list.length) : "";
    out.push(blk("ctut", "Find the combo faster", "tutors you don't run yet that can reach your combo pieces", FT.cedh.tut, c => { const re = cpReach(c); return `<div class="muted small" style="margin-top:4px">finds ${re.has("any") ? "any card" : [...re].join(" / ")}</div>`; }));
    out.push(blk("cprot", "Protect the win", "cheap or free interaction to force the combo through or stop someone else's", FT.cedh.prot));
    out.push(blk("cfast", "Faster mana", "get to the combo a turn earlier", FT.cedh.fast));
  }
  if (G.combo) out.push(comboBlock());
  if (G.cedh) {   // synergy picks matter less here; keep them one tap away
    if (!FT.open.syn) { out.push(`<button class="btn text small" style="margin-top:18px" onclick="FT.open.syn=true;redraw()">Show synergy picks (themes, swaps, weakest links) →</button>`); DV.res = FT.cands.map(x => x.c).concat((FT.combos?.list || []).map(x => x.card), FT.cedh ? [...FT.cedh.tut, ...FT.cedh.prot, ...FT.cedh.fast] : []); return out.join(""); }
    out.push(map);
  }
  const multi = FT.cands.filter(x => x.fed.filter(I => !I.w.gen || I.w.gen >= 0.7).length + x.pays.length >= 2);
  const list = multi.length >= 4 ? multi : FT.cands;
  const nb = FT.open.box ? 16 : 6;
  out.push(sec("teal", "Checks the most boxes", multi.length >= 4 ? "each one feeds several of your payoffs at once" : "few cards feed more than one payoff here, so these are the best single fits"));
  out.push(list.slice(0, nb).map(x => ftLine(x.c, d, `<div class="small" style="margin-top:5px"><b>${x.who.length + x.pays.length} box${x.who.length + x.pays.length === 1 ? "" : "es"}:</b> ${esc(x.who.slice(0, 5).join(" · "))}</div>${x.pays.length ? `<div class="muted small" style="margin-top:2px">also pays off your ${esc(x.pays[0].label)}</div>` : ""}`)).join("") + ftMore("box", 6, Math.min(16, list.length)));
  if (FT.swaps?.length) {
    const JOB = { removal: "removal", counter: "a counterspell", draw: "card draw", ramp: "ramp", wipe: "a board wipe" }, n = FT.open.swap ? 10 : 4;
    out.push(sec("teal", "Synergy swaps", "same job, but these also feed your payoffs")
      + FT.swaps.slice(0, n).map(x => ftLine(x.c, d, `<div class="small" style="margin-top:5px">Swap for <b>${esc(x.out)}</b>: both are ${JOB[x.k]}, this one also feeds ${esc(x.who.slice(0, 3).join(" · "))}</div>`)).join("") + ftMore("swap", 4, FT.swaps.length));
  }
  // the weakest payoff gets its own short list if nothing above covers it
  const weak = shown.filter(I => I.weak && I.weight >= 2).slice(0, 2);
  for (const I of weak) {
    const fit = FT.cands.filter(x => x.fed.includes(I) && !list.slice(0, nb).includes(x)).slice(0, 3);
    if (fit.length) out.push(sec("gold", `Feed ${I.label}`, `${I.payoffs.slice(0, 3).map(short).join(", ")} want it; only ${I.n} card${I.n === 1 ? "" : "s"} do it now`) + fit.map(x => ftLine(x.c, d, "")).join(""));
  }
  if (!G.combo) out.push(comboBlock());
  // the balance check fills these gaps
  for (const f of FT.fill || []) {
    const n = FT.open["fill" + f.row.k] ? 8 : 3;
    out.push(sec("blue", `${f.row.label}: you have ${f.row.v}${FT.bal.part ? ` (≈${f.row.sv} at 100)` : ""}, most Bracket ${FT.bal.B === 5 ? "5 (cEDH)" : FT.bal.B} decks run ${f.row.lo}–${f.row.hi}`, "these do the job and feed your payoffs at the same time")
      + f.list.slice(0, n).map(x => ftLine(x.c, d, x.who.length ? `<div class="small" style="margin-top:5px"><b>also feeds:</b> ${esc(x.who.slice(0, 4).join(" · "))}</div>` : "")).join("") + ftMore("fill" + f.row.k, 3, f.list.length));
  }
  const lands = FT.bal?.rows.find(r => r.k === "lands");
  const strongDeck = (G.p ?? 0) >= 6.5;
  const cutList = F.cuts.filter(r => !FT.comboCards?.has(r.c.name) && !gcCategory(r.c.name) && (!strongDeck || (r.cd.edhrecRank ?? 99999) > 1500));
  if (cutList.length || FT.trim?.length || lands?.st === "high") {
    const n = FT.open.cut ? 12 : 5;
    out.push(sec("gray", "Weakest links", "swap these out first: they don't feed your payoffs, aren't finishers or protection, and aren't a job you're short on")
      + `<div class="card-s"><div class="divs">${cutList.slice(0, n).map(r => `<div style="padding:6px 0">${esc(r.c.name)}</div>`).join("")}</div>${ftMore("cut", 5, Math.min(12, cutList.length))}
      ${(FT.trim || []).map(t => `<div class="small" style="margin-top:8px"><b>Too much ${esc(t.row.label.toLowerCase())}</b> (${t.row.v}; most run ${t.row.lo}–${t.row.hi}): ${esc(t.cut.join(", "))}</div>`).join("")}
      ${lands?.st === "high" ? `<div class="small" style="margin-top:8px"><b>${lands.v} lands</b> (most run ${lands.lo}–${lands.hi}): you could cut ${lands.v - lands.hi - 1} for spells</div>` : ""}</div>`);
  }
  DV.res = FT.cands.map(x => x.c).concat((FT.combos?.list || []).map(x => x.card), FT.cedh ? [...FT.cedh.tut, ...FT.cedh.prot, ...FT.cedh.fast] : []);
  return out.join("");
}

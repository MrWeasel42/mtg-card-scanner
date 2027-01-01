/* Stand-ins: build a deck now with cards you own, and buy the expensive ones later. For every card on the list you don't
   have, the closest card in your collection takes its place until you do. The deck list itself never changes: a stand-in
   is a note on the deck's line (deck_cards.standin = { id, name }), so the list, the legality check, prices and "missing"
   still talk about the real card.
   How close two cards are: what they do comes first (SI_DO, read from the rules text: a wheel is a wheel, a free counterspell
   is a free counterspell), then how alike the words are, the mana cost and the type. Lands go by the colors they make. */
"use strict";

// ------------------------------------------------------------------------------------------------ what a card does
const RE_ADD = /add (?:an additional )?(\{|one|two|three|four|x mana|an amount)/, siOnce = cd => /Instant|Sorcery/.test(frontType(cd));
const SI_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, x: 3, an: 2 };
/** How much mana a one-shot card leaves you with after paying for it. */
function siNet(t, cd) {
  let best = 0; for (const m of t.matchAll(/add ((?:\{\w(?:\/\w)?\})+|one|two|three|four|five|x|an)([^.]*)/g)) { const n = m[1][0] === "{" ? m[1].match(/\{/g).length : SI_NUM[m[1]]; best = Math.max(best, /for each|equal to/.test(m[2]) ? 3 : n); }
  const tr = t.match(/^(?:[^\n]*\n)*?create (a|two|three|x) treasure/); if (tr && siOnce(cd)) best = Math.max(best, tr[1] === "a" ? 1 : SI_NUM[tr[1]]);
  const pay = t.match(/\{(\d)\}(?:, \{t\})?, (?:\{t\}, )?sacrifice this: add/); return best - (/exile this from your hand: add/.test(t) ? 0 : cd.manaValue || 0) - (pay ? +pay[1] : 0);
}
const RE_SACMANA = /sacrifice (a|another|an untapped) creature[^.]*[:.]?[^.]*add|sacrifice a creature[^]*?\badd \{/;
/** [id, what to call it, how much it matters, does the card do it?]. t = its rules text from siText. The specific jobs weigh
    the most, and a detail of a job (free, to the top of the library) only a little. */
const RE_HATE = /(counter|destroy|exile) target ((white|blue|black|red|green) |[^.]* if it's (white|blue|black|red|green))/;
const SI_DO = [
  ["wheel", "a wheel (everyone gets a new hand)", 9, t => /each player[^]*?(discards?|shuffles?)[^.]*(hand|graveyard)[^.]*(,| and)? then draws?|each player[^.]*discards? (their hand|any number)[^]*?draws?|each player who[^.]*discards[^.]*draws/.test(t)],
  ["refill", "a fresh hand of cards", 5, t => /draws? (five|six|seven) cards/.test(t) || /discard (your hand|all the cards in your hand)[^.]*draw/.test(t)],
  ["ritual", "a burst of mana", 7, (t, cd) => (RE_ADD.test(t) || /create (a|two|three|x) treasure/.test(t)) && (siOnce(cd) || /exile this from your hand: add|sacrifice this: add/.test(t)) && !/whenever|at the beginning/.test(t) && siNet(t, cd) >= 0],
  ["netmana", "more mana than it costs", 3, (t, cd) => (siOnce(cd) || /exile this from your hand: add|sacrifice this: add/.test(t)) && RE_ADD.test(t) && siNet(t, cd) > 0],
  ["petal", "free mana, once", 3, (t, cd) => /sacrifice this: add/.test(t) && cd.manaValue === 0],
  ["sacmana", "a creature turned into mana", 5, t => RE_SACMANA.test(t)],
  ["landmana", "extra mana from your lands", 4, t => /lands you control gain[^]*add|whenever you tap a land[^.]*for mana[^.]*add/.test(t)],
  ["rock", "a mana rock", 6, (t, cd) => /Artifact/.test(frontType(cd)) && /\{t\}(?![^:\n]*sacrifice this)[^:\n]*: add|tap an untapped creature you control: add/.test(t)],
  ["free0", "costs nothing to cast", 2.5, (t, cd) => cd.manaValue === 0 && !/Land/.test(frontType(cd)) && !!cd.manaCost && !/at the beginning of your next upkeep, pay/.test(t)],
  ["bigrock", "more than one mana at a time", 4, (t, cd) => !siOnce(cd) && /(^|\n)\{t\}[^:\n]*: add (\{\w\}\{\w\}|two|three|x)/.test(t)],
  ["slowrock", "doesn't untap by itself", 2.5, t => /this doesn't untap during your untap step/.test(t)],
  ["fixing", "mana of any color", 1.5, t => /mana of any (one )?(color|type)|any combination of/.test(t)],
  ["dork", "a creature that makes mana", 5, (t, cd) => /Creature/.test(frontType(cd)) && /\{t\}[^:\n]*: add/.test(t)],
  ["critmana", "mana from your creatures", 4, t => /(equipped creature|creatures you control|enchanted creature) ha(s|ve) "?\{t\}: add|tap an untapped creature you control: add/.test(t)],
  ["castmana", "mana for every spell you cast", 5, t => /whenever you cast [^.]*(add|create [^.]*treasure)/.test(t)],
  ["treasure", "Treasures", 3.5, t => /create[^.]*treasure/.test(t)],
  ["cheaper", "cheaper spells", 4, t => /spells you cast( [^.]*)? cost \{\w\} less/.test(t)],
  ["landramp", "extra lands", 5, (t, cd) => !/Land/.test(frontType(cd)) && /search your library for [^.]*(land|forest|plains|island|swamp|mountain)[^.]*battlefield/.test(t)],
  ["tutor", "a tutor for any card", 8, t => /search(es)? your library for (a|up to \w+|two|three) cards?\b(?! named)(?! with)/.test(t) && !/library for (a|up to \w+) cards?[^]{0,30}into your graveyard/.test(t) || /look at the top five cards of your library\. as many times/.test(t)],
  ["entomb", "puts a card into your graveyard", 6, t => /library for (a|up to \w+) [^.]*cards?[^]{0,30}into your graveyard/.test(t)],
  ["tutorSome", "a tutor", 4.5, t => /search your library for (an?|up to \w+) [^.]*card/.test(t) && !/search your library for an? card/.test(t) && !/search your library for (an?|up to \w+)( basic)? (land|plains|island|swamp|mountain|forest)/.test(t)],
  ["tutorSpell", "finds an instant or sorcery", 2, t => /search your library for an? [^.]*(instant|sorcery)/.test(t)],
  ["tutorArt", "finds an artifact", 2, t => /search your library for an? [^.]*artifact/.test(t)],
  ["tutorCrit", "finds a creature", 2, t => /search your library for an? [^.]*creature/.test(t)],
  ["totop", "puts it on top of your library", 1.5, t => /search your library[^]*on top|shuffle and put (that|the) card on top/.test(t)],
  ["theirlib", "uses an opponent's library", 6, t => /search target (opponent|player)'s library|exile[^.]*of (target|each|that) (opponent|player)'s library[^]*you may (cast|play)/.test(t)],
  ["theirgy", "uses other players' graveyards", 6, t => /(cast|play) [^.]*from (each|all|an?|target|your) (opponents?'?s?'?|player'?s?) graveyards?|each opponent's graveyard|from (any|an opponent's) graveyard|opponents' graveyards/.test(t) && /cast|play|battlefield/.test(t)],
  ["regrowAll", "plays cards from your graveyard", 7, t => /you may (play|cast) (lands|spells|cards|artifact|[^.]*(cards|spells))[^.]*from your graveyard|(each|sorcery) [^.]*card in your graveyard (has|gains)|cards in your graveyard (have|gain)/.test(t)],
  ["regrow", "gets a card back from your graveyard", 4.5, t => /return (up to \w+ )?(target|a) [^.]*from your graveyard to your hand|target [^.]*card in your graveyard gains flashback|cast target [^.]*card from your graveyard/.test(t)],
  ["reanimate", "brings back a creature", 6, t => DO.rean(t)],
  ["counter", "a counterspell", 7, t => /counter (up to one )?target (?!activated|triggered)[^.]*spell/.test(t) && !RE_HATE.test(t)],
  ["counterAny", "counters anything", 1, t => /counter target spell(?! with| if it's| that)/.test(t)],
  ...Object.values(COLOR_WORD).map(c => ["hate" + c, `stops ${c} cards`, 7, t => RE_HATE.test(t) && new RegExp(`target ${c}\\b|if it's ${c}\\b`).test(t)]),
  ["ability", "counters abilities", 3, t => /counter target [^.]*(activated|triggered|ability)/.test(t)],
  ["redirect", "sends a spell somewhere else", 7, t => /change the target|choose new targets for (target|up to)/.test(t)],
  ["copy", "copies a spell", 7, t => /copy target [^.]*(instant|sorcery|spell)|copy (that|it)[^.]*spell/.test(t)],
  ["free", "can be cast for free", 3.5, (t, cd) => (cd.manaValue || 0) > 0 && /rather than pay this( spell)?'s mana cost|cast this( spell)? without paying its mana cost/.test(t) || (cd.manaValue === 0 && /at the beginning of your next upkeep, pay/.test(t))],
  ["bounce", "returns a permanent to its owner's hand", 6, t => /return (up to \w+ )?target [^.]*(permanent|creature|artifact|enchantment)[^.]* to (its|their) owners?'?s? hand/.test(t) && !/return (up to \w+ )?target [^.]*you (control|own)/.test(t)],
  ["bounceAny", "bounces any kind of permanent", 1.5, t => /return (up to \w+ )?target [^.]*(nonland )?permanent/.test(t)],
  ["kill", "creature removal", 6, t => (/(destroy|exile) (up to \w+ )?target (\w+ )*?(creature|permanent)/.test(t) || /target creature gets -(\d|x)/.test(t)) && !RE_HATE.test(t)],
  ["burn", "direct damage", 4, t => /deals? (\d+|x) damage to (any target|target creature|up to)/.test(t)],
  ["edict", "makes them sacrifice", 5, t => /(target|each) (player|opponent) sacrifices/.test(t)],
  ["hitArt", "deals with artifacts", 4, t => /(destroy|exile) target [^.]*artifact/.test(t)],
  ["hitEnch", "deals with enchantments", 4, t => /(destroy|exile) target [^.]*enchantment/.test(t)],
  ["wipe", "a board wipe", 7, t => /(destroy|exile) all (creatures|nonland|permanents|artifacts|other)|all creatures get -|damage to each (other )?creature|return all [^.]*to their owners/.test(t) || /\boverload\b/.test(t)],
  ["turn", "an extra turn", 10, t => /takes? (an|two) extra turns?/.test(t)],
  ["loseturn", "but you lose if you don't win on it", 2, t => /at the beginning of that turn's end step, you lose|you lose the game/.test(t)],
  ["combat", "an extra combat", 7, t => /additional combat phase/.test(t)],
  ["tax", "draws when opponents cast spells", 7, t => /whenever (an opponent|a player|a player other)[^.]*casts?[^]*?draw/.test(t)],
  ["oppdraw", "pays off what opponents do", 3, t => /whenever an opponent (draws|casts|searches|activates)/.test(t)],
  ["engine", "steady card draw", 5, t => /(whenever|at the beginning of)[^.]*(, |\. )(you )?(may )?(draw|pay [^.]*draw)/.test(t)],
  ["lifedraw", "turns life into cards", 7, t => /pay (\d+|x|any amount of) life[^]*?(draw|into your hand|exile the top)|(into your hand|draw)[^]{0,80}lose (that much )?life (equal)?/.test(t)],
  ["nodraw", "skips your draw step", 2, t => /skip your draw step/.test(t)],
  ["draw", "card draw", 4, t => /draws? (two|three|four|x|that many) cards|draw cards equal/.test(t)],
  ["cantrip", "cheap card selection", 4.5, (t, cd) => siOnce(cd) && (cd.manaValue || 0) <= 2 && /draw a card/.test(t) && !/draw (two|three)/.test(t)],
  ["looksee", "sets up your next draws", 2.5, t => /\bscry\b|surveil|look at the top (\w+) cards|look at target player's hand/.test(t)],
  ["impulse", "plays cards off the top of your library", 5, t => /exile the top [^.]*(your )?library[^]*you may (play|cast)/.test(t) && !/opponent's library/.test(t)],
  ["emptylib", "empties your library", 8, t => /exile the top card of your library[^]*repeat this process|reveal cards from the top of your library until[^]*exile all other|exile (all cards from )?your library/.test(t)],
  ["winlib", "wins with an empty library", 9, t => /cards in your library, you win|library has no cards[^.]*you win|draw from an empty library|no cards in (your|it)[^.]*win the game/.test(t)],
  ["mill", "fills a graveyard", 3.5, t => /\bmills? |into (your|their) graveyard/.test(t) && /\bmill|top \w+ cards/.test(t)],
  ["artsac", "sacrifices artifacts", 5, t => /sacrifice an artifact:|, sacrifice an artifact/.test(t)],
  ["untapself", "untaps itself", 2.5, t => /untap this/.test(t)],
  ["sacout", "sacrifices your creatures", 4, t => DO.outlet(t)],
  ["shield", "keeps your spells from being countered", 6, t => /spells? (you|this|of)?[^.]*can't be countered|target spell can't be countered|opponents can't cast|cost \{\d\} more to cast (unless|if it)|can't cast spells during your turn|(noncreature )?spells? costs? \{\d\} more/.test(t)],
  ["zerohate", "stops free spells", 5, t => /if no mana was spent/.test(t)],
  ["flash", "lets you cast at instant speed", 7, t => /cast [^.]*(spells|cards)? ?as though (they|it) had flash/.test(t)],
  ["discard", "makes them discard", 5, t => /(target|each) (player|opponent) (reveals|discards)|discards that card/.test(t) && !/each player discards/.test(t)],
  ["tokens", "makes creatures", 3.5, t => /(?<!controller )create[^.]*creature tokens?|\bamass\b/.test(t)],
  ["pump", "makes your team bigger", 4, t => /creatures you control get \+/.test(t)],
  ["grow", "+1/+1 counters", 3, t => /\+1\/\+1 counter/.test(t)],
  ["haste", "gives haste", 4, t => /(creatures you control|equipped creature|target creature)[^.]*haste/.test(t)],
  ["evade", "makes your creatures hard to block", 4, t => RE_EVADE_TEAM.test(t) || RE_EVADE_ONE.test(t)],
  ["guard", "protects your creatures", 5, t => /(creatures?|permanents) you control[^.]*(hexproof|shroud|indestructible|phase)|(equipped|target|enchanted) creature[^.]*(hexproof|shroud|indestructible|protection)/.test(t)],
  ["drain", "drains your opponents", 5, t => /each opponent loses|whenever [^.]*target opponent loses/.test(t)],
  ["life", "lifegain", 3, t => lifeOf(t) >= 0.5],
  ["steal", "takes their things", 5, t => DO.steal(t)],
  ["etb2", "doubles triggers", 6, t => /triggers? an additional time/.test(t)],
  ["dbl", "doubles damage", 6, t => RE_MULT.test(t)],
  ["gyhate", "exiles graveyards", 5, t => /exile [^.]*graveyards?/.test(t) && !/from your graveyard/.test(t)],
  ["stax", "slows everyone down", 5, t => /(each player|players|opponents) can't|don't untap during (their|its)/.test(t)],
].map(([id, label, w, test]) => ({ id, label, w, test }));
const SI_BY = Object.fromEntries(SI_DO.map(x => [x.id, x]));
/** Details of a job, not a job: two cards that only share these aren't alike. */
const SI_SMALL = new Set(["refill", "netmana", "free0", "slowrock", "fixing", "totop", "counterAny", "bounceAny", "free", "loseturn", "nodraw", "looksee", "untapself", "oppdraw", "grow", "life", "petal"]);
/** Downsides: nobody misses those. */
const SI_BAD = new Set(["slowrock", "loseturn", "nodraw", "untapself", "totop"]);
const SI_COL = { plains: "W", island: "U", swamp: "B", mountain: "R", forest: "G" };
/** Rules text without reminder text. */
function siText(cd) { let t = noReminder(cardT(cd)); if (["transform", "modal_dfc", "flip"].includes(cd.layout)) t = t.split("\n//\n")[0]; return t.replace(/ +/g, " "); }      // the back isn't what the card is played for
const siWords = t => { const ws = t.replace(/[^a-z0-9{}+\-/' ]+/g, " ").split(/\s+/).filter(w => w && !/^(the|a|an|of|to|and|or|this|it|that|is|your|you)$/.test(w)); return new Set([...ws, ...ws.slice(1).map((w, i) => ws[i] + " " + w)]); };
/** What a land does for a deck in these colors. colors: color -> how freely it makes it (1 = just tap it, less when it costs mana
    or only pays for some spells); a land that finds another one counts for every color. */
function siLand(cd, t, ident) {
  const colors = new Map(), types = (cd.typeLine || "").toLowerCase(), put = (c, v) => { if (ident.includes(c) && v > (colors.get(c) || 0)) colors.set(c, v); };
  const fetch = /(^|\n)\{t\}[^:\n]*sacrifice this: search your library for [^.]*(land|plains|island|swamp|mountain|forest)[^.]*battlefield/.test(t);
  for (const [k, c] of Object.entries(SI_COL)) if (types.includes(k)) put(c, 1);
  for (const line of t.split("\n")) { const m = line.match(/^([^"]*?): add ([^.]*)(.*)$/); if (!m) continue;
    const v = (/\{\d\}|\{\w\/\w\}/.test(m[1]) ? 0.55 : 1) * (/spend this mana only|activate only if/.test(m[3]) ? 0.3 : 1) * (/could produce/.test(m[2]) ? 0.85 : 1) * (/tap an untapped|remove|discard|exile/.test(m[1]) || / among /.test(m[2]) || /opponent/.test(m[3]) ? 0.45 : 1);
    for (const c of "WUBRG") if (m[2].includes(`{${c.toLowerCase()}}`)) put(c, v); if (/any (one )?(color|type)|commander's color|chosen color|combination of colors/.test(m[2])) for (const c of ident) put(c, v); }
  if (fetch) { const named = Object.entries(SI_COL).filter(([k]) => new RegExp(`\\b${k}\\b`).test(t)).map(([, c]) => c); if (!named.length || named.some(c => ident.includes(c))) for (const c of ident) put(c, 1); }
  const some = /tapped unless|if you don't, (it|this) enters tapped|tapped if /.test(t);
  return { colors, fetch, tapped: some ? 0.35 : /this enters tapped/.test(t) || (fetch && /battlefield tapped/.test(t)) ? 1 : 0,
    big: /(^|\n)\{t\}[^:\n]*: add (\{\w\}\{\w\}|two mana)(?! or)/.test(t) ? (/activate only if|spend this mana only/.test(t) ? 0.5 : 1) : 0, sac: /sacrifice a creature: add/.test(t), typed: Object.keys(SI_COL).some(k => types.includes(k)) };
}
/** Everything the comparison needs to know about a card, read once. */
function siRead(cd, ident = "WUBRG") {
  const t = siText(cd), land = /Land/.test(frontType(cd));
  return { cd, t, land, do: land ? [] : SI_DO.filter(x => x.test(t, cd)), lo: land ? siLand(cd, t, ident) : null, words: siWords(t), mv: !land && !cd.manaCost && !cd.manaValue && /suspend/i.test(cd.oracleText || "") ? 6 : cd.manaValue || 0, type: TYPE_ORDER.find(x => frontType(cd).includes(x)) || "Other", once: siOnce(cd) };
}
/** How rare each word is among these cards: "seven" says more than "target". */
function siRare(reads) { const n = new Map(); for (const r of reads) for (const w of r.words) n.set(w, (n.get(w) || 0) + 1); const N = reads.length + 1; return w => Math.log(1 + N / (n.get(w) || 0.5)); }
function siAlike(a, b, rare) {
  const len = r => r.len ||= Math.sqrt([...r.words].reduce((s, w) => s + rare(w) ** 2, 0)) || 1; let dot = 0; const [x, y] = a.words.size < b.words.size ? [a, b] : [b, a];
  for (const w of x.words) if (y.words.has(w)) dot += rare(w) ** 2; return dot / (len(a) * len(b));
}
/** Cards people already swap for each other, where the rules text alone doesn't tell the whole story. */
const SI_KIN = [["Grim Monolith", "Basalt Monolith", "Mana Vault", "Worn Powerstone", "Thran Dynamo"], ["Wheel of Fortune", "Wheel of Misfortune", "Naktamun Lorespinner // Wheel of Fortune", "Windfall", "Magus of the Wheel", "Reforge the Soul"],
  ["Final Fortune", "Last Chance", "Warrior's Oath"], ["Imperial Seal", "Vampiric Tutor"], ["Simian Spirit Guide", "Elvish Spirit Guide"], ["Mystic Remora", "Rhystic Study", "Esper Sentinel"],
  ["Demonic Consultation", "Tainted Pact"], ["Thassa's Oracle", "Laboratory Maniac", "Jace, Wielder of Mysteries"], ["Chain of Vapor", "Into the Flood Maw", "Alchemist's Retrieval"], ["Underworld Breach", "Yawgmoth's Will", "Past in Flames"], ["Necropotence", "Necrodominance", "Yawgmoth's Bargain"]];
const siKin = (a, b) => SI_KIN.some(g => g.includes(a) && g.includes(b));
/** How well b stands in for a (0 = not at all, about 1 = nearly the same card), and the jobs they share. */
function siClose(a, b, rare) {
  const ca = a.cd, cb = b.cd;
  if (a.land !== b.land) return { s: 0, same: [] };
  const alike = siAlike(a, b, rare), pop = Math.max(0, Math.min(1, swRank(cb) / 1.2)) * 0.07;
  if (a.land) {
    const A = a.lo, B = b.lo; let got = 0, want = 0; for (const [c, v] of A.colors) { want += v; got += Math.min(v, B.colors.get(c) || 0); }
    let s = want ? 0.5 * got / want + (B.colors.size > A.colors.size ? 0.02 : 0) : 0.3 + 0.03 * B.colors.size;
    s += 0.26 * (1 - Math.max(0, B.tapped - A.tapped)) + (A.fetch && B.fetch ? 0.06 : 0) + (A.typed && B.typed ? 0.05 : 0) + (A.sac && B.sac ? 0.2 : 0);
    s += A.big ? 0.3 * B.big - 0.15 : 0; s += alike * 0.1 + pop;
    return { s: Math.max(0, s), same: [] };
  }
  const sum = xs => xs.reduce((t, x) => t + x.w, 0), same = a.do.filter(x => b.do.includes(x)), big = same.some(x => !SI_SMALL.has(x.id));
  const extra = sum(b.do.filter(x => !a.do.includes(x))), all = sum(a.do);
  let s = all ? 0.62 * sum(same) / (all + 0.18 * extra) * (big ? 1 : 0.35) : 0;
  s += alike * (all ? 0.24 : 0.5);
  const d = b.mv - a.mv; s += 0.14 * Math.max(0, 1 - (d > 0 ? d : -d * 0.5) / 3) - Math.max(0, d - 2) * 0.04;
  s += a.type === b.type ? 0.05 : a.once && b.once ? 0.03 : 0;
  if (a.type === "Creature" && b.type === "Creature") { const subs = r => new Set(((r.cd.typeLine || "").split(" // ")[0].split("—")[1] || "").trim().split(/\s+/).filter(x => x && x !== "Human")), B = subs(b); if ([...subs(a)].some(x => B.has(x))) s += 0.04; if (!all) s += 0.1 - Math.min(0.1, Math.abs((+ca.power || 0) - (+cb.power || 0)) * 0.03); }
  if (siKin(ca.name, cb.name)) s += 0.22;
  if (alike > 0.65 && big) s += 0.18;                                  // the same card in all but name goes to its twin
  return { s: Math.max(0, s + pop), same: same.sort((x, y) => y.w - x.w) };
}

/** Who stands in for whom. lines: [{ key, r (siRead), n }], pool: [{ r, free, many }] (many: basic lands, any number may go in), saved: key -> name
    already picked. Each copy is used once, and the picks that lose the least go first. Returns key -> [{ p, s, same }], best first;
    the first one is the pick, and picks no other line has come before ones that are taken. */
const SI_MIN = 0.36, SI_GOOD = 0.72, SI_LAND = 0.74, SI_ALTS = 12;
async function siPlan(lines, pool, saved = new Map(), pause = async () => {}, deck = []) {
  const rare = siRare(pool.map(p => p.r)), all = new Map(), at = new Map(), used = new Map(), by = new Map(pool.map(p => [p.r.cd.name, p]));
  for (const [i, l] of lines.entries()) { if (i % 6 === 0) await pause(i);
    all.set(l.key, pool.map(p => ({ p, ...siClose(l.r, p.r, rare) })).sort((a, b) => b.s - a.s).slice(0, Math.max(60, lines.length + SI_ALTS))); }
  const room = p => p.free - (used.get(p) || 0), take = (k, e, n) => { at.set(k, e); used.set(e.p, (used.get(e.p) || 0) + n); }, n = new Map(lines.map(l => [l.key, l.n]));
  for (const l of lines) { const p = saved.has(l.key) && by.get(saved.get(l.key)); if (p) take(l.key, all.get(l.key).find(e => e.p === p) || { p, ...siClose(l.r, p.r, rare) }, l.n); }
  const pairs = lines.filter(l => !at.has(l.key)).flatMap(l => all.get(l.key).filter(e => e.s >= SI_MIN).map(e => ({ l, e }))).sort((a, b) => b.e.s - a.e.s);
  for (const { l, e } of pairs) if (!at.has(l.key) && room(e.p) > 0 && !(e.p.many && used.get(e.p) >= 3)) take(l.key, e, Math.min(l.n, room(e.p)));
  // two lines that are better off trading
  const open = lines.filter(l => at.has(l.key) && !saved.has(l.key)), val = (l, p) => all.get(l.key).find(e => e.p === p);
  for (let go = true, k = 0; go && k < 5; k++) { go = false; for (const a of open) for (const b of open) { if (a === b || a.n !== b.n) continue; const x = at.get(a.key), y = at.get(b.key), ax = val(a, y.p), by_ = val(b, x.p); if (ax && by_ && ax.s + by_.s > x.s + y.s + 0.005 && Math.min(ax.s, by_.s) >= SI_MIN) { at.set(a.key, ax); at.set(b.key, by_); go = true; } } }
  // nothing close: a strong, cheap card that does something this deck is already about
  const does = new Map(); for (const r of deck) for (const x of r.do) if (!SI_SMALL.has(x.id)) does.set(x.id, (does.get(x.id) || 0) + 1);
  const fitsIn = r => Math.max(0, ...r.do.map(x => Math.min(1, (does.get(x.id) || 0) / 5))) * 1.5;
  const strong = pool.filter(p => !p.r.land).map(p => ({ p, s: 0, same: [], filler: true, v: swRank(p.r.cd) - p.r.mv * 0.15 + fitsIn(p.r) })).sort((a, b) => b.v - a.v).slice(0, 80 + lines.length);
  const out = new Map();
  for (const l of lines) { if (!at.has(l.key)) { const e = (l.r.land ? all.get(l.key) : strong).find(e => room(e.p) > 0); if (e) take(l.key, e, Math.min(l.n, room(e.p))); } }
  for (const l of lines) { const x = at.get(l.key), rest = all.get(l.key).filter(e => e.p !== x?.p && e.s >= SI_MIN), free = rest.filter(e => room(e.p) > 0), more = free.concat(rest.filter(e => !free.includes(e))).slice(0, SI_ALTS - 1), fill = more.length < 3 ? strong.filter(e => e.p !== x?.p && room(e.p) > 0 && !more.some(m => m.p === e.p)).slice(0, 4) : [];
    out.set(l.key, [...(x ? [x] : []), ...more, ...(l.r.land ? [] : fill)]); }
  return out;
}
const siGrade = (a, e) => e.filler || e.s < SI_MIN ? "loose" : e.s >= (a.land ? SI_LAND : SI_GOOD) ? "close" : e.s >= (a.land ? 0.5 : 0.52) ? "job" : "loose";

// ------------------------------------------------------------------------------------------------ the deck and your copies
/** May copies sitting in your other decks be used? (this device) */
const siOthers = () => lsGet("standOthers", "") === "1";
/** Copies of a card this deck could use: loose ones, ones already in its own box, and with others also the ones in other decks. */
function siCopies(d, name, others = siOthers()) { return Store.byName(name).filter(i => { if (isWant(i) || i.qty <= 0) return false; const b = boxDeck(i.folder_id); return !b || b.id === d.id || others; }); }
const siCount = xs => xs.reduce((t, i) => t + i.qty, 0);
/** How many copies of this line need a stand-in: not yours (or in another deck), and no proxy in their place. */
function siNeed(d, c, others = siOthers()) {
  if (c.board !== "main" || isBasic(c)) return 0;
  const s = ownShare(d, c, isWant), got = s ? s.mine + s.freeN + (others ? s.otherN : 0) : siCount(siCopies(d, c.name, others));
  return Math.max(0, c.qty - proxOf(c) - got);
}
/** The stand-in picked for a line, when it's still needed and you still have it: { id, name, n } or null. */
function siOf(d, c) { const x = c.standin; if (!x?.name) return null; const n = Math.min(siNeed(d, c), siCount(siCopies(d, x.name))); return n > 0 ? { ...x, n } : null; }
/** You have the real card now, and a stand-in is still noted on the line. */
const siReady = (d, c) => !!c.standin?.name && c.board === "main" && !siNeed(d, c);
/** Copies of the stand-in that are in the deck's box, in place of this line. */
const siBoxed = (d, c) => d.box_id && c.standin?.name ? Math.min(Math.max(0, c.qty - proxOf(c) - cardStatus(d, c).mine), siCount(Store.byName(c.standin.name).filter(i => i.folder_id === d.box_id))) : 0;
const siHome = i => i.prev_folder_id && Store.get("folders", i.prev_folder_id) ? i.prev_folder_id : null;
/** Put n copies of a line's stand-in into the deck's box (loose copies only). Returns how many went in. */
function siPut(d, c, n, boxId) {
  let left = n; for (const i of siCopies(d, c.standin.name, false).filter(i => i.folder_id !== boxId).sort((a, b) => (b.card_id === c.standin.id) - (a.card_id === c.standin.id))) { const k = Math.min(left, i.qty); if (k > 0) { moveQty(i, k, boxId); left -= k; } } return n - left;
}
/** The stand-in leaves the deck: out of its box, back where it came from, and off the line. */
function siOut(d, c, n = c.qty) {
  let left = n; if (d.box_id && c.standin?.name) for (const i of Store.byName(c.standin.name).filter(i => i.folder_id === d.box_id)) { const k = Math.min(left, i.qty); if (k > 0) { moveQty(i, k, siHome(i)); left -= k; } }
  const now = Store.get("deck_cards", c.id); if (now) Store.save("deck_cards", { ...now, standin: null });
}
/** Remember rows as they are, to undo. */
function siSnap(d, names, ids) {
  const items = new Map(names.flatMap(n => Store.byName(n)).map(i => [i.id, i])), lines = ids.map(id => Store.get("deck_cards", id)).filter(Boolean);
  return () => { for (const n of names) for (const i of [...Store.byName(n)]) if (!items.has(i.id)) Store.remove("items", i.id);
    for (const [id, was] of items) if (Store.data.items.get(id) !== was) Store.save("items", { prev_folder_id: null, ...was, deleted: false });
    for (const c of lines) { const now = Store.get("deck_cards", c.id); if (now) Store.save("deck_cards", { ...now, standin: c.standin || null }); } redraw(); };
}
/** You got the real card: it takes its place, and the stand-in goes back where it came from. */
function siBack(id) {
  const c = Store.get("deck_cards", id), d = c && Store.get("decks", c.deck_id); if (!d || !c.standin) return;
  const name = c.standin.name, undo = siSnap(d, [c.name, name], [id]), boxed = d.built && d.box_id;
  if (boxed) { let n = Math.max(0, c.qty - proxOf(c) - cardStatus(d, c).mine); for (const i of siCopies(d, c.name, false).filter(i => i.folder_id !== d.box_id).sort((a, b) => (b.card_id === c.card_id) - (a.card_id === c.card_id))) { const k = Math.min(n, i.qty); if (k > 0) { moveQty(i, k, d.box_id); n -= k; } } }
  siOut(d, c); toastAct(`${c.name} is in, ${name} is out.`, "Undo", undo); redraw();
}
/** The list as the deck is really built now, stand-ins in place of the cards they cover. */
function siList(d) {
  return BOARDS.filter(([k]) => k !== "maybe").map(([k, l]) => { const xs = deckCards(d.id).filter(c => c.board === k), n = new Map(); if (!xs.length) return ""; const put = (name, q) => q > 0 && n.set(name, (n.get(name) || 0) + q);
    for (const c of xs) { const s = siOf(d, c); put(c.name, c.qty - (s?.n || 0)); if (s) put(s.name, s.n); }
    return (k === "main" ? "" : `${l}\n`) + [...n].map(([name, q]) => `${q} ${name}`).join("\n"); }).filter(Boolean).join("\n\n");
}
/** On the deck's list: what's standing in for this card. */
function siChip(d, c) {
  if (!c.standin) return ""; const s = siOf(d, c), go_ = `onclick="event.stopPropagation();siOpen()"`;
  if (s) return `<button class="ownchip tap stand" title="${esc(s.name)} stands in until you get ${esc(c.name)}. Click to see your stand-ins" ${go_}>${icon("swap", "s")} ${esc(cpShort(s.name))} for now</button>`;
  return siReady(d, c) ? `<button class="ownchip ok tap stand" title="You have the real card now. Click to take ${esc(c.standin.name)} out" ${go_}>${icon("check", "s")} You have it: take ${esc(cpShort(c.standin.name))} out</button>` : "";
}

// ------------------------------------------------------------------------------------------------ the Stand-ins tab
const SI = { deck: null, sig: "", busy: false, plan: null, reads: new Map(), lines: [], err: "", unread: 0, sort: "close", open: {}, at: new Map(), combos: new Map() };
const siOpen = () => { DV.tab = "suggest"; SYN.mode = "own"; redraw(); window.scrollTo(0, 0); };
const siProx = name => typeof proxFree === "function" ? proxFree(name) || 0 : 0;
const siSig = (d, cs) => [d.id, d.format, siOthers(), deckIdent(d.id), cs.filter(c => c.board !== "maybe").map(c => `${c.name}:${siNeed(d, c)}`).sort().join()].join("|");
const siReadOf = (c, ident) => { const k = c.id + ident; let r = SI.reads.get(k); if (!r) SI.reads.set(k, r = siRead(c, ident)); return r; };

async function siRun(d, cs) {
  const sig = siSig(d, cs); if (SI.busy || Sync.partial() || (SI.sig === sig && SI.plan)) return;
  Object.assign(SI, { busy: true, err: "", sig, plan: null, at: new Map() }); SW.note = "Looking through the cards you own…";
  try {
    await new Promise(r => setTimeout(r));
    const need = cs.filter(c => siNeed(d, c) > 0), fmt = deckFmt(), ident = deckIdent(d.id) ?? deckInfo(d).colors, inDeck = new Set(cs.filter(c => c.board !== "maybe").map(c => c.name));
    const mine = await swOwned(d, cs, inDeck), gcs = [...inDeck].filter(n => gcCategory(n)).length, fits = c => [...(c.colorIdentity || "")].every(x => ident.includes(x)) && (!fmt || !c.legal || legalIn(c, fmt)) && !isGimmick(c) && !/Conspiracy|Vanguard|Plane |Scheme|Dungeon/.test(c.typeLine || "");
    const pool = []; let seen = 0;
    for (const c of mine.cards) { if (++seen % 400 === 0) await new Promise(r => setTimeout(r)); if (!fits(c) || (gcs <= 3 && gcCategory(c.name))) continue; const free = siCount(siCopies(d, c.name)); if (free) pool.push({ r: siReadOf(c, ident), free }); }
    for (const [n, k] of [["Plains", "W"], ["Island", "U"], ["Swamp", "B"], ["Mountain", "R"], ["Forest", "G"]]) { if (!ident.includes(k)) continue; const i = siCopies(d, n), used = cs.filter(c => c.name === n && c.board !== "maybe").reduce((t, c) => t + c.qty, 0), free = siCount(i) - used;
      if (free > 0) pool.push({ many: true, free, r: siRead({ id: i[0].card_id, name: n, typeLine: `Basic Land — ${n}`, oracleText: "", manaValue: 0, manaCost: "", edhrecRank: 1, image: cardImg(i[0].card_id) }, ident) }); }
    await swRanks(pool.map(p => p.r.cd));
    const lines = need.map(c => ({ key: c.id, c, n: siNeed(d, c), r: siReadOf(DV.cards.get(c.card_id), ident) })), saved = new Map(need.filter(c => siOf(d, c)).map(c => [c.id, c.standin.name]));
    swSay("Comparing them with the cards you're missing…");
    const plan = await siPlan(lines, pool, saved, () => new Promise(r => setTimeout(r)), cs.filter(c => c.board === "main" && DV.cards.get(c.card_id)).map(c => siReadOf(DV.cards.get(c.card_id), ident)));
    Object.assign(SI, { plan, lines, pool, unread: mine.failed });
    siCombos(d, cs);
  } catch (e) { console.warn("stand-ins", e); SI.err = e.message || String(e); SI.plan = new Map(); }
  finally { SI.busy = false; if (route.v === "deck" && DV.tab === "suggest" && SYN.mode === "own") redrawBehind(); }
}
/** Which missing cards are part of the deck's combos: a stand-in usually can't do that part. */
async function siCombos(d, cs) {
  const m = new Map(), put = x => { for (const n of x.cards) if (!m.has(n) || m.get(n).length > x.cards.length) m.set(n, x.cards); };
  try { (typeof cpWins === "function" ? cpWins(d, cs).wins : []).forEach(put); } catch {}
  SI.combos = m; const sb = await swCombos(d, cs); if (sb && !sb.error) for (const x of sb.combos || []) put(x);
  if (SI.deck === d.id && m.size && route.v === "deck" && DV.tab === "suggest" && SYN.mode === "own") redrawBehind();
}
/** The stand-in on show for a line: the saved one, or the suggestion you're looking at. */
const siNow = l => { const c = Store.get("deck_cards", l.key), d = c && Store.get("decks", c.deck_id), s = c && siOf(d, c), xs = SI.plan.get(l.key) || []; return s ? xs.find(e => e.p.r.cd.name === s.name) || siMake(l, s.name) : SI.at.get(l.key) || xs[0] || null; };
function siMake(l, name) { const p = SI.pool.find(p => p.r.cd.name === name); return p ? { p, ...siClose(l.r, p.r, SI.rare ||= siRare(SI.pool.map(p => p.r))) } : null; }
/** Copies of a card the other lines aren't using (picked or suggested). */
function siRoom(l, p) { return p.free - SI.lines.reduce((t, x) => t + (x !== l && siNow(x)?.p === p ? Math.min(x.n, p.free) : 0), 0); }
function siSave(l, e) { const c = Store.get("deck_cards", l.key); if (c && e) Store.save("deck_cards", { ...c, standin: { id: e.p.r.cd.id, name: e.p.r.cd.name } }); }
const siLine = id => SI.lines.find(l => l.key === id);
/** Another pick for a line. If it's already in use for another card, that one is left alone: taken cards aren't offered. */
function siNext(id) {
  const l = siLine(id), xs = SI.plan.get(id), k = xs.indexOf(siNow(l)); for (let j = 1; j <= xs.length; j++) { const e = xs[(k + j + xs.length) % xs.length]; if (siRoom(l, e.p) > 0) return siTo(l, e); }
  toast("Nothing else you own comes close. Try \"Pick my own\".");
}
function siTo(l, e) { const c = Store.get("deck_cards", l.key), d = Store.get("decks", c.deck_id), had = siOf(d, c); SI.at.set(l.key, e); if (had) { const n = siBoxed(d, c); if (n) siOut(d, c, n); siSave(l, e); const now = Store.get("deck_cards", l.key); if (n) siPut(d, now, n, d.box_id); } redraw(); }
function siUse(id) { const l = siLine(id), e = siNow(l); siSave(l, e); redraw(); }
function siDrop(id) { const c = Store.get("deck_cards", id), d = Store.get("decks", c.deck_id), l = siLine(id), e = l && siNow(l), undo = siSnap(d, [c.standin.name], [id]), name = c.standin.name; if (e) SI.at.set(id, e); siOut(d, c); toastAct(`${name} isn't standing in anymore.`, "Undo", undo); redraw(); }
function siAll() {
  const d = Store.get("decks", DV.id), todo = SI.lines.filter(l => { const c = Store.get("deck_cards", l.key); return c && !siOf(d, c) && !siProx(c.name) && siNow(l); }), undo = siSnap(d, [], todo.map(l => l.key));
  for (const [l, e] of todo.map(l => [l, siNow(l)])) siSave(l, e); toastAct(`${todo.length} stand-in${todo.length === 1 ? "" : "s"} noted. Your deck list is the same.`, "Undo", undo); redraw();
}
function siClear() { const d = Store.get("decks", DV.id), cs = deckCards(d.id).filter(c => c.standin), undo = siSnap(d, cs.map(c => c.standin.name), cs.map(c => c.id)); for (const c of cs) siOut(d, c); toastAct("All stand-ins are off this deck.", "Undo", undo); redraw(); }
/** Any card you own, closest first, with a search box. */
function siPick(id) {
  const l = siLine(id); SI.rare ||= siRare(SI.pool.map(p => p.r)); const c = Store.get("deck_cards", id), all = SI.pool.map(p => ({ p, ...siClose(l.r, p.r, SI.rare) })).sort((a, b) => b.s - a.s);
  const rows = q => { const xs = (q ? all.filter(e => e.p.r.cd.name.toLowerCase().includes(q) || nameHas(e.p.r.cd.name, q)) : all).slice(0, 60);
    return xs.length ? xs.map(e => { const x = e.p.r.cd, busy = siRoom(l, e.p) <= 0; return `<div class="pi" ${busy ? "" : `data-v="${esc(x.name)}"`} style="${busy ? "opacity:.5" : ""}"><span class="pthumb" style="background-image:url('${esc(x.image || cardImg(x.id))}')"></span><span>${esc(x.name)} ${mana(x.manaCost)}<br><small class="muted">${busy ? "Standing in for another card" : esc(siWhere(x.name))}</small></span></div>`; }).join("") : `<div class="empty small">No card you own matches that, in this deck's colors.</div>`; };
  const s = sheet(`<div class="shead">Instead of ${esc(c.name)}</div><div class="searchbar" style="margin:10px 14px">${icon("search")}<input id="si_q" placeholder="Search the cards you own" autocomplete="off"></div><div class="pick" id="si_l" style="padding:0 0 8px;min-height:50vh">${rows("")}</div>`, e => { const m = e.target.closest("[data-v]"); if (!m) return; const x = all.find(e => e.p.r.cd.name === m.dataset.v); closeSheet(); siTo(l, x); if (!siOf(Store.get("decks", c.deck_id), Store.get("deck_cards", id))) siUse(id); });
  s.querySelector("#si_q").oninput = e => { s.querySelector("#si_l").innerHTML = rows(e.target.value.trim().toLowerCase()); };
}
const siWhere = name => { const w = whereIs(name); return !w.length ? "" : w[0].deck ? `in your ${w[0].deck.name} deck` : w[0].label === LOOSE ? "In your collection" : w[0].label; };

const siJoin = xs => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
/** Why this card, and what you give up. */
function siWhy(a, e) {
  const b = e.p.r, d = b.mv - a.mv, cost = !a.land && d ? `costs ${Math.abs(d)} ${d > 0 ? "more" : "less"}` : "";
  if (a.land) { const A = a.lo, B = b.lo, good = [...B.colors].filter(([, v]) => v >= 0.5).map(([c]) => COLOR_WORD[c]), lost = [...A.colors.keys()].filter(c => !B.colors.has(c)).map(c => COLOR_WORD[c]), less = [lost.length && `no ${siJoin(lost).replace(" and ", " or ")} mana`, B.tapped > A.tapped && (B.tapped === 1 ? "slower: it comes in tapped" : "sometimes comes in tapped"), A.big > B.big && (B.big ? "only makes two mana some of the time" : "one mana less")].filter(Boolean);
    return [B.fetch ? "Finds you a land." : good.length ? `Makes ${siJoin(good)} mana.` : B.big ? "Makes two colorless mana." : "A land to fill the spot.", less.length ? `What you lose: ${less.join(", ")}.` : ""]; }
  const main = e.same.filter(x => !SI_SMALL.has(x.id)), lost = a.do.filter(x => !b.do.includes(x) && !SI_BAD.has(x.id) && !(x.id === "refill" && b.do.some(y => y.id === "wheel"))).sort((x, y) => y.w - x.w).slice(0, 2).map(x => x.label);
  if (e.filler || !main.length) return [`Nothing close is left in your collection, so this is just a good card to fill the spot.`, ""];
  return [`Both: ${siJoin(main.slice(0, 2).map(x => x.label))}.`, [lost.length && `Only the real one: ${siJoin(lost)}.`, cost && `The stand-in ${cost}.`].filter(Boolean).join(" ")];
}
function siCard(l, d) {
  const c = Store.get("deck_cards", l.key), e = siNow(l), s = siOf(d, c), x = e?.p.r.cd, pr = rowPrice(c), away = siCount(Store.byName(c.name).filter(i => !isWant(i) && boxDeck(i.folder_id) && boxDeck(i.folder_id).id !== d.id)), deck = away && whereIs(c.name).find(w => w.deck && w.deck.id !== d.id)?.deck.name, prox = siProx(c.name), combo = SI.combos.get(c.name);
  const pic = (id, img, name, cls, tag, badge = "") => `<button class="swpic ${cls}" onclick="swView('${id}')" title="${esc(name)}"><span class="swtag">${tag}</span><span class="swart" style="background-image:url('${esc(img)}')">${badge}</span><span class="swn">${esc(name)}</span></button>`, why = e ? siWhy(l.r, e) : [], n = e ? Math.min(l.n, e.p.free) : 0;
  return `<div class="card-s swcard sicard ${s ? "on" : ""}"><div class="swpics">${pic(c.card_id, cardImg(c.card_id, "normal"), c.name, "out", deck ? "In another deck" : "Don't have", pr != null ? `<span class="badge p">${moneyK(pr)}</span>` : "")}${x ? `<span class="swarrow">→</span>${pic(x.id, x.image || cardImg(x.id, "normal"), x.name, "in", s ? "Standing in" : "You own")}` : ""}</div>
    <div class="swinfo">${prox ? `<div class="small good" style="margin-bottom:6px">You have a proxy of this one that isn't in a deck.</div>` : ""}${x ? `<div class="small">${esc(why[0])}</div>${why[1] ? `<div class="small muted" style="margin-top:4px">${esc(why[1])}</div>` : ""}` : `<div class="small muted">Nothing you own fits here.</div>`}
      ${combo ? `<div class="small" style="margin-top:6px;color:var(--gold)">Part of a combo with ${esc(siJoin(combo.filter(n => n !== c.name).slice(0, 3).map(cpShort)))}. Expect that line not to work until you get the real one.</div>` : ""}
      ${deck ? `<div class="small muted" style="margin-top:6px">Yours is in ${esc(deck)}.</div>` : ""}${l.n > 1 ? `<div class="small muted" style="margin-top:6px">Covers ${n} of the ${l.n} copies you need.</div>` : ""}
      ${x ? `<div style="margin-top:8px"><span class="ownchip ok">${icon("inbox", "s")} ${esc(siWhere(x.name))}</span></div>` : ""}
      <div class="swbtns">${prox && typeof proxUse === "function" ? `<button class="btn primary small" onclick="siProxy('${l.key}')">${icon("copy", "s")} Use my proxy</button>` : ""}${s ? "" : x ? `<button class="btn ${prox ? "tonal" : "primary"} small" onclick="siUse('${l.key}')">${icon("check", "s")} Use it</button>` : ""}
        ${(SI.plan.get(l.key) || []).length > 1 ? `<button class="btn tonal small" onclick="siNext('${l.key}')">Another card</button>` : ""}<button class="btn text small" onclick="siPick('${l.key}')">Pick my own</button>${s ? `<button class="btn text small" onclick="siDrop('${l.key}')">Remove</button>` : ""}</div></div></div>`;
}
function siProxy(id) { const c = Store.get("deck_cards", id), d = Store.get("decks", c.deck_id); if (c.standin) siOut(d, c); proxUse(id, Math.min(siProx(c.name), siNeed(d, c))); toast(`Your ${c.name} proxy is in the deck.`); redraw(); }
const SI_SECS = [["close", "teal", "Close matches", "these do nearly the same thing"], ["job", "blue", "Same job, not as good", "the deck still works, a bit slower or weaker"], ["loose", "gold", "Nothing close", "these change the deck the most, so they're good ones to buy first"]];
const SI_SORTS = [["close", "Closest match"], ["gap", "Buy these first"], ["cheap", "Cheapest to buy"]];
function siTab(d, cs) {
  if (SI.deck !== d.id) Object.assign(SI, { deck: d.id, sig: "", plan: null, open: {}, at: new Map(), combos: new Map(), err: "" });
  siRun(d, cs); SI.rare = null;
  const chip = (on, act, l, t) => `<button class="chip ${on ? "on" : ""}" onclick="${act}" title="${t}">${l}</button>`, ready = cs.filter(c => siReady(d, c)), back_ = ready.length ? `<div class="bsec teal" style="margin-top:22px">You have the real one now <span class="bn">${ready.length}</span><div class="bsub">swap these back in</div></div><div class="card-s"><div class="divs">${ready.map(c => `<div class="row" style="padding:8px 0;gap:8px"><div class="grow"><b>${esc(c.name)}</b><div class="muted small">${esc(c.standin.name)} comes out</div></div><button class="btn primary small" onclick="siBack('${c.id}')">${icon("swap", "s")} Swap back</button></div>`).join("")}</div></div>` : "";
  const intro = `<div class="t" style="text-align:left">Build it with cards you own</div><div class="muted small">For every card you don't have, the closest one in your collection fills in until you get it. Your deck list stays the way it is.</div>`, others = `<div class="togrow" style="font-weight:500;margin:12px 0 0"><span>Use cards from my other decks</span>${cb(siOthers(), `lsSet('standOthers',siOthers()?'':'1');redraw()`)}</div>`;
  if (Sync.partial()) return `<div class="card-s">${intro}</div><div class="empty">Your library is still loading, so what you own isn't known yet.</div>`;
  if (SI.busy || !SI.plan) return `<div class="card-s">${intro}</div><div class="empty"><span class="spinner"></span> <span id="swnote">${esc(SW.note)}</span></div>`;
  if (SI.err) return `<div class="card-s">${intro}</div><div class="empty">Couldn't work out stand-ins right now: ${esc(SI.err)}<br><button class="btn tonal small" style="margin-top:10px" onclick="SI.plan=null;redraw()">Try again</button></div>`;
  const live = SI.lines.filter(l => { const c = Store.get("deck_cards", l.key); return c && siNeed(d, c) > 0; }), line = l => Store.get("deck_cards", l.key), on = live.filter(l => siOf(d, line(l))), todo = live.filter(l => !siOf(d, line(l)) && !siProx(line(l).name) && siNow(l)), cost = live.reduce((t, l) => t + (Store.byName(line(l).name).some(i => !isWant(i)) ? 0 : (rowPrice(line(l)) || 0) * l.n), 0);
  const total = cs.filter(c => c.board === "main" || c.board === "commander").reduce((t, c) => t + c.qty, 0), missing = live.reduce((t, l) => t + l.n, 0), covered = on.reduce((t, l) => t + siOf(d, line(l)).n, 0), lead = cs.filter(c => c.board === "commander" && !siCopies(d, c.name).length && !proxOf(c)).map(c => c.name);
  const tile = (v, l) => `<div class="swb"><b>${v}</b><span>${l}</span></div>`;
  const head = `<div class="card-s">${intro}<div class="swbal sibal" style="margin-top:12px">${tile(total - missing - lead.length, "ready to go")}${tile(covered, "stand-ins in")}${tile(missing - covered, "still open")}${tile(moneyK(cost), "left to buy")}</div>${others}
    ${todo.length || on.length ? `<div class="swbtns">${todo.length ? `<button class="btn primary" onclick="siAll()">${icon("check")} Use all ${todo.length} suggestions</button>` : ""}${on.length ? `<button class="btn tonal" onclick="siCopy()">${icon("copy")} Copy the list with stand-ins</button><button class="btn text" onclick="siClear()">Remove all</button>` : ""}</div>` : ""}
    ${live.length > 1 ? `<div class="chips" style="margin-top:12px">${SI_SORTS.map(([k, l]) => chip(SI.sort === k, `SI.sort='${k}';redraw()`, l, `Sort by: ${l}`)).join("")}</div>` : ""}</div>`;
  const notes = [lead.length && `Your commander can't have a stand-in, and ${siJoin(lead)} isn't free for this deck.`, SI.unread && `${SI.unread.toLocaleString()} of your cards couldn't be looked up this time.`, on.length && !d.built && "Ready to sleeve it up? Mark the deck as built and the stand-ins go into its box with the rest."].filter(Boolean);
  const view = live.map(l => ({ l, e: siNow(l), pr: rowPrice(line(l)) ?? 1e9 })), score = v => v.e ? v.e.s : -1, sorted = view.sort(SI.sort === "cheap" ? (a, b) => a.pr - b.pr : SI.sort === "gap" ? (a, b) => score(a) - score(b) || a.pr - b.pr : (a, b) => score(b) - score(a));
  DV.res = sorted.flatMap(v => [DV.cards.get(line(v.l).card_id), v.e?.p.r.cd]).filter((c, k, xs) => c && xs.findIndex(x => x?.id === c.id) === k);
  const list = (key, xs) => { const open = SI.open[key], show = open ? xs : xs.slice(0, 8); return show.map(v => siCard(v.l, d)).join("") + (xs.length > 8 ? `<button class="btn text small" onclick="SI.open['${key}']=${!open};redraw()">${open ? "Show fewer" : `Show ${xs.length - 8} more`}</button>` : ""); };
  const body = SI.sort !== "close" ? `<div style="margin-top:14px">${list("all", sorted)}</div>` : SI_SECS.map(([k, cls, title, sub]) => { const xs = sorted.filter(v => (v.e ? siGrade(v.l.r, v.e) : "loose") === k); return xs.length ? `<div class="bsec ${cls}" style="margin-top:22px">${title} <span class="bn">${xs.length}</span><div class="bsub">${sub}</div></div>${list(k, xs)}` : ""; }).join("");
  return head + (notes.length ? `<div class="small muted" style="margin:10px 4px">${notes.map(esc).join("<br>")}</div>` : "") + back_ + body + (live.length ? "" : `<div class="empty">${icon("check")}You have every card for this deck${lead.length ? " except the commander" : ""}.</div>`);
}
function siCopy() { navigator.clipboard?.writeText(siList(Store.get("decks", DV.id))); toast("Copied: the deck as it's built now, stand-ins included."); }

/* Synergy suggestions v4 (what the deck is about, and the user's say in it, is in deckgoals.js): read every card in the 99, work out what each one MAKES (ETB triggers, stolen creatures,
   the crown, tokens, creatures in the graveyard, spells, cards drawn…) and what it USES (blink, payoffs for stolen
   cards, reanimation, sac outlets, spell payoffs…). A theme is real only when the 99 has both sides: makers AND users.
   The commander adds to a theme but isn't needed for it, so the plan still works when the commander is dead.
   From that it writes how the deck plays (early turns → engine → how it wins, what it does without the commander,
   what's missing) and suggests cards for the weak side of each picked theme, plus any gaps.
   Our own logic on top of Scryfall search, not EDHREC's lists. */
"use strict";

/** Suggestions aren't filtered by legality (home games don't care), but an illegal card gets flagged. The deck's format
    decides; a deck with no format (or casual/cube) that has a commander is checked against Commander. */
/** Never suggested at all: Attractions and sticker cards (Unfinity), per Eric. Other illegal cards are suggested with a warning. */
const NO_GIMMICK_Q = `-t:attraction -t:stickers -o:sticker -o:attraction -o:"{TK}"`;
const isGimmick = c => /Attraction|Stickers/.test(c.typeLine || "") || /sticker|attraction|\{tk\}/i.test(c.oracleText || "");
function sugFmt(d) { const f = d?.format; if (f && !["casual", "cube"].includes(f)) return f;
  return typeof deckCards === "function" && deckCards(d.id).some(c => c.board === "commander") ? "commander" : null; }
function sugIllegal(c, d) { const f = sugFmt(d); return !!f && !(c.legal || []).includes(f); }
function sugLegalNote(c, d) { const f = sugFmt(d); if (!f || (c.legal || []).includes(f)) return "";
  const why = (c.banned || []).includes(f) ? "banned" : (c.legal || []).length ? "not legal" : "not tournament legal in any format (sticker / Acorn / Un-card)";
  return `<div class="small" style="margin-top:4px;color:var(--warn,#d98b00)"><b>⚠ Not legal in ${esc(f[0].toUpperCase() + f.slice(1))}</b> · ${why}. Fine for home games, not at the store.</div>`; }


IC.bulb = "M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9v1zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7z";

const isType = (cd, re) => re.test((cd.typeLine || "").split(" // ")[0]);
const POISON_RE = /\binfect\b|toxic \d|poison counter/;

/* ---------- what single cards do (t = rules text, lowercase, the card's own name → "this") ---------- */
const DO = {
  etb: (t, cd) => isType(cd, /Creature/) && /(when|whenever) this enters(?! tapped)/.test(t),
  blink: t => /exile (another |up to (one|two) )?(other )?target (nontoken )?(creature|permanent|artifact or creature|nonland permanent)s? you (control|own)[^.]*(\.|,) (then )?return|exile (it|them)[^.]*return (it|them|that card|those cards) to the battlefield|triggers an additional time|return (another )?target (creature|permanent) you control to its owner's hand/.test(t),
  keep: t => /return (it|that card|those cards|them|the exiled card) to the battlefield under your control/.test(t) && !/creature you own/.test(t),
  steal: t => /gain control of|exchange control/.test(t),
  theirGy: t => /from (all|any|an opponent's|a|target player's|that player's|each opponent's) graveyards? (on)?to the battlefield under your control|creature card from a graveyard onto the battlefield|onto the battlefield under your control from (a|an|any|all|target player's|an opponent's) graveyards?|from all graveyards/.test(t),
  theirCards: t => /you may (cast|play) [^.]*(you don't own|an opponent owns|cards exiled with this)|exile the top (card|\w+ cards) of (target|each|that) (opponent's|player's) library/.test(t),
  notOwn: t => /you don't own|you control but don't own|an opponent owns|owned by an opponent/.test(t),
  crown: t => /becomes? the monarch/.test(t),
  crownUse: t => /(you're|you are|isn't|is) the monarch|the monarch controls|can't attack you unless|creatures can't attack you|can't attack you\b|attacks you[^.]*loses? \d+ life/.test(t),
  tok: t => /create[^.]*tokens?|populate|amass|fabricate|incubate/.test(t),
  tokUse: t => /tokens? you control|whenever (a|one or more) (creature )?tokens?|for each (creature )?token|creatures you control get \+\d/.test(t),
  outlet: t => /sacrifice (a|another|any number of) (other )?(creature|permanent|artifact)s?[^.:]*:/.test(t),
  dies: t => /whenever (a|another|one or more) (other )?(nontoken )?creatures? (you control )?(dies|die)|whenever you sacrifice/.test(t),
  fill: t => /\bmills?\b|surveil|dredge|discards? (a|two|three|x|their hand|your hand|any number)|entomb|cards? of your library into your graveyard/.test(t),
  rean: t => /creature cards? from (your|a|all|any|an opponent's) graveyards? (on)?to the battlefield|(return|put) (target|up to one target|a) [^.]*creature card[^.]* from (your|a) graveyard (on)?to the battlefield|onto the battlefield under your control from/.test(t),
  spell: (t, cd) => isType(cd, /Instant|Sorcery/),
  spellUse: t => /instant (or|and) sorcery spells?|instant spells? you cast|sorcery spells? you cast|magecraft|prowess|whenever you cast (a|an|your first) (instant|noncreature)|(instant|sorcery|noncreature)( spells?)?[^.]*costs? [^.]*less/.test(t),
  counter: (t, cd) => /counter target (spell|noncreature spell|creature spell|instant|sorcery|artifact|enchantment|activated|triggered|ability|spell, activated)/.test(t) && !isType(cd, /Land/),
  counterUse: t => /spell or ability you control counters|whenever you counter|counters a spell|during an opponent's turn|untap all lands you control/.test(t),
  draw: t => /draws? (two|three|four|five|six|seven|x|that many|\d+) cards|each player draws|draw cards equal|draw a card for each|whenever [^.]*, (you )?draws? a card|at the beginning of [^.]*, draw|become the monarch/.test(t),
  drawUse: t => /whenever (you|a player|an opponent) draws?|no maximum hand size|cards in your hand|for each card you've drawn/.test(t),
  empty: t => /draws? x cards|draw x cards|exile your library|exile the top x cards of your library|target player draws/.test(t),
  win: t => /you win the game/.test(t),
  p1: t => /(put|puts|with|enters with) (a|an|one|two|three|x|that many|\w+) \+1\/\+1 counters?|\+1\/\+1 counters? on (it|each|target)|\b(adapt|evolve|outlast|bolster|modular|graft|riot|mentor|training|backup)\b/.test(t),
  p1Use: t => /with a \+1\/\+1 counter on it|for each \+1\/\+1 counter|one or more \+1\/\+1 counters|that many plus one|twice that many|proliferate/.test(t),
  dt: t => /(^|\n|, |\. )deathtouch\b|(has|have|gains?) deathtouch/.test(t),
  dtUse: t => /fights? (another )?target|deals damage equal to its power to|\{t\}[^.]*: [^.]*deals (1|2|x) damage to (any target|target creature)|have first strike|gains? first strike/.test(t),
  poison: t => POISON_RE.test(t),
  poisonUse: t => /proliferate|can't be blocked/.test(t),
  life: t => /you gain (\d+|x|that much) life|\blifelink\b|extort/.test(t),
  lifeUse: t => /whenever you gain life|if you would gain life|life you gained this turn/.test(t),
  art: (t, cd) => (isType(cd, /Artifact/) && !isType(cd, /Equipment/) && !(/\{t\}[^.]*: add \{/.test(t) && !/artifacts? you control/.test(t))) || /create[^.]*(treasure|clue|food|blood|map|powerstone) tokens?/.test(t),
  artUse: t => /artifacts? you control|whenever an artifact|for each artifact|improvise|metalcraft|affinity for artifacts/.test(t),
  ench: (t, cd) => isType(cd, /Enchantment/),
  enchUse: t => /constellation|enchantments you control|whenever you cast an enchantment|whenever an enchantment/.test(t),
  land: t => /play an additional land|put (a|up to (one|two)) land cards? [^.]*onto the battlefield|search your library for [^.]*lands?[^.]* onto the battlefield/.test(t),
  landUse: t => /landfall|whenever a land (you control )?enters/.test(t),
  eq: (t, cd) => isType(cd, /Equipment|Aura/),
  eqUse: t => /equipped creature you control|for each (aura|equipment)|whenever an aura|equip abilities|equipment you control|aura spells?/.test(t),
};

/* ---------- jobs every deck needs (for "how it plays" and gaps) ---------- */
const ROLES = [
  { id: "ramp", label: "ramp", want: 10, test: (t, cd) => (!isType(cd, /Land/) && /\{t\}[^.]*: add \{|add (one mana|two mana|\{c\}\{c\})/.test(t)) || /search your library for [^.]*(basic )?lands?|put (a|up to (one|two)) land cards? [^.]*onto the battlefield|create[^.]*treasure/.test(t) || (/costs? \{1\} less/.test(t) && isType(cd, /Artifact/)),
    q: `((t:artifact o:"{T}: Add" mv<=3) or (o:"search your library for a basic land" t:sorcery) or (o:"costs {1} less" t:artifact))`, why: "gets you to your big turns faster" },
  { id: "draw", label: "card draw", want: 10, test: t => DO.draw(t),
    q: `(o:"draw a card" (o:"whenever" or o:"at the beginning of")) -t:land`, why: "keeps cards coming every turn instead of once" },
  { id: "removal", label: "removal", want: 8, test: t => /(destroy|exile) target (creature|artifact|enchantment|nonland permanent|permanent|planeswalker)(?! you control)|return target (creature|nonland permanent)[^.]* to (its|their) owner's hand|deals \d+ damage to target creature|target (player|opponent) sacrifices|each opponent sacrifices|gain control of target/.test(t),
    q: `((o:"destroy target" or o:"exile target") (o:creature or o:"nonland permanent") (t:instant or t:sorcery) mv<=3)`, why: "cheap answers to the threats that beat you" },
  { id: "wipe", label: "board wipes", want: 2, test: t => /destroy all|exile all (creatures|nonland)|return all [^.]*to their owners' hands|all creatures get -|deals \d+ damage to each creature|each player sacrifices all|gain control of all/.test(t),
    q: `(o:"destroy all creatures" or o:"destroy all nonland" or o:"exile all creatures" or o:"return all nonland permanents")`, why: "a reset button for when you fall behind" },
  { id: "counter", label: "counterspells", want: 0, test: (t, cd) => DO.counter(t, cd) },
  { id: "protect", label: "protection", want: 3, test: t => /(has|have|gains?|gets?) (hexproof|shroud|indestructible|protection from)|can't be countered|phase out/.test(t),
    q: `(o:"gains hexproof" or o:"have hexproof" or o:"has hexproof" or o:"gains indestructible" or o:"phase out") (t:instant or t:equipment or t:artifact)`, why: "keeps your key pieces alive" },
  { id: "tutor", label: "tutors", want: 0, test: t => /search your library for (a|an|up to (one|two)) (card|creature|instant|sorcery|artifact|enchantment|planeswalker)/.test(t) && !/basic land/.test(t) },
];

/* ---------- themes: makers (give) and users (use), each side with searches for more ---------- */
const PAIR = (id, label, why, q, more) => ({ id, label, why, q, more });
const KEEP_Q = `(o:/exile [^.]*\\. (then )?return (it|that card|those cards|them|the exiled card) to the battlefield under your control/ or o:/exile [^.]*, then return (it|that card|those cards|them) to the battlefield under your control/) -o:"creature you own" -o:"exile ~."`;
const THEMES = [
  { id: "steal", label: "Steal their stuff", spec: 1.6, give: t => DO.steal(t) || DO.theirGy(t) || DO.theirCards(t), use: t => DO.notOwn(t) || DO.keep(t),
    gv: "takes opponents' creatures and cards", uv: "keeps the stolen creatures for good, buffs them or pays off for them", gl: "steal effects", ul: "ways to keep, buff or use what you steal",
    gq: [PAIR("rean", "Reanimate their creatures", "brings back the best creature from any graveyard, theirs included", `(o:"from all graveyards" or o:"from an opponent's graveyard" or o:"creature card from a graveyard onto the battlefield under your control")`),
         PAIR("steal", "Steal more", "another way to take an opponent's creature", `(o:"gain control of target creature" or o:"gain control of target artifact or creature")`),
         PAIR("play", "Play their cards", "you cast spells out of your opponents' decks", `(o:/(cast|play) [^.]*(you don't own|an opponent owns|opponents own)/ or o:"exile the top card of each opponent's library" or o:"exile the top card of target opponent's library")`)],
    uq: [PAIR("keep", "Keep what you steal", "exile a creature you control and return it under YOUR control: a borrowed creature becomes yours for good", KEEP_Q),
         PAIR("notown", "Buffs & payoffs for stolen cards", "rewards you for controlling things you don't own", `(o:"you control but don't own" or o:"you don't own" or o:"an opponent owns")`)] },
  { id: "crown", label: "The crown (monarch)", spec: 1.5, give: t => DO.crown(t), use: t => DO.crownUse(t),
    gv: "puts the crown on the table for an extra card each turn", uv: "punishes the table while you hold it, or makes attacking you to take it painful", gl: "monarch cards", ul: "monarch punishers and defenses",
    gq: [PAIR("crown", "Become the monarch", "more ways to get the crown back after someone takes it", `(o:"become the monarch" or o:"becomes the monarch")`)],
    uq: [PAIR("perk", "While you're the monarch", "extra value or pain for the table while you hold the crown", `(o:"you're the monarch" or o:"you are the monarch" or o:"is the monarch")`),
         PAIR("keep", "Make them pay to take it", "attacking you to steal the crown costs them", `(o:"can't attack you unless" or o:"creatures can't attack you" or o:"attacks you, its controller")`)] },
  { id: "etb", label: "Enter abilities + blink", spec: 1.2, give: (t, cd) => DO.etb(t, cd), use: t => DO.blink(t),
    gv: "has creatures with strong enter abilities", uv: "re-uses those abilities", gl: "creatures with enter abilities", ul: "blink effects",
    gq: [PAIR("etb", "Creatures worth blinking", "big enter abilities to re-use", `t:creature o:"when ~ enters" -o:"enters tapped"`)],
    uq: [PAIR("blink", "Blink", "re-uses the enter abilities of your {g} creatures", `((o:"exile target creature you control" or o:"exile another target creature you control" or o:"exile up to one target creature you control" or o:"exile target nontoken creature you control" or o:"exile any number of target creatures you control") o:return)`),
         PAIR("mult", "Double them", "every enter ability happens twice", `o:"triggers an additional time"`)] },
  { id: "rean", label: "Graveyard → reanimation", spec: 1.3, give: t => DO.fill(t), use: t => DO.rean(t),
    gv: "fills the graveyard", uv: "brings creatures back", gl: "ways to fill the graveyard", ul: "reanimation",
    gq: [PAIR("fill", "Fill the graveyard", "puts big creatures where your reanimation can reach them", `(o:mill or o:"discard" or o:surveil or o:entomb) (t:instant or t:sorcery or t:creature)`)],
    uq: [PAIR("rean", "Reanimation", "brings back what you dumped", `(o:"creature card from a graveyard onto the battlefield" or o:"creature card from your graveyard onto the battlefield" or o:"from all graveyards onto the battlefield")`)] },
  { id: "tok", label: "Tokens", spec: 1, give: t => DO.tok(t), use: t => DO.tokUse(t) || DO.outlet(t),
    gv: "makes tokens", uv: "turns them into damage or value", gl: "token makers", ul: "token payoffs",
    gq: [PAIR("make", "More tokens", "more bodies for your payoffs", `o:"create" o:"creature token" (o:"whenever" or o:"at the beginning")`)],
    uq: [PAIR("mult", "Token doublers", "doubles every token you make", `(o:"token would be created" or o:"tokens would be created" or (o:"twice that many" o:token))`),
         PAIR("finish", "Go-wide finishers", "turns a wide board into a lethal swing", `(o:"creatures you control get +" or o:"creatures you control gain") (t:instant or t:sorcery or t:enchantment)`)] },
  { id: "sac", label: "Sacrifice", spec: 1.1, give: t => DO.outlet(t), use: t => DO.dies(t),
    gv: "sacrifices creatures", uv: "gets paid when they die", gl: "sac outlets", ul: "death payoffs",
    gq: [PAIR("outlet", "Free sac outlets", "lets you sacrifice whenever you want", `(o:"sacrifice a creature:" or o:"sacrifice another creature:")`)],
    uq: [PAIR("drain", "Death payoffs", "each creature that dies drains or draws", `(o:"whenever another creature you control dies" or o:"whenever a creature you control dies" or o:"whenever you sacrifice")`)] },
  { id: "spell", label: "Instants & sorceries", spec: 0.8, give: (t, cd) => DO.spell(t, cd), use: t => DO.spellUse(t),
    gv: "casts a lot of instants and sorceries", uv: "gets paid for each one", gl: "instants and sorceries", ul: "spell payoffs and cost reducers",
    gq: [PAIR("big", "Big spells", "high-impact spells to cast cheap", `(t:instant or t:sorcery) mv>=6`)],
    uq: [PAIR("pay", "Spell payoffs", "triggers off your {g} instants and sorceries", `(o:"instant or sorcery spell" or o:magecraft) -t:land`),
         PAIR("cheap", "Cost reducers", "every spell costs less", `(o:"instant and sorcery spells you cast cost" or o:"instant spells you cast cost" or o:"sorcery spells you cast cost")`)] },
  { id: "counter", label: "Counterspells", spec: 1.4, give: (t, cd) => DO.counter(t, cd), use: t => DO.counterUse(t),
    gv: "holds up counterspells", uv: "rewards you for holding mana up", gl: "counterspells", ul: "counterspell payoffs",
    gq: [PAIR("more", "More counterspells", "another counterspell", `o:"counter target spell" t:instant`)],
    uq: [PAIR("pay", "Counterspell payoffs", "rewards you each time one of your {g} counterspells resolves", `(o:"spell or ability you control counters" or o:"whenever you counter" or (o:"counters a spell" o:"whenever"))`),
         PAIR("oppturn", "Opponent's-turn payoffs", "you're holding mana anyway: these reward using it on their turn", `(o:"during an opponent's turn" or o:"untap all lands you control")`)] },
  { id: "draw", label: "Card draw engine", spec: 1, give: t => DO.draw(t), use: t => DO.drawUse(t),
    gv: "draws lots of cards", uv: "gets paid for every card drawn", gl: "draw cards", ul: "draw payoffs",
    gq: [PAIR("more", "More draw", "more cards every turn", `o:"draw" (o:"whenever" or o:"each") -t:land`)],
    uq: [PAIR("pay", "Card-draw payoffs", "your {g} draw cards trigger these over and over", `(o:"whenever you draw" or o:"whenever a player draws" or o:"for each card you've drawn this turn")`),
         PAIR("hand", "No hand size limit", "keep everything you draw", `o:"no maximum hand size"`)] },
  { id: "altwin", label: "Win with an empty library", spec: 1.6, give: t => DO.empty(t) || DO.draw(t), use: t => DO.win(t), needUse: true,
    gv: "draws through the deck", uv: "wins the game once the library is gone", gl: "ways to empty your library", ul: "win-the-game cards",
    gq: [PAIR("empty", "Empty your library", "draws or exiles your library so {u1} wins", `(o:"draws x cards" or o:"draw x cards" or o:"exile your library" or o:"exile the top x cards of your library" or (o:"target player draws" o:"x"))`)],
    uq: [PAIR("win", "Backup wins", "a second way to win off an empty library", `o:"you win the game"`, true)] },
  { id: "p1", label: "+1/+1 counters", spec: 1.2, give: t => DO.p1(t), use: t => DO.p1Use(t),
    gv: "puts +1/+1 counters out", uv: "multiplies or pays off the counters", gl: "counter makers", ul: "counter payoffs",
    gq: [PAIR("make", "More counters", "more counters for your payoffs", `o:"+1/+1 counter" (o:"whenever" or o:"at the beginning")`)],
    uq: [PAIR("mult", "Counter doublers", "multiplies every counter", `((o:"+1/+1 counters" (o:"that many plus one" or o:"twice that many" or o:"double the number of")) or o:"additional +1/+1 counter")`),
         PAIR("pay", "Counter payoffs", "better for each counter on your creatures", `(o:"with a +1/+1 counter on it" or o:"for each +1/+1 counter" or o:proliferate)`)] },
  { id: "dt", label: "Deathtouch", spec: 1.6, give: t => DO.dt(t), use: t => DO.dtUse(t),
    gv: "has deathtouch creatures", uv: "turns deathtouch into removal", gl: "deathtouch creatures", ul: "fight, ping and first-strike cards",
    gq: [PAIR("more", "More deathtouch", "another deathtouch creature", `keyword:deathtouch t:creature`, true)],
    uq: [PAIR("fight", "Fight & bite", "your deathtouch creatures turn fights into removal", `(o:"fights target" or o:"fight target" or o:"deals damage equal to its power to")`),
         PAIR("ping", "Damage on demand", "with deathtouch, any damage kills", `(o:/: [^.]*deals (1|2|x) damage to (any target|target creature|each creature)/ or o:/sacrifice [^.]*: [^.]*deals \\d+ damage to (any target|target creature)/)`),
         PAIR("fs", "First strike", "deathtouch plus first strike wins every fight", `(o:"have first strike" or o:"gain first strike" or o:"have double strike") -t:creature`)] },
  { id: "poison", label: "Infect & poison", spec: 1.6, give: t => DO.poison(t), use: t => DO.poisonUse(t),
    gv: "deals poison counters", uv: "spreads them or gets them through", gl: "infect / toxic cards", ul: "proliferate and evasion",
    gq: [PAIR("more", "More poison", "another infect / toxic card", `(keyword:infect or keyword:toxic or o:"poison counter")`, true)],
    uq: [PAIR("prolif", "Proliferate", "adds a poison counter to everyone you've hit", `o:proliferate`),
         PAIR("push", "Pump & evasion", "gets infect creatures through", `(o:"can't be blocked" or o:"double strike") (t:instant or t:sorcery or t:equipment or t:aura)`)] },
  { id: "life", label: "Lifegain", spec: 1, give: t => DO.life(t), use: t => DO.lifeUse(t),
    gv: "gains life", uv: "turns lifegain into damage or cards", gl: "lifegain cards", ul: "lifegain payoffs",
    gq: [PAIR("more", "Repeatable lifegain", "lifegain every turn", `o:"gain" o:"life" (o:"whenever" or o:"at the beginning") t:creature`)],
    uq: [PAIR("pay", "Lifegain payoffs", "triggers off every life gained", `(o:"whenever you gain life" or o:"if you would gain life")`)] },
  { id: "art", label: "Artifacts", spec: 0.9, give: (t, cd) => DO.art(t, cd), use: t => DO.artUse(t),
    gv: "plays lots of artifacts", uv: "gets paid for them", gl: "artifacts", ul: "artifact payoffs",
    gq: [PAIR("more", "Artifact makers", "more artifacts for your payoffs", `o:"create" (o:treasure or o:clue or o:food) (o:"whenever" or o:"at the beginning")`)],
    uq: [PAIR("pay", "Artifact payoffs", "rewards your artifacts", `(o:"artifacts you control" or o:"whenever an artifact" or o:"for each artifact" or o:improvise or o:metalcraft)`)] },
  { id: "ench", label: "Enchantments", spec: 0.9, give: (t, cd) => DO.ench(t, cd), use: t => DO.enchUse(t),
    gv: "plays lots of enchantments", uv: "gets paid for them", gl: "enchantments", ul: "enchantment payoffs",
    gq: [PAIR("more", "Value enchantments", "enchantments that pull their weight", `t:enchantment (o:"draw" or o:"whenever")`)],
    uq: [PAIR("pay", "Enchantment payoffs", "rewards each enchantment", `(o:constellation or o:"enchantments you control" or o:"whenever you cast an enchantment")`)] },
  { id: "land", label: "Landfall", spec: 1.1, give: t => DO.land(t), use: t => DO.landUse(t),
    gv: "puts extra lands out", uv: "triggers off each land", gl: "extra land drops", ul: "landfall payoffs",
    gq: [PAIR("en", "Extra land drops", "more landfall each turn", `(o:"play an additional land" or o:"put a land card from your hand onto the battlefield")`)],
    uq: [PAIR("pay", "Landfall payoffs", "triggers off each land", `(o:landfall or o:"whenever a land enters")`)] },
  { id: "ring", label: "The Ring tempts you", spec: 1.3, give: t => t.replace(/whenever the ring tempts you/g, "").includes("the ring tempts you"), use: t => /whenever the ring tempts you|ring-bearer(?!s)/.test(t),
    gv: "has the Ring tempt you", uv: "gets paid each time", gl: "cards that tempt you", ul: "Ring payoffs",
    gq: [PAIR("more", "More temptation", "each one sets off your {u} Ring payoffs", `o:"the ring tempts you" -o:"whenever the ring tempts you"`, true)],
    uq: [PAIR("pay", "Ring payoffs", "does something every time the Ring tempts you", `(o:"whenever the ring tempts you" or o:"your ring-bearer")`)] },
  { id: "eq", label: "Equipment & Auras", spec: 1, give: (t, cd) => DO.eq(t, cd), use: t => DO.eqUse(t),
    gv: "suits up its creatures", uv: "pays off equipment and auras", gl: "equipment and auras", ul: "equipment payoffs",
    gq: [PAIR("more", "Strong equipment", "equipment worth the slot", `t:equipment o:"equipped creature"`)],
    uq: [PAIR("pay", "Equipment & aura payoffs", "rewards your equipment and auras", `(o:"equipped creature you control" or o:"for each aura" or o:"for each equipment" or o:"whenever an aura" or o:"equipment you control")`)] },
];

const THEME_BY = Object.fromEntries(THEMES.map(t => [t.id, t]));

/** A card's rules text, lowercase, with its own name (and the short name before the comma) turned into "this". */
function cardT(cd) {
  const rx = s => s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), nm = cd.name || "";
  let t = (cd.oracleText || "").toLowerCase().replace(new RegExp(rx(nm), "g"), "this");
  const short = nm.split(",")[0]; if (short && short !== nm) t = t.replace(new RegExp(rx(short), "g"), "this");
  return t.replace(/\bthis (creature|artifact|enchantment|aura|equipment|vehicle|land|planeswalker|permanent|card|spell|saga|battle|siege|class|case|room|token)\b/g, "this");
}

/** Read the deck. Every card in the 99 is checked against every theme, both sides; the commander is tracked apart. */
function deckRead(cs) {
  const rows = [];
  for (const c of cs) { if (c.board !== "main" && c.board !== "commander") continue;
    const cd = DV.cards?.get(c.card_id); if (!cd || isBasic(c)) continue; rows.push({ c, cd, t: cardT(cd), cmd: c.board === "commander" }); }
  const cmdRows = rows.filter(r => r.cmd), main = rows.filter(r => !r.cmd && !isType(r.cd, /Land/)), lands = rows.filter(r => !r.cmd && isType(r.cd, /Land/));
  const pop = r => r.cd.edhrecRank ?? 99999;
  const copies = new Map(); for (const r of rows) copies.set(r.c.name, (copies.get(r.c.name) || 0) + (r.c.qty || 1));
  const themes = [], R = { rows, cmdRows, main, lands, themes, copies, goals: goalsOf(cs[0]?.deck_id) };
  // a nonland card run many times over (9 Nazgûl, 25 Rat Colony) is what the deck is about: what it wants and what it does lead
  const many = gUniq(main).filter(r => copies.get(r.c.name) >= (cmdRows.length ? 3 : 5)).sort((a, b) => copies.get(b.c.name) - copies.get(a.c.name))[0];
  if (many) R.focus = { name: many.c.name, row: many, ...cardReads(many, R) };
  const add = th => {
    const e = themeStat(R, th), focus = R.focus?.ids.includes(th.id);
    if (th.needUse && !e.u.length && !e.cu) return;
    if (gUniq(e.g.concat(e.u)).length < 4 && !(e.cg || e.cu || focus)) return;
    themes.push({ ...e, score: th.spec * Math.sqrt(Math.max(e.ge, 0.5) * (e.ue + 0.5)) * (e.cg || e.cu ? 1.25 : 1) * (focus ? 1.5 : 1) });
  };
  for (const th of THEMES) add(th);
  // a creature type the deck is built around (class types like Human need far more)
  const types = new Map();
  for (const r of main) if (isType(r.cd, /Creature|Kindred|Tribal/)) for (const ty of ((r.cd.typeLine || "").split(" // ")[0].split(" — ")[1] || "").split(" ").filter(Boolean)) types.set(ty, (types.get(ty) || 0) + (cmdRows.length ? r.c.qty || 1 : 1));
  const COMMON = /^(Human|Wizard|Soldier|Warrior|Cleric|Rogue|Shaman|Knight|Advisor|Noble|Peasant|Scout|Artificer|Citizen)$/;
  const [ty, tn] = [...types.entries()].sort((a, b) => b[1] - a[1])[0] || [], typal = new Set((R.focus?.ids || []).filter(id => id.startsWith("type:")).map(id => id.slice(5)));
  if (ty && tn >= (COMMON.test(ty) ? 16 : 8)) typal.add(ty);
  for (const x of typal) add(typalTheme(x));
  themes.sort((a, b) => b.score - a.score);
  const roles = {}; for (const ro of ROLES) roles[ro.id] = main.concat(ro.id === "ramp" ? [] : lands).filter(r => ro.test(r.t, r.cd)).sort((a, b) => pop(a) - pop(b));
  const creatures = main.filter(r => isType(r.cd, /Creature/));
  const evasive = creatures.filter(r => /\b(flying|trample|menace|can't be blocked|shadow|horsemanship)\b/.test(r.t)).sort((a, b) => (+b.cd.power || 0) - (+a.cd.power || 0));
  const avg = main.length ? main.reduce((s, r) => s + (r.cd.manaValue || 0), 0) / main.length : 0;
  return Object.assign(R, { roles, creatures, evasive, avg, wins: main.filter(r => DO.win(r.t)).concat(cmdRows.filter(r => DO.win(r.t))) });
}

/** How the deck plays, in short lines: early turns, the engine, how it wins, without the commander, gaps. */
function deckPlan(R, P) {
  const pick = [...P.main, ...P.sub];
  const short = r => r.c.name.split(" // ")[0].split(",")[0];
  const nm = rs => gUniq(rs).slice(0, 3).map(r => R.copies.get(r.c.name) > 1 ? `${R.copies.get(r.c.name)} ${short(r)}` : short(r)).join(", ");
  const cmd = R.cmdRows.map(short).join(" & ");
  const lines = [], ramp = R.roles.ramp, inter = R.roles.removal.length + R.roles.counter.length;
  lines.push({ k: "Early", v: `${ramp.length} ramp pieces${ramp.length ? ` (${nm(ramp)})` : ""}, average mana value ${R.avg.toFixed(1)}. ${inter} pieces of interaction (${R.roles.removal.length} removal, ${R.roles.counter.length} counterspells, ${R.roles.wipe.length} wipes).` });
  const F = R.focus, cardOf = P.main.concat(P.sub).find(e => e.th.card)?.th;
  if (F || cardOf) { const n = cardOf ? cardOf.card : F.name, k = cardOf ? cardOf.reads : cardTheme(F.row, R).reads, c = R.copies.get(n);
    lines.push({ k: "Built around", v: `${c > 1 ? `${c} copies of ` : ""}${n}.${k.wants.length ? ` It wants ${k.wants.join(" and ")}.` : ""}${k.makes.length ? ` It works with ${k.makes.join(", ")}.` : ""}` }); }
  for (const [i, th] of pick.entries()) {
    const T = th.th;
    const uOnly = th.u.filter(r => !th.g.includes(r)), lead = th.u.find(r => r.c.name === R.focus?.name), uShow = lead ? [lead, ...uOnly.filter(r => r.c.name !== lead.c.name)] : uOnly.length ? uOnly : th.u, top3 = gUniq(uShow).slice(0, 3).map(r => r.c.name), gShow = th.g.filter(r => !top3.includes(r.c.name));
    const pieces = `${T.gv}${gShow.length ? ` (${nm(gShow)})` : ""}, then ${T.uv}${uShow.length ? ` (${nm(uShow)})` : " — nothing in the 99 does that yet"}`;
    const gk = gShow[0];
    const key = gk && uShow[0] ? ` Key link: ${short(uShow[0])} + ${short(gk)}.` : "";
    lines.push({ k: i >= P.main.length ? `Sub theme (${T.label})` : P.main.length > 1 ? `Main theme (${T.label})` : "Engine", v: `It ${pieces}.${key}` });
  }
  const top = pick[0];
  if (cmd && top) {
    const helps = top.cg || top.cu, solid = top.n >= 8;
    lines.push({ k: `Without ${cmd}`, v: solid ? `The engine runs on ${top.n} cards in the 99${helps ? `. ${cmd} adds to it, but the deck still does its thing if ${cmd} is dead` : ""}.`
      : `Only ${top.n} cards in the 99 do this${helps ? `, so it leans on ${cmd}` : ""}. More pieces below make it work without the commander.` });
  }
  const wins = [];
  if (R.wins.length) wins.push(`${nm(R.wins)} (win-the-game cards)`);
  if (pick.some(p => p.th.id === "steal")) wins.push("beating down with the opponents' own creatures");
  if (pick.some(p => p.th.id === "tok")) wins.push("a wide board of tokens and a pump effect");
  if (R.evasive.length) wins.push(`combat with ${R.evasive.length} evasive creatures (${nm(R.evasive)})`);
  lines.push({ k: "Wins by", v: wins.length ? wins.join("; ") + "." : `combat with ${R.creatures.length} creatures. No clear finisher: consider adding one.` });
  const gaps = ROLES.filter(ro => ro.want && R.roles[ro.id].length < ro.want * 0.75 && !(ro.id === "removal" && R.roles.counter.length >= 8));
  lines.push({ k: "Gaps", v: gaps.length ? gaps.map(ro => `${ro.label} (${R.roles[ro.id].length}, want ~${ro.want})`).join(", ") : "None obvious: ramp, draw, removal and wipes all look fine." });
  return { lines, gaps };
}

const SYN = { mode: null, deck: null, sig: "", busy: false, groups: null, read: null, plan: null, budget: 0, err: "", open: {} };
const BUDGETS = [[0, "Any price"], [10, "Under $10"], [3, "Under $3"], [1, "Under $1"], [0.25, "Under 25¢"]];
function synSig(d, cs) { return d.id + "|" + cs.filter(c => c.board === "main" || c.board === "commander").map(c => c.name).sort().join(",") + "|" + goalKey(d.id) + "|" + SYN.budget; }

async function synRun(d, cs) {
  const sig = synSig(d, cs); if (SYN.busy || (SYN.sig === sig && SYN.groups)) return;
  SYN.busy = true; SYN.err = ""; SYN.sig = sig; SYN.deck = d.id;
  try {
    const R = deckRead(cs); SYN.read = R;
    const P = goalPicks(R), on = [...P.main, ...P.sub], G = R.goals;
    const plan = deckPlan(R, P); SYN.plan = plan;
    const have = new Set([...cs.map(c => c.name), ...(G.skip || [])]), poisonDeck = on.some(t => t.th.id === "poison");
    const ci = deckIdent(d.id), base = `${ci == null ? "" : `id<=${(ci || "c").toLowerCase()}`} ${deckFmt() ? `f:${deckFmt()}` : ""} game:paper -t:basic -is:digital ${NO_GIMMICK_Q} ${goalBase(d.id)} ${SYN.budget ? `usd<=${SYN.budget} prefer:usd-low` : "prefer:default"}`;
    const cp = commanderPlan(cs);
    const groups = [], seen = new Set(), pool = new Map();
    const fitOf = c => { if (!pool.has(c.name)) pool.set(c.name, { c, ...goalFit(P, cardT(c), c) }); return pool.get(c.name); };
    const search = async (sec, p, why) => {
      const r = await ftSearch(p.q, base);
      // rank: works with more of the chosen themes first, then how much it's played (the very top staples a bit lower)
      const cards = (r?.cards || []).filter(c => !have.has(c.name) && (poisonDeck || !POISON_RE.test((c.oracleText || "").toLowerCase())))
        .map((c, k) => ({ c, k: k + (k < 15 && !p.more ? 6 : 0) - fitOf(c).s * 14 })).sort((a, b) => a.k - b.k).map(x => x.c);
      if (cards.length) groups.push({ sec, p, why, cards });
    };
    // with several themes each one gets fewer searches, so the page stays quick (Scryfall takes about two a second)
    const cap = on.length <= 2 ? 9 : 3;
    for (const [i, th] of on.entries()) {
      const T = th.th, isMain = i < P.main.length, sec = { id: T.id, kind: isMain ? "Main theme" : "Sub theme", label: T.label, n: th.n, sub: `${th.gn} ${T.gl} · ${th.un} ${T.ul}${th.cg || th.cu ? " · your commander helps" : ""}` };
      // the weak side first: lots of makers but few users → users; and the other way round
      const usersWeak = th.un < th.gn * 0.5, makersWeak = th.gn < th.un;
      const sides = makersWeak ? [["g", T.gq], ["u", T.uq]] : [["u", T.uq], ["g", T.gq]];
      const fill = s => s.replace("{g}", th.gn).replace("{u}", th.un || "").replace("  ", " ").replace("{u1}", (th.u[0] || R.wins[0])?.c.name.split(",")[0] || "your win card");
      const qs = sides.flatMap(([side, ps]) => ps.map(p => ({ ...p, weak: side === "u" ? usersWeak : makersWeak })));
      const other = qs.find((p, k) => k >= cap - 1 && sides[1][1].some(x => x.id === p.id && x.q === p.q));       // always look at both sides
      for (const p of qs.length > cap && other ? [...qs.slice(0, cap - 1), other] : qs.slice(0, cap)) await search(sec, p, fill(p.why));
      if (cp) for (const p of cp.pairs.filter(p => p.theme === T.id)) await search(sec, p, p.why);   // the commander's own extras for this theme
    }
    const fixes = (G.fix || []).filter(k => FIXES[k]?.q);
    for (const k of fixes) await search({ kind: "You asked for", label: "what to work on", n: 0, sub: "cards that also fit your themes come first" }, { id: "fix-" + k, label: FIXES[k].label, q: FIXES[k].q() }, FIXES[k].why);
    if (cp) { const extra = cp.pairs.filter(p => !on.some(t => t.th.id === p.theme) && !P.off.has(p.theme));
      if (extra.length) { const sec = { kind: "With your commander", label: cp.who, n: 0, sub: "only matters while your commander is out" }; for (const p of extra.slice(0, 3)) await search(sec, p, p.why); } }
    for (const ro of plan.gaps) if (ro.q && !fixes.includes(ro.id)) await search({ kind: "Gaps", label: "Fill the gaps", n: 0, sub: "every deck needs these to function" }, { id: "gap-" + ro.id, label: `More ${ro.label}`, q: ro.q }, `you have ${R.roles[ro.id].length} ${ro.label}; most decks want ~${ro.want}: ${ro.why}`);
    // cards that work with two or more of the picked themes, from everything found above
    if (on.length > 1) {
      const both = [...pool.values()].filter(x => x.hits.length > 1).sort((a, b) => b.s * 4 - Math.log10((b.c.edhrecRank ?? 30000) + 10) - (a.s * 4 - Math.log10((a.c.edhrecRank ?? 30000) + 10))).slice(0, 12);
      if (both.length) groups.unshift({ sec: { kind: "Best fits", label: "more than one of your themes", n: 0, sub: "each card works with at least two of the themes you picked" }, p: { id: "both", label: "Do both jobs" }, why: "the cards that tie the deck together", cards: both.map(x => x.c), hits: true });
    }
    for (const g of groups) { g.cards = g.cards.filter(c => !seen.has(c.name)).slice(0, 12); g.cards.forEach(c => seen.add(c.name)); }
    for (let k = groups.length - 1; k >= 0; k--) if (!groups[k].cards.length) groups.splice(k, 1);
    SYN.fits = pool;
    SYN.groups = groups;
  } catch (e) { SYN.err = e.message || String(e); SYN.groups = []; }
  finally { SYN.busy = false; if (route.v === "deck" && DV.tab === "suggest") redrawBehind(); }
}

function deckSuggestTab(d, cs) {
  if (cs.some(c => !DV.cards?.get(c.card_id))) return `<div class="empty"><span class="spinner"></span></div>`;
  if (SYN.deck !== d.id) { SYN.groups = null; SYN.sig = ""; SYN.open = {}; SYN.plan = null; SYN.read = null; if (SYN.deck || SYN.mode !== "own") SYN.mode = null; SYN.deck = d.id; }
  // Rough draft for a deck still being built, Fine tune once it's close to full; either is one tap away
  if (typeof cpEnsure === "function") cpEnsure(d, cs);
  const CPv = typeof comboPlan === "function" ? comboPlan(d, cs) : null;
  if (!SYN.mode) SYN.mode = CPv?.verdict === "cedh" ? "fine" : cs.filter(c => c.board === "main" || c.board === "commander").reduce((t, c) => t + (c.qty || 1), 0) < 80 ? "rough" : "fine";
  const bar = `<div class="seg" style="display:flex;gap:6px;margin-bottom:10px">${[["rough", "Rough draft"], ["fine", "Fine tune"], ["swap", "Swaps"], ["own", "Stand\u2011ins"]].map(([m, l]) => `<button class="chip ${SYN.mode === m ? "on" : ""}" style="flex:1;justify-content:center" onclick="SYN.mode='${m}';${m === "fine" ? "FT.theme=null;FT.cands=null;" : ""}redraw()">${l}</button>`).join("")}</div>`;
  if (SYN.mode === "fine") return bar + ftTab(d, cs);
  if (SYN.mode === "swap") return bar + swTab(d, cs);
  if (SYN.mode === "own") return bar + siTab(d, cs);
  return bar + synRough(d, cs);
}
function synRough(d, cs) {
  synRun(d, cs);
  const R = deckRead(cs), head = goalCard(d, R, budgetChips("SYN.groups=null;"));
  const planHtml = SYN.plan && !SYN.busy ? `<div class="card-s" style="margin-top:10px"><div class="t" style="text-align:left">How it plays</div><div class="divs">${SYN.plan.lines.map(l => `<div style="padding:7px 0"><b>${esc(l.k)}:</b> <span class="small">${esc(l.v)}</span></div>`).join("")}</div></div>` : "";
  const CPh = typeof cpCard === "function" ? cpCard(d, cs) : "", CPx = typeof comboPlan === "function" ? comboPlan(d, cs) : null;
  const cedhNote = CPx?.verdict === "cedh" ? `<div class="muted small" style="margin-top:8px">This deck wins with its combo, so the themes below are side notes. Fine tune has the combo suggestions.</div>` : "";
  if (SYN.busy || SYN.groups == null) return CPh + head + `<div class="empty"><span class="spinner"></span> Reading every card and how they work together…</div>`;
  if (SYN.err) return CPh + head + `<div class="empty">Couldn't search right now: ${esc(SYN.err)}</div>`;
  if (!SYN.groups.length) return CPh + head + planHtml + (R.themes.length ? `<div class="empty">Nothing found${SYN.budget ? " in that budget" : ""}.</div>` : "");
  DV.res = SYN.groups.flatMap(g => g.cards);
  const COLORS = ["teal", "gold", "blue", "red", "gray"];
  let lastSec = null, ci = -1;
  return CPh + head + cedhNote + planHtml + SYN.groups.map(g => {
    const sk = g.sec.kind + g.sec.label, key = sk + ":" + g.p.id, open = SYN.open[key], shown = open ? g.cards : g.cards.slice(0, 4);
    const secHead = sk !== lastSec ? (lastSec = sk, ci++, `<div class="bsec ${COLORS[ci % COLORS.length]}" style="margin-top:22px">${esc(g.sec.kind)}: ${esc(g.sec.label)}${g.sec.n ? ` <span class="bn">${g.sec.n}</span>` : ""}<div class="bsub">${esc(g.sec.sub)}</div>${g.sec.id ? `<button class="btn text small" style="padding:2px 0" onclick="ftOpen(${esc(JSON.stringify(g.sec.id))})">Fine tune this theme →</button>` : ""}</div>`) : "";
    return secHead + `<div class="hd" style="margin:10px 0 2px">${esc(g.p.label)}${g.p.weak ? ` <small class="muted">· needs more</small>` : ""}</div><div class="muted small" style="margin-bottom:4px">${esc(g.why)}</div>`
      + shown.map(c => `<div class="dline" onclick="resView('${c.id}')">${resArt(c, sugIllegal(c, d))}
          <div class="info"><div class="n">${esc(c.name)}</div><div style="margin-top:4px">${mana(c.manaCost)}</div>${resPrint(c)}<div class="muted small" style="margin-top:4px">${esc((c.typeLine || "").split(" // ")[0])}</div>${g.hits ? `<div class="small" style="margin-top:4px"><b>Fits:</b> ${esc((SYN.fits?.get(c.name)?.hits || []).join(" · "))}</div>` : ""}${sugLegalNote(c, d)}</div>
          <div class="qc">${resCtl(c, d.id)}</div></div>`).join("")
      + (g.cards.length > 4 ? `<button class="btn text small" onclick="SYN.open[${JSON.stringify(key).replace(/"/g, "&quot;")}]=${!open};redraw()">${open ? "Show fewer" : `Show ${g.cards.length - 4} more`}</button>` : "");
  }).join("");
}
/** Extras that only matter while the commander is out, read from its rules text (works for any commander). Each names
    the theme it belongs to, so it shows under that theme when the deck has it. */
function commanderPlan(cs) {
  const cmds = cs.filter(c => c.board === "commander").map(c => DV.cards?.get(c.card_id)).filter(Boolean);
  if (!cmds.length) return null;
  const pairs = [];
  for (const cd of cmds) {
    const nm = cd.name.split(",")[0], t = cardT(cd);
    if (/(when|whenever) this enters/.test(t)) pairs.push({ id: "cblink", theme: "etb", label: `Blink ${nm}`, why: `re-triggers ${nm}'s enter ability`,
      q: `((o:"exile target creature you control" or o:"exile another target creature you control" or o:"exile up to one target creature you control" or o:"exile target nontoken creature you control") o:return)` });
    if (/whenever this (enters or )?attacks/.test(t)) pairs.push({ id: "attack", theme: "none", label: `More attacks for ${nm}`, why: `more triggers each time ${nm} attacks`,
      q: `(o:"additional combat phase" or o:"target creature can't be blocked")` });
    const ctr = t.match(/put (a|an|one|two|\w+) ([a-z]+) counters? on/);
    // proliferate only helps when the commander counts the counters themselves, not permanents that have one (Eluge)
    const scales = ctr && new RegExp(`for each ${ctr[2]} counter|number of ${ctr[2]} counters|${ctr[2]} counters on (it|this)|remove (a|x|\\w+) ${ctr[2]} counters?`).test(t);
    if (ctr && ctr[2] !== "+1/+1" && scales) pairs.push({ id: "prolif", theme: "none", label: "Proliferate", why: `adds more ${ctr[2]} counters on top of ${nm}'s`, q: "o:proliferate" });
    const cheap = t.match(/(instant or sorcery|instant|sorcery|creature|artifact|enchantment|noncreature|historic)( spells?)?[^.]*costs? [^.]*less/);
    if (cheap) { const ty = cheap[1], tq = ty === "instant or sorcery" ? "(t:instant or t:sorcery)" : ty === "noncreature" ? "-t:creature -t:land" : ty === "historic" ? "(t:legendary or t:artifact or t:saga)" : `t:${ty}`;
      pairs.push({ id: "cbig", theme: /instant|sorcery/.test(ty) ? "spell" : "none", label: `Big spells ${nm} makes cheap`, why: `${nm} knocks the cost down: these become cheap or free`, q: `${tq} mv>=6` }); }
    const land = t.match(/\b(island|forest|swamp|mountain|plains)s you control|it's an? (island|forest|swamp|mountain|plains)/);
    if (land) { const L = (land[1] || land[2]); pairs.push({ id: "cland", theme: "none", label: `More ${L[0].toUpperCase() + L.slice(1)}s`, why: `${nm} counts ${L}s`,
      q: `(o:"is an ${L}" or o:"becomes an ${L}" or o:"are ${L}s" or o:"${L}s you control")` }); }
    if (/(an|each|target) opponent becomes the monarch/.test(t)) pairs.push({ id: "ccrown", theme: "crown", label: "Hand them the crown", why: `each time an opponent becomes the monarch, ${nm} triggers: put the crown in play so they have to take it`, q: `o:"becomes the monarch"` });
  }
  if (!pairs.length) return null;
  return { who: cmds.map(c => c.name.split(",")[0]).join(" & "), pairs };
}

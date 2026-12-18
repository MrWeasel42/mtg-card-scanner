/* Synergy suggestions v2: read the deck's actual cards, find the specific mechanics they use, and suggest cards that
   INTERACT with those mechanics, grouped by why they fit:
     deathtouch creatures   → fight/bite spells (removal), damage on demand (pingers, sacrifice-for-damage),
                              first strike, deathtouch granters, more deathtouch creatures
     lots of counterspells  → counterspell payoffs (Baral, Chief of Compliance…), opponent's-turn payoffs, untap
                              effects, more counterspells
     infect / poison, pingers, -1/-1 counters, flash, a creature type, +1/+1 counters, tokens, sacrifice, lifegain,
     graveyard, artifacts, enchantments, landfall, ETBs, equipment…
   Specific mechanics outrank broad ones: a deck that's mostly counterspells gets counterspell payoffs, not generic
   "cast an instant" payoffs. The commander's own mechanics count triple. Budget mode caps the price and shows the
   cheapest printings. Our own logic on top of Scryfall search, not EDHREC's lists. */
"use strict";

IC.bulb = "M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9v1zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7z";

const isType = (cd, re) => re.test((cd.typeLine || "").split(" // ")[0]);
/** Mechanics. detect(t, cd): does this deck card use it (t = rules text, lowercase, own name → "this").
    spec: how specific it is (specific mechanics outrank broad themes). pairs: what to look for, and why it fits. */
const SIGNALS = [
  { id: "deathtouch", label: "Deathtouch", spec: 1.6, min: 4,
    detect: t => /(^|\n|, |\. )deathtouch\b|(has|have|gains?) deathtouch/.test(t),
    pairs: [
      { id: "fight", label: "Fight & bite", why: "your {n} deathtouch creatures turn fights into removal", q: '(o:"fights target" or o:"fight target" or o:"fights another target" or o:"deals damage equal to its power to")' },
      { id: "ping", label: "Damage on demand", why: "with deathtouch, any damage kills: removal on a stick", q: '(o:/: [^.]*deals (1|2|x) damage to (any target|target creature|each creature)/ or o:/sacrifice [^.]*: [^.]*deals \\d+ damage to (any target|target creature)/)' },
      { id: "grant", label: "Give deathtouch", why: "gives your pingers and big hitters deathtouch", q: '(o:"have deathtouch" or o:"has deathtouch" or o:"gains deathtouch" or o:"gain deathtouch")' },
      { id: "fs", label: "First strike", why: "deathtouch plus first strike wins every combat", q: '(o:"have first strike" or o:"gain first strike" or o:"has first strike" or o:"have double strike" or o:"gains double strike") -t:creature' },
      { id: "more", label: "More deathtouch", why: "another deathtouch creature", q: "keyword:deathtouch t:creature", more: true },
    ] },
  { id: "poison", label: "Infect & poison", spec: 1.6, min: 4,
    detect: t => /\binfect\b|toxic \d|poison counters?/.test(t),
    pairs: [
      { id: "prolif", label: "Proliferate", why: "adds a poison counter to everyone you've hit", q: "o:proliferate" },
      { id: "push", label: "Pump & evasion", why: "gets your {n} infect/toxic creatures through, or hits harder", q: '(o:"can\'t be blocked" or o:"double strike" or o:"gets +3/+3" or o:"gets +2/+2 until end of turn") (t:instant or t:sorcery or t:equipment or t:aura)' },
      { id: "more", label: "More poison", why: "another infect / toxic card", q: '(keyword:infect or keyword:toxic or o:"poison counter")', more: true },
    ] },
  { id: "counter", label: "Counterspells", spec: 1.7, min: 6,
    detect: (t, cd) => /counter target (spell|noncreature spell|creature spell|instant|sorcery|artifact|enchantment|activated|triggered|ability|spell, activated)/.test(t) && isType(cd, /Instant|Sorcery|Creature|Enchantment|Artifact/),
    pairs: [
      { id: "payoff", label: "Counterspell payoffs", why: "rewards you each time one of your {n} counterspells resolves", q: '(o:"spell or ability you control counters" or o:"whenever you counter" or o:"whenever a spell or ability you control counters" or (o:"counters a spell" o:"whenever"))' },
      { id: "oppturn", label: "Opponent's-turn payoffs", why: "you're holding mana up anyway: these reward casting on their turn", q: '(o:"during an opponent\'s turn" or o:"as though it had flash" or o:"as though they had flash" or o:"each opponent\'s turn")' },
      { id: "untap", label: "Untap your lands", why: "more mana to hold counterspells up", q: '(o:"untap all lands you control" or o:"during each other player\'s untap step" or (o:"untap up to" o:"lands"))' },
      { id: "more", label: "More counterspells", why: "another counterspell", q: 'o:"counter target spell" t:instant', more: true },
    ] },
  { id: "flash", label: "Flash", spec: 1.3, min: 6,
    detect: (t, cd) => /(^|\n|, )flash\b/.test(t) && !isType(cd, /Instant/),
    pairs: [
      { id: "oppturn", label: "Opponent's-turn payoffs", why: "pays off your {n} flash cards cast on their turn", q: '(o:"during an opponent\'s turn" or o:"cast your first spell during each opponent")' },
      { id: "grant", label: "Flash for everything", why: "lets the rest of your deck play at instant speed", q: '(o:"as though they had flash" or o:"as though it had flash")' },
    ] },
  { id: "ping", label: "Pingers & burn", spec: 1.3, min: 4,
    detect: t => /\{t\}[^.]*: [^.]*deals (1|2|x) damage to (any target|target creature|each)/.test(t),
    pairs: [
      { id: "grant", label: "Give deathtouch", why: "your {n} pingers kill any creature with deathtouch", q: '(o:"have deathtouch" or o:"has deathtouch" or o:"gains deathtouch")' },
      { id: "dbl", label: "More damage", why: "makes every ping hit harder", q: '(o:"deals that much damage plus" or o:"it deals double that damage" or o:"deals damage plus 1")' },
      { id: "untap", label: "Untap them", why: "untaps your pingers for another shot", q: '(o:"untap target creature" or o:"untap all creatures you control" or o:"untap another target")' },
    ] },
  { id: "m1", label: "-1/-1 counters", spec: 1.4, min: 4,
    detect: t => /-1\/-1 counters?/.test(t),
    pairs: [
      { id: "pay", label: "-1/-1 payoffs", why: "triggers off your {n} -1/-1 counter cards", q: '((o:"-1/-1 counter" (o:"whenever" or o:"for each")) or o:"if one or more -1/-1 counters would be put")' },
      { id: "prolif", label: "Proliferate", why: "spreads more -1/-1 counters", q: "o:proliferate" },
    ] },
  { id: "p1", label: "+1/+1 counters", spec: 1.2, min: 5,
    detect: t => /(put|puts|with|enters with) (a|an|one|two|three|x|that many|\w+) \+1\/\+1 counters?|\+1\/\+1 counters? on (it|each|target)|\b(adapt|evolve|outlast|bolster|modular|graft|riot|mentor|training|backup)\b/.test(t),
    pairs: [
      { id: "mult", label: "Counter doublers", why: "multiplies every +1/+1 counter your {n} cards put out", q: '(o:"that many plus one" or o:"twice that many" or (o:"+1/+1 counter" o:"additional"))' },
      { id: "pay", label: "+1/+1 payoffs", why: "gets better for each counter on your creatures", q: '(o:"with a +1/+1 counter on it" or o:"for each +1/+1 counter" or o:"with one or more +1/+1 counters" or o:"has a +1/+1 counter on it" or o:proliferate)' },
      { id: "move", label: "Move & remove counters", why: "turns your counters into value", q: '(o:"remove a +1/+1 counter" or o:"move a +1/+1 counter" or o:"move all +1/+1 counters")' },
    ] },
  { id: "tok", label: "Tokens", spec: 1, min: 6,
    detect: t => /create[^.]*tokens?|populate|amass|fabricate|incubate/.test(t),
    pairs: [
      { id: "mult", label: "Token doublers", why: "doubles the tokens from your {n} token makers", q: '(o:"token would be created" or o:"tokens would be created" or (o:"twice that many" o:token))' },
      { id: "pay", label: "Token payoffs", why: "pays off going wide", q: '(o:"tokens you control" or o:"whenever a creature token" or o:"whenever one or more tokens" or o:"for each creature token")' },
      { id: "finish", label: "Go-wide finishers", why: "turns your tokens into a lethal swing", q: '(o:"creatures you control get +" or o:"creatures you control gain" or o:"creatures you control can\'t be blocked") (t:instant or t:sorcery or t:enchantment or t:creature or t:artifact)' },
    ] },
  { id: "sac", label: "Sacrifice", spec: 1.1, min: 5,
    detect: t => /sacrifice (a|an|another|any number of|x) (other )?(creature|permanent|artifact|token|nonland permanent)s?/.test(t) || /whenever (a|another) (other )?creature (you control )?dies/.test(t),
    pairs: [
      { id: "drain", label: "Death triggers", why: "turns each sacrifice into damage or cards", q: '(o:"whenever another creature you control dies" or o:"whenever a creature you control dies" or o:"whenever you sacrifice")' },
      { id: "outlet", label: "Free sac outlets", why: "a free outlet for your {n} sacrifice cards", q: '(o:"sacrifice a creature:" or o:"sacrifice another creature:") t:creature' },
      { id: "fodder", label: "Fodder that comes back", why: "creatures that return or leave bodies behind", q: '(o:"when this creature dies" or o:"dies, create" or o:"return this card from your graveyard")' },
    ] },
  { id: "life", label: "Lifegain", spec: 1.1, min: 6,
    detect: t => /you gain (\d+|x|that much) life|\blifelink\b|extort/.test(t),
    pairs: [
      { id: "pay", label: "Lifegain payoffs", why: "triggers off your {n} lifegain cards", q: '(o:"whenever you gain life" or o:"if you would gain life" or o:"life you gained this turn")' },
    ] },
  { id: "gy", label: "Graveyard", spec: 1, min: 6,
    detect: t => /mills? (\d+|x|that many|a|two|three)|surveil|dredge|from your graveyard (to|onto) the battlefield|flashback|\bescape\b|\bdelve\b/.test(t),
    pairs: [
      { id: "pay", label: "Graveyard payoffs", why: "uses the cards your deck puts in the graveyard", q: '(o:"from your graveyard" or o:flashback or o:escape or o:delirium or o:threshold)' },
      { id: "fill", label: "Fill the graveyard", why: "feeds your graveyard payoffs", q: '(o:mill or o:surveil or o:dredge)' },
    ] },
  { id: "art", label: "Artifacts", spec: 1, min: 10,
    detect: (t, cd) => isType(cd, /Artifact/) || /create[^.]*(treasure|clue|food|blood|map|powerstone) tokens?/.test(t),
    pairs: [
      { id: "pay", label: "Artifact payoffs", why: "rewards your {n} artifacts", q: '(o:"artifacts you control" or o:"whenever an artifact" or o:"for each artifact" or o:improvise or o:metalcraft)' },
    ] },
  { id: "ench", label: "Enchantments", spec: 1, min: 10,
    detect: (t, cd) => isType(cd, /Enchantment/),
    pairs: [
      { id: "pay", label: "Enchantment payoffs", why: "rewards your {n} enchantments", q: '(o:constellation or o:"enchantments you control" or o:"whenever you cast an enchantment")' },
    ] },
  { id: "land", label: "Landfall", spec: 1.1, min: 5,
    detect: t => /landfall|play an additional land|put (a|up to (one|two)) land cards? [^.]*onto the battlefield/.test(t),
    pairs: [
      { id: "pay", label: "Landfall payoffs", why: "triggers off your {n} land drops and ramp", q: '(o:landfall or o:"whenever a land enters")' },
      { id: "en", label: "Extra land drops", why: "more landfall per turn", q: '(o:"play an additional land" or o:"put a land card from your hand onto the battlefield")' },
    ] },
  { id: "etb", label: "Enter-the-battlefield", spec: 1, min: 10,
    detect: (t, cd) => isType(cd, /Creature/) && /when (this|it) enters/.test(t),
    pairs: [
      { id: "blink", label: "Blink", why: "re-uses the ETBs of your {n} creatures", q: '(o:exile o:"return" o:"to the battlefield" (o:"you control" or o:"you own")) -t:creature' },
      { id: "mult", label: "Double ETBs", why: "makes each ETB happen twice", q: 'o:"triggers an additional time"' },
    ] },
  { id: "eq", label: "Equipment & Auras", spec: 1.1, min: 6,
    detect: (t, cd) => isType(cd, /Equipment|Aura/),
    pairs: [
      { id: "pay", label: "Equipment & aura payoffs", why: "rewards your {n} equipment and auras", q: '(o:"equipped creature you control" or o:"for each aura" or o:"for each equipment" or o:"whenever an aura" or o:"equip abilities" or o:"equipment you control")' },
    ] },
  { id: "draw", label: "Card draw engine", spec: 1.2, min: 6,
    detect: t => /draws? (two|three|four|five|six|seven|x|that many|\d+) cards|each player draws|draw cards equal|draws? cards equal/.test(t),
    pairs: [
      { id: "pay", label: "Card-draw payoffs", why: "your {n} draw spells trigger these over and over", q: '(o:"whenever you draw" or o:"whenever a player draws" or o:"for each card you\'ve drawn this turn")' },
      { id: "hand", label: "No hand size limit", why: "keep everything your {n} draw spells give you", q: 'o:"no maximum hand size"' },
    ] },
  { id: "altwin", label: "Alternate wins", spec: 1.8, min: 1,
    detect: t => /you win the game/.test(t),
    pairs: [
      { id: "empty", label: "Empty your library", why: "draws or exiles your library so your win-the-game card ({names}) works", q: '(o:"draws x cards" or o:"draw x cards" or o:"exile your library" or o:"exile the top x cards of your library" or (o:"target player draws" o:"x"))' },
      { id: "more", label: "Other ways to win", why: "a backup win condition", q: 'o:"you win the game"', more: true },
    ] },
  { id: "spell", label: "Instants & sorceries", spec: 0.6, min: 18,
    detect: (t, cd) => isType(cd, /Instant|Sorcery/),
    pairs: [
      { id: "pay", label: "Spell payoffs", why: "triggers off your {n} instants and sorceries", q: '(o:"instant or sorcery spell" or o:magecraft or o:prowess)' },
    ] },
];
const POISON_RE = /\binfect\b|toxic \d|poison counter/;

/** The deck's mechanics, strongest first: [{ sig, n, cmd, names, score }] (typal added when a creature type dominates). */
function deckSignals(cs) {
  const acc = new Map(), types = new Map(); let instants = 0, counters = 0;
  const counterSig = SIGNALS.find(s => s.id === "counter");
  for (const c of cs) { if (c.board !== "main" && c.board !== "commander") continue;
    const cd = DV.cards?.get(c.card_id); if (!cd || isBasic(c)) continue;
    const cmd = c.board === "commander", w = cmd ? 3 : 1;
    const t = (cd.oracleText || "").toLowerCase().replace(new RegExp((cd.name || "").toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), "this");
    for (const s of SIGNALS) if (s.detect(t, cd)) { const a = acc.get(s.id) || acc.set(s.id, { n: 0, cmd: false, names: [] }).get(s.id); a.n += w; if (cmd) a.cmd = true; if (a.names.length < 50) a.names.push(c.name); }
    if (isType(cd, /Instant|Sorcery/)) instants++;
    if (counterSig.detect(t, cd)) counters++;
    const sub = ((cd.typeLine || "").split(" // ")[0].split(" — ")[1] || "");
    if (isType(cd, /Creature|Tribal|Kindred/)) for (const ty of sub.split(" ").filter(Boolean)) types.set(ty, (types.get(ty) || 0) + w);
  }
  const out = [];
  for (const s of SIGNALS) { const a = acc.get(s.id); if (!a || (a.n < s.min && !a.cmd)) continue;
    let spec = s.spec;
    if (s.id === "spell" && counters >= Math.max(6, instants * 0.6)) spec *= 0.3;   // mostly counterspells: counterspell payoffs, not generic spell ones
    const sig = s.id === "altwin" && a.names[0] ? { ...s, label: `Win with ${a.names[0].split(",")[0]}` } : s;
    out.push({ sig, ...a, score: (s.id === "altwin" ? 14 + a.n * 4 : Math.min(a.n, 25)) * spec * (a.cmd ? 1.5 : 1) }); }
  const plan = commanderPlan(cs); if (plan) out.push(plan);
  const [ty, tn] = [...types.entries()].sort((a, b) => b[1] - a[1])[0] || [];
  if (ty && tn >= 8) out.push({ sig: { id: "typal", label: `${ty}s`, spec: 1.5, detect: (t, cd) => (cd.typeLine || "").includes(ty), pairs: [
      { id: "lord", label: `${ty} payoffs`, why: `rewards your {n} ${ty}s`, q: `(o:"${ty}s you control" or o:"${ty} spells" or o:"other ${ty}s") -t:${ty}` },
      { id: "typeany", label: "Typal support", why: "works with any creature type you choose", q: '((o:"choose a creature type" o:"creatures you control of the chosen type") or o:"creature spells of the chosen type")' },
      { id: "more", label: `More ${ty}s`, why: `another ${ty}`, q: `t:${ty}`, more: true }] }, n: tn, cmd: false, names: [], score: tn * 1.5 });
  return out.sort((a, b) => b.score - a.score);
}

const SYN = { deck: null, sig: "", busy: false, groups: null, signals: null, pick: null, budget: 0, err: "", open: {} };
/** Main theme + sub-theme: the commander's plan (or the strongest mechanic) and the next strongest, unless the user picked. */
function synPicked(sigs) { if (!SYN.pick || !SYN.pick.every(id => sigs.some(s => s.sig.id === id))) SYN.pick = sigs.slice(0, 2).map(s => s.sig.id); return SYN.pick; }
const BUDGETS = [[0, "Any price"], [10, "Under $10"], [3, "Under $3"], [1, "Under $1"], [0.25, "Under 25¢"]];
function synSig(d, cs) { return d.id + "|" + cs.filter(c => c.board === "main" || c.board === "commander").map(c => c.name).sort().join(",") + "|" + (SYN.pick || []).join(",") + "|" + SYN.budget; }

async function synRun(d, cs) {
  const sig = synSig(d, cs); if (SYN.busy || (SYN.sig === sig && SYN.groups)) return;
  SYN.busy = true; SYN.err = ""; SYN.sig = sig; SYN.deck = d.id;
  try {
    const sigs = deckSignals(cs); SYN.signals = sigs;
    const on = synPicked(sigs).map(id => sigs.find(s => s.sig.id === id)).filter(Boolean);
    const ci = deckIdent(d.id), have = new Set(cs.map(c => c.name)), poisonDeck = sigs.some(s => s.sig.id === "poison");
    const base = `${ci == null ? "" : `id<=${(ci || "c").toLowerCase()}`} ${deckFmt() ? `f:${deckFmt()}` : ""} game:paper -t:basic -is:digital ${SYN.budget ? `usd<=${SYN.budget} prefer:usd-low` : "prefer:default"}`;
    const groups = [], seen = new Set();
    for (const s of on) {
      for (const p of s.sig.pairs) {
        const r = await Cards.api(`/cards/search?unique=cards&order=edhrec&q=${encodeURIComponent(`(${p.q}) ${base}`)}`).catch(() => null);
        await new Promise(res => setTimeout(res, 110));                // Scryfall asks for ~10 requests a second at most
        const other = on.filter(o => o !== s);
        // rank: works with more of the deck's other mechanics first, then how much it's played (the very top staples a bit lower)
        const cards = (r?.data || []).map(x => Cards.fromScryfall(x)).filter(c => !have.has(c.name) && (poisonDeck || !POISON_RE.test((c.oracleText || "").toLowerCase())))
          .map((c, k) => { const t = (c.oracleText || "").toLowerCase(); const extra = other.filter(o => o.sig.detect(t, c)).length;
            return { c, k: k + (k < 15 && !p.more ? 6 : 0) - extra * 12 }; }).sort((a, b) => a.k - b.k).map(x => x.c);
        const fresh = cards.filter(c => !seen.has(c.name)).slice(0, 12); fresh.forEach(c => seen.add(c.name));
        if (fresh.length) groups.push({ s, p, why: p.why.replace("{n}", s.n).replace("{names}", (s.names || []).slice(0, 2).join(", ")), cards: fresh });
      }
    }
    SYN.groups = groups;
  } catch (e) { SYN.err = e.message || String(e); SYN.groups = []; }
  finally { SYN.busy = false; if (route.v === "deck" && DV.tab === "suggest") redraw(); }
}

function deckSuggestTab(d, cs) {
  if (cs.some(c => !DV.cards?.get(c.card_id))) return `<div class="empty"><span class="spinner"></span></div>`;
  if (SYN.deck !== d.id) { SYN.groups = null; SYN.pick = null; SYN.sig = ""; SYN.open = {}; }
  synRun(d, cs);
  const sigs = SYN.signals || deckSignals(cs), pick = synPicked(sigs);
  const role = id => pick[0] === id ? "Main" : pick[1] === id ? "Sub" : "";
  const head = `<div class="card-s"><div class="t" style="text-align:left">Synergy suggestions</div>
    <div class="muted small">What your deck is trying to do: its main theme and a sub-theme, and cards that push them. Tap another theme to make it the sub-theme.</div>
    <div class="chips" style="margin-top:10px">${sigs.length ? sigs.map(s => `<button class="chip ${role(s.sig.id) ? "on" : ""}" onclick="synToggle('${s.sig.id}')">${role(s.sig.id) ? `<b>${role(s.sig.id)}:</b> ` : ""}${esc(s.sig.label)}${s.sig.id === "cmdplan" ? "" : ` <small>${s.n}</small>`}</button>`).join("") : `<span class="muted">Not enough cards to read the deck yet: add a commander and some cards.</span>`}</div>
    <div class="chips" style="margin-top:6px">${BUDGETS.map(([v, l]) => `<button class="chip ${SYN.budget === v ? "on" : ""}" onclick="SYN.budget=${v};SYN.groups=null;redraw()">${l}</button>`).join("")}</div></div>`;
  if (SYN.busy || SYN.groups == null) return head + `<div class="empty"><span class="spinner"></span> Reading your deck and looking for cards that fit…</div>`;
  if (SYN.err) return head + `<div class="empty">Couldn't search right now: ${esc(SYN.err)}</div>`;
  if (!SYN.groups.length) return head + (sigs.length ? `<div class="empty">Nothing found${SYN.budget ? " in that budget" : ""}.</div>` : "");
  DV.res = SYN.groups.flatMap(g => g.cards);
  const COLORS = ["teal", "gold", "blue", "red", "gray"];
  let lastSig = null, ci = -1;
  return head + SYN.groups.map(g => {
    const key = g.s.sig.id + ":" + g.p.id, open = SYN.open[key], shown = open ? g.cards : g.cards.slice(0, 4);
    const sigHead = g.s !== lastSig ? (lastSig = g.s, ci++, `<div class="bsec ${COLORS[ci % COLORS.length]}" style="margin-top:22px">${ci === 0 ? "Main theme" : "Sub-theme"}: ${esc(g.s.sig.label)}${g.s.sig.id === "cmdplan" ? "" : ` <span class="bn">${g.s.n}</span>`}${g.s.cmd && g.s.sig.id !== "cmdplan" ? `<div class="bsub">your commander does this too</div>` : ""}</div>`) : "";
    return sigHead + `<div class="hd" style="margin:10px 0 2px">${esc(g.p.label)}</div><div class="muted small" style="margin-bottom:4px">${esc(g.why)}</div>`
      + shown.map(c => { const pr = Cards.price(c);
        return `<div class="dline" onclick="resView('${c.id}')"><div class="art full" style="background-image:url('${esc(c.image || cardImg(c.id))}')">${pr != null ? `<span class="badge p">${moneyK(pr)}</span>` : ""}</div>
          <div class="info"><div class="n">${esc(c.name)}</div><div style="margin-top:4px">${mana(c.manaCost)}</div><div class="muted small" style="margin-top:4px">${esc((c.typeLine || "").split(" // ")[0])}</div></div>
          <div class="qc">${resCtl(c, d.id)}</div></div>`; }).join("")
      + (g.cards.length > 4 ? `<button class="btn text small" onclick="SYN.open['${key}']=${!open};redraw()">${open ? "Show fewer" : `Show ${g.cards.length - 4} more`}</button>` : "");
  }).join("");
}
function synToggle(id) {
  const p = [...(SYN.pick || [])];
  if (p[0] === id) return;                                         // the main theme stays (pick another sub-theme instead)
  SYN.pick = p[1] === id ? [p[0]] : [p[0], id].filter(Boolean); SYN.groups = null; redraw();
}

/** The commander's own game plan, read from its rules text (works for any commander):
    enters / attacks triggers → blink it, attack more · puts counters → proliferate · makes a spell type cheaper → big
    spells of that type · cares about a land type → turn lands into it. */
function commanderPlan(cs) {
  const cmds = cs.filter(c => c.board === "commander").map(c => DV.cards?.get(c.card_id)).filter(Boolean);
  if (!cmds.length) return null;
  const pairs = [];
  for (const cd of cmds) {
    const nm = cd.name.split(",")[0], t = (cd.oracleText || "").toLowerCase().replace(new RegExp(cd.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), "this").replace(new RegExp(nm.toLowerCase(), "g"), "this");
    if (/(when|whenever) this enters/.test(t)) pairs.push({ id: "blink", label: `Blink ${nm}`, why: `re-triggers ${nm}'s enter ability`,
      q: '((o:"exile target creature you control" or o:"exile another target creature you control" or o:"exile up to one target creature you control" or o:"exile target nontoken creature you control") o:return) or o:"return it to the battlefield under its owner\'s control"' });
    if (/whenever this (enters or )?attacks|whenever this attacks/.test(t)) pairs.push({ id: "attack", label: `More attacks for ${nm}`, why: `more triggers each time ${nm} attacks`,
      q: '(o:"additional combat phase" or o:"target creature can\'t be blocked" or o:"untap all creatures you control" o:"after this")' });
    const ctr = t.match(/put (a|an|one|two|\w+) ([a-z]+) counters? on/);
    // proliferate only helps when the commander counts the counters themselves ("for each flood counter"), not when it
    // counts permanents that have one (Eluge: "for each land you control with a flood counter on it")
    const scales = ctr && new RegExp(`for each ${ctr[2]} counter|number of ${ctr[2]} counters|${ctr[2]} counters on (it|this)|remove (a|x|\\w+) ${ctr[2]} counters?`).test(t);
    if (ctr && ctr[2] !== "+1/+1" && scales) pairs.push({ id: "prolif", label: "Proliferate", why: `adds more ${ctr[2]} counters on top of ${nm}'s`, q: "o:proliferate" });
    const cheap = t.match(/(instant or sorcery|instant|sorcery|creature|artifact|enchantment|noncreature|historic)( spells?)?[^.]*costs? [^.]*less/);
    if (cheap) { const ty = cheap[1], tq = ty === "instant or sorcery" ? "(t:instant or t:sorcery)" : ty === "noncreature" ? "-t:creature -t:land" : ty === "historic" ? "(t:legendary or t:artifact or t:saga)" : `t:${ty}`;
      pairs.push({ id: "big", label: "Big spells it makes cheap", why: `${nm} knocks the cost down: these become cheap or free`, q: `${tq} mv>=6` }); }
    const land = t.match(/\b(island|forest|swamp|mountain|plains)s you control|it's an? (island|forest|swamp|mountain|plains)/);
    if (land) { const L = (land[1] || land[2]); pairs.push({ id: "land", label: `More ${L[0].toUpperCase() + L.slice(1)}s`, why: `${nm} counts ${L}s`,
      q: `(o:"is an ${L}" or o:"becomes an ${L}" or o:"are ${L}s" or o:"${L}s you control")` }); }
  }
  if (!pairs.length) return null;
  const ORDER = ["big", "blink", "prolif", "land", "attack"]; pairs.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)); pairs.splice(3);
  const who = cmds.map(c => c.name.split(",")[0]).join(" & ");
  return { sig: { id: "cmdplan", label: `${who}'s game plan`, spec: 3, pairs, detect: () => false }, n: pairs.length, cmd: true, names: [], score: 1e6 };
}

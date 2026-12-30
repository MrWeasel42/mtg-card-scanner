/* Swaps: "take this out, put that in", one pair at a time (the third way to use the Suggest tab).
   1. The whole deck is valued as it stands: every job every card does (ramp, draw, removal, lifegain…, plus the parts that
      make it win: finishers, extra combats, evasion, one-sided wipes, protection; see winplan.js) and how much each card
      works with the rest. Combo pieces, finishers, fast mana, Game Changers and anything marked "Keep" are never cuts.
   2. Cards the user OWNS are read the same way (their whole collection, plus the deck's Considering board), then
      Scryfall fills in what they don't own. Between cards that help about the same, the owned one goes first.
   3. For each pair the deck is valued again with the swap made. What's lost counts as much as what's gained, a second job
      included, and the 16th card for a theme is worth far less than the 6th. Only pairs that leave a clearly better deck
      are shown, and none may leave a job short. Each card shows the counts before and after.
   Order: over the deck size → plain cuts; under it → plain adds; jobs the deck is short on; then the best swaps left. */
"use strict";

/** Same-job searches (wider than the gap-fillers) and a check that a found card really does the job. */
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
  life: { q: BAL_Q.life, re: /life|food/ },
};
/** What a removal card can hit, so a swap answers the same things (Vandalblast isn't swapped for creature removal). */
const ftHits = t => { const m = t.match(/(destroy|exile|return|gain control of|sacrifices?|damage to|gets -|counters? on) (up to \w+ )?(target|all|each|another target)? ?(non\w+ )?([a-z ,/]+?)(\.|,| you| an opponent| with| that| until|$)/g) || [];
  const k = new Set(); for (const x of m) for (const w of ["creature", "artifact", "enchantment", "planeswalker", "land", "spell", "permanent"]) if (x.includes(w)) k.add(w === "permanent" ? "any" : w); return k; };
const ftSameHits = (a, b) => { if (a.has("any") || b.has("any")) return true; for (const x of a) if (b.has(x)) return true; return !a.size && !b.size; };
const SW_JOB = { ramp: "ramp", draw: "card draw", removal: "removal", wipe: "board wipes", counter: "counterspells", tutor: "tutors", lands: "lands", life: "lifegain" };
const SW = { deck: null, sig: "", busy: false, note: "", err: "", plan: null, ownOnly: false, done: [], open: {} };

const swKeepKey = id => "swapKeep:" + id;
const swKept = id => { try { return new Set(JSON.parse(lsGet(swKeepKey(id), "[]"))); } catch { return new Set(); } };
const swSig = (d, cs) => [d.id, cs.map(c => `${c.board}:${c.qty}:${c.name}`).sort().join(","), SYN.budget, [...swKept(d.id)].sort().join(","), goalKey(d.id)].join("|");
const swMain = cd => { const j = balJobs(cd), r = cardRoles(cd); return r.fast || j.includes("ramp") ? "ramp" : ["wipe", "removal", "counter", "draw", "life"].find(k => (k === "life" ? j.includes(k) : r[k]) && (k !== "draw" || j.includes("draw"))) || null; };
/** Does this card really do the job, well enough to be brought in for it? */
function swDoes(k, c, t) {
  if (isType(c, /Planeswalker|Battle|Land/) || !balJobs(c).includes(k)) return false;
  t = jobText(t); if (!SWAP[k].re.test(t)) return false;
  if (k === "ramp") return !isType(c, /Equipment|Aura/) && (c.manaValue || 0) <= 4 && !/spend this mana only|add [^.]*only to/.test(t);
  if (k === "removal" || k === "counter" || k === "draw" || k === "life") return (c.manaValue || 0) <= 5;
  return true;
}
/** How much a card is played, as a small number (Sol Ring about 1.4, an unplayed card about -1). Unknown = a little below average. */
const swRank = c => 2 - Math.log10((c.edhrecRank ?? 12000) + 10) * 0.65;
/** How well a card fits: the wants it feeds, by how much the deck cares. Things nearly every card does (drawing, filling a
    graveyard) count for less, and so does a second want from the very same payoff, or a second creature type (changelings). count = how many OTHER cards feed that
    want: past about eight, each one more adds less and less (a deck with 15 Wraiths has enough Wraiths). */
const SW_PLENTY = 8;
function swFeed(fed, count = I => Math.max(0, I.n - 1)) {
  const seen = new Set(); let s = 0, types = 0;
  for (const I of fed.slice().sort((a, b) => b.weight - a.weight)) {
    const again = I.payoffs.every(r => seen.has(r)); I.payoffs.forEach(r => seen.add(r));
    s += Math.min(I.weight, 5) * (I.pri || 1) * (I.w.gen || 1) ** 2 * Math.min(1, SW_PLENTY / Math.max(1, count(I))) ** 1.4 * (again ? 0.4 : 1) * (I.w.id === "typal" && types++ ? 0.25 : 1) * (I.weak && !(I.w.gen < 0.8) ? 1.3 : 1);
  }
  return s;
}
/** Never offered as cuts, whatever the deck: Eric's calls (they do more than their text reads like). */
const SW_STAY = new Set(["Thrumming Stone", "Narset's Reversal", "Forge Anew"]);
/** Cards that win or take over the game by themselves: big creatures, free spells, extra turns. Slow to call these weak. */
const swBomb = r => (isType(r.cd, /Creature/) && (ftNum(r.cd.power) >= 6 || (ftNum(r.cd.power) >= 5 && /(^|\n|, )flying\b/.test(r.t)))) || /cast spells from your hand without paying|take an extra turn/.test(r.t);

/** The combo check, waiting for one that's already running (without it a combo piece could be offered as a cut). */
async function swCombos(d, cs) {
  for (let k = 0; k < 40 && BK.busy.has(d.id); k++) await new Promise(r => setTimeout(r, 500));
  const sb = BK.cache[d.id]; return sb && sb.sig === deckSig(cs) ? sb : bracketCheck(d, cs).catch(() => null);
}
const swSay = note => { SW.note = note; const el = $("#swnote"); if (el) el.textContent = note; };

/** Rules text and play rank for the cards you own in the deck's colors: from memory, then this device, then Scryfall.
    Rules text barely changes, so a two-month-old copy is fine here (prices are looked up again for what's shown). */
const SWC = new Map();
async function swOwned(d, cs, skip) {
  const ci = deckIdent(d.id), ids = new Map(), out = []; let failed = 0;
  for (const i of Store.rows("items")) {
    if (!i.card_id || ids.has(i.name) || skip.has(i.name) || isWant(i) || isToken(i) || isBasic(i)) continue;
    if (ci != null && [...(i.colors || "").replace(/[^WUBRG]/g, "")].some(x => !ci.includes(x))) continue;      // its colors rule most of a big collection out before any lookup
    ids.set(i.name, i.card_id);
  }
  const good = c => c && (Cards.offline() || c.edhrecRank !== undefined), keep = (id, c) => { if (good(c)) SWC.set(id, c); };      // looked up before play ranks were kept: look it up again
  let need = [...ids.values()].filter(id => { if (!SWC.has(id)) keep(id, IBC.get(id)); return !SWC.has(id) && IBC.get(id) !== null; });
  if (need.length && Cards.keeps()) {
    const kept = await Store.cacheGetMany(need.map(id => "cd:" + id)), old = Date.now() - 60 * 864e5;
    for (const [k, v] of kept) if (v.t > old) keep(k.slice(3), v.c);
    need = need.filter(id => !SWC.has(id));
  }
  for (let k = 0; k < need.length; k += 300) {
    swSay(`Reading the cards you own: ${(need.length - k).toLocaleString()} to go. Only slow the first time…`);
    const part = need.slice(k, k + 300), m = await Cards.getMany(part); ibKeep(m); for (const [id, c] of m) SWC.set(id, c);
    if (m.failed?.length) { failed = need.length - k - part.length + m.failed.length; break; }
  }
  for (const [name, id] of ids) { const c = SWC.get(id); if (c) out.push({ ...c, id, name: c.name || name, image: cardImg(id, "normal") }); }
  return { cards: out, failed };
}
/** The phone's offline catalog has no play ranks: borrow them from Scryfall for the cards that matter here. */
async function swRanks(cards) {
  const need = cards.filter(c => c.edhrecRank === undefined).slice(0, 225); if (!need.length || navigator.onLine === false) return;
  for (let k = 0; k < need.length; k += 75) {
    const part = need.slice(k, k + 75), r = await Cards.api("/cards/collection", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifiers: part.map(c => ({ id: c.id })) }) }).catch(() => null);
    if (!r) return; const by = new Map((r.data || []).map(x => [x.id, x.edhrec_rank ?? null])); for (const c of part) c.edhrecRank = by.get(c.id) ?? null;
  }
}

/** The pairing itself, with no lookups, so it can be tested on its own.
    x = { R, F, G, BAL, pool: [cards], target, combo: Set, kept: Set, basic }. A pool card has own / maybe set when it's the user's. */
const SW_OWN = 2, SW_MIN = 4, SW_MAX = 8;      // what owning a card is worth, the smallest gain worth showing, how many swaps at most
function swPlan({ R, F, G, BAL, pool, target, combo, kept, basic = null }) {
  const n = { ...BAL.n }, fix = R.goals?.fix || [], P = F.P, built = new Set([...P.main, ...P.sub].map(e => e.th.card).filter(Boolean));
  // a job the user asked for more of counts as short, whatever the averages say
  BAL = { ...BAL, rows: BAL.rows.map(r => fix.includes(r.k) && SWAP[r.k] ? { ...r, lo: Math.max(r.lo, r.v + 3), hi: Math.max(r.hi, r.v + 4), st: "low" } : r) };
  const rows = Object.fromEntries(BAL.rows.map(r => [r.k, r])), strong = (G.p ?? 0) >= 6.5, commander = target === 100;
  const W = winPlan(R, G), T = workWorth(BAL, W, fix, G), S = workSum(R.main.concat(R.cmdRows)), inWorld = c => !!W.world?.sets.has(c.setCode);
  let size = BAL.size; const list = [], usedIn = new Set(), usedOut = new Map(), act = F.active, fedN = new Map(act.map(I => [I, I.n]));
  const landDeck = R.themes.slice(0, 2).some(T => T.th.id === "land") || P.main.some(e => e.th.id === "land" || e.th.id === "landgy");       // a lands deck runs extra lands on purpose
  const over = k => rows[k] && !(k === "lands" && landDeck) && rows[k].st === "high" && n[k] > rows[k].hi, short = k => rows[k]?.st === "low" && n[k] < rows[k].lo;
  /** The payoff wants miss quieter fits (a creature with a good enter ability in a reanimator deck), so the deck's
      strongest themes (three at most) count a little too. */
  const again = t => { if (!R.focus || !DO.rean(t) || !ftCreature(R.focus.row.cd)) return 0; const m = t.match(/mana value (\d+) or less/); return !m || +m[1] >= (R.focus.row.cd.manaValue || 0) ? 3 : 0; };    // Unearth brings back a Nazgûl for one mana
  const themeFit = (t, cd) => again(t) + (P.steer ? goalFit(P, t, cd).s * 1.5 : R.themes.slice(0, 3).reduce((s, T, k) => { const g = T.th.give(t, cd), u = T.th.use(t, cd); return s + (u ? 1.5 : g ? 1.5 * Math.min(1, SW_PLENTY / Math.max(1, T.g.length)) : 0) * [1, 0.7, 0.5][k]; }, 0));
  const seedOf = (t, cd) => P.steer ? goalFit(P, t, cd).seed : 0;
  /** What a card is worth beyond its jobs: how it works with the deck, how good people find it, what it costs to cast. */
  const own = x => Math.min(9, swFeed(x.fed, I => fedN.get(I) - (x.r ? 1 : 0)) + x.pay + x.fit) * (1.1 - 0.35 * W.fight) + x.seed * 5 + swRank(x.c) * 2 + (inWorld(x.c) ? 1.5 : 0)
    - Math.max(0, realCost(x.c, x.t) - 2) * 0.35 - (fix.includes("curve") ? Math.max(0, x.mv - 4) * 1.2 : 0);
  // ---- the cards in the deck
  const feedsOf = r => (F.fedBy.get(r) || []), paysOf = r => act.filter(I => I.payoffs.includes(r));
  const deck = R.main.map(r => {
    const pays = paysOf(r).filter(I => I.n >= 3 || I.w.noWeak), w = r.w ||= cardWork(r.cd, r.t);
    // ending games, getting the team through blockers and clearing the way are what a fighting deck is for
    const plan = w.finish >= 1 || (W.fight >= 0.5 && (w.combat >= 1 || w.evade >= 1 || w.clear >= 1 || w.speed >= 1.2));
    const safe = plan || F.keepHard(r) || combo.has(r.c.name) || kept.has(r.c.name) || built.has(r.c.name) || R.focus?.name === r.c.name || SW_STAY.has(r.c.name) || gcCategory(r.c.name) || cardRoles(r.cd).fast || (strong && (r.cd.edhrecRank ?? 99999) <= 1500);
    return { r, c: r.cd, t: r.t, w, jobs: balJobs(r.cd), fed: feedsOf(r), pays, pay: pays.reduce((s, I) => s + Math.min(5, 1 + I.n / 3), 0), fit: themeFit(r.t, r.cd), seed: seedOf(r.t, r.cd), safe: !!safe, starve: paysOf(r).filter(I => I.n < 3 && !I.w.noWeak), mv: r.cd.manaValue || 0 };
  });
  const left = x => (x.r.c.qty || 1) - (usedOut.get(x.r) || 0);
  /** What the deck loses without this card (the bigger, the more it's missed). */
  const loss = x => own(x) + (swBomb(x.r) ? 3 : 0) - workDelta(T, S, x.w);
  /** Would taking this out leave something short that the new card doesn't put back? Short = under what most decks run, not
      under the bare minimum: a removal spell only leaves for something else while the deck has more than its share. */
  const floor = k => rows[k].med;
  const hurts = (x, y = null) => x.jobs.some(k => rows[k] && k !== "tutor" && !y?.jobs.includes(k) && n[k] - 1 < floor(k))
    || Object.keys(WP_LABEL).some(k => k !== "threat" && x.w[k] >= 1 && T[k][0] >= 2 && S[k] - x.w[k] + (y?.w[k] || 0) < T[k][1]);
  /** Big swings and free spells: they do more than their text adds up to, so they only go when the deck is over its size. */
  const dear = x => swBomb(x.r) || cardRoles(x.c).free || /rather than pay this( spell)?'s mana cost|\bend the turn\b/.test(x.t);
  const cutList = (ok = () => true) => deck.filter(x => !x.safe && left(x) > 0 && ok(x)).map(x => ({ x, s: loss(x) })).sort((a, b) => a.s - b.s).map(e => e.x);
  // ---- the cards that could come in
  /** "Black spells cost {1} less" does nothing in a blue deck. */
  const COLOR = { white: "W", blue: "U", black: "B", red: "R", green: "G" }, inks = new Set(R.rows.flatMap(r => [...(r.cd.colors || "")]));
  const wrongColor = t => { const m = t.match(/(white|blue|black|red|green) (creature )?spells you cast[^.]*less/); return !!m && !inks.has(COLOR[m[1]]); };
  const minRank = (G.p ?? 0) >= 8.5 ? 2500 : strong ? 6000 : 20000, played = c => (c.edhrecRank ?? 12000) <= minRank;
  const cands = pool.filter(c => !wrongColor(cardT(c))).map(c => { const t = cardT(c), fed = wantFed(act, t, c), f = P.steer ? goalFit(P, t, c) : null;
    const pays = act.filter(I => { if (I.n < 6) return false; const v = I.w.pay(t, c, F.types); return I.p == null ? !!v : v === I.p; });
    return { c, t, w: cardWork(c, t), fed, pays, pay: pays.reduce((s, I) => s + Math.min(3, I.n / 4) * Math.min(1, I.weight * I.pri / 5), 0), fit: themeFit(t, c), seed: f?.seed || 0, hits: f ? f.hits : [], jobs: balJobs(c), own: !!c.own, maybe: !!c.maybe, mv: c.manaValue || 0 }; })
    // it has to bring something real: a job done properly, a payoff, or something the deck doesn't have plenty of yet
    .filter(y => Object.values(y.w).some(v => v >= 0.5) || y.pays.length || y.seed >= 0.4 || y.fed.some(I => I.n < SW_PLENTY && I.weight >= 3 && !(I.w.gen < 0.6)) || y.maybe);
  const gain = (y, x = null) => own(y) + (swBomb({ cd: y.c, t: y.t }) ? 1.5 : 0) + workDelta(T, S, x?.w, y.w) - (x ? workDelta(T, S, x.w) : 0);
  /** The deck after the swap minus the deck before it. */
  const net = (x, y) => gain(y, x) - loss(x);
  const mine = y => (y.maybe ? 1 : 0) + (y.own ? (y.c.inDeck ? SW_OWN / 2 : SW_OWN) : 0);
  const free = y => !usedIn.has(y.c.name), rank = ys => ys.sort((a, b) => b.net + mine(b) - a.net - mine(a));
  /** The best few, with enough owned cards among them that "Only cards I own" has something to show. */
  const few = ys => { const top = rank(ys).slice(0, 6), more = ys.filter(y => y.own && !top.includes(y)).slice(0, 4); return top.concat(more); };
  const push = (kind, cut, alts, extra = {}) => {
    const top = alts[0] || null; if (top) usedIn.add(top.c.name);
    const move = (z, by) => { for (const k of z.jobs) n[k] += by; for (const [k, v] of Object.entries(z.w || {})) S[k] = Math.max(0, (S[k] || 0) + v * by); for (const I of z.fed) if (fedN.has(I)) fedN.set(I, fedN.get(I) + by); size += by; };
    const why = cut && cutWhy(cut, kind); if (cut) { usedOut.set(cut.r, (usedOut.get(cut.r) || 0) + 1); move(cut, -1); } if (top) move(top, 1);
    list.push({ kind, out: cut && { name: cut.r.c.name, cd: cut.r.cd, why, w: cut.w || {}, jobs: cut.jobs }, alts, at: 0, net: top?.net, ...extra });
  };
  const cutWhy = (x, kind) => { const full = kind !== "same" && x.jobs.find(k => BAL.rows.find(r => r.k === k)?.st === "high");
    if (full) return `one of your ${rows[full].v} ${SW_JOB[full]} cards (most run ${rows[full].lo}–${rows[full].hi})`;
    const does = Object.entries(x.w || {}).filter(([k, v]) => v >= 0.5 && WP_SAY[k]).sort((a, b) => b[1] - a[1]).map(([k]) => WP_SAY[k]);
    if (!x.fed.length && x.starve.length) return `wants ${x.starve[0].label}, and ${x.starve[0].n ? `only ${x.starve[0].n} of your cards do` : "none of your cards do"} that`;
    if (does.length) return `gives you ${does.slice(0, 2).join(" and ")}, and that's all it adds here`;
    const big = x.fed.find(I => I.n > 15), sh = x.fed.map(I => I.label);
    return big ? `only helps with ${big.label}, and ${big.n - 1} other cards already do that` : sh.length ? `only feeds ${sh[0]}${x.mv >= 6 ? `, and costs ${x.mv}` : ""}` : `doesn't feed any of your payoffs${x.mv >= 6 ? `, and costs ${x.mv}` : ""}`; };
  const cutLand = () => ({ r: { c: { name: basic.name, qty: 99 }, cd: basic.cd, t: "" }, c: basic.cd, t: "", w: {}, jobs: ["lands"], fed: [], pays: [], pay: 0, fit: 0, starve: [], mv: 0 });

  // 1. over the size: plain cuts. Too many lands counts as the first thing to trim.
  while (commander && size > target && list.length < 15) {
    if (basic && over("lands")) { push("cut", cutLand(), []); continue; }
    const x = cutList(x => !hurts(x) && !dear(x))[0] || cutList(x => !hurts(x))[0]; if (!x) break; push("cut", x, []);
  }
  // 2. jobs the deck is short on, the emptiest first. Open slots are used up before anything comes out.
  let open = commander ? Math.max(0, target - size) : 0;
  // too few lands: more of the basic the deck already runs, unless a normal amount of ramp is what covers for it
  if (basic && !G.cedh && (n.ramp <= rows.ramp?.med || over("ramp"))) for (let k = 0; k < 4 && short("lands"); k++) {
    const alts = [{ c: basic.cd, fed: [], pays: [], w: {}, jobs: ["lands"], own: true, basic: true, mv: 0 }], x = open > 0 ? null : cutList(y => !hurts(y) && (!over("ramp") || y.jobs.includes("ramp")))[0];
    if (open > 0) open--; else if (!x) break;
    push(x ? "job" : "add", x, alts, { job: "lands" }); usedIn.delete(basic.cd.name);
  }
  const lows = BAL.rows.filter(r => r.st === "low" && SWAP[r.k]).sort((a, b) => a.sv / a.lo - b.sv / b.lo);
  for (const row of lows) for (let k = 0; k < 5 && n[row.k] < row.lo * (BAL.part ? BAL.size / 100 : 1); k++) {
    const does = cands.filter(y => free(y) && played(y.c) && swDoes(row.k, y.c, y.t)); if (!does.length) break;
    if (open > 0) { const alts = few(does.map(y => ({ ...y, net: gain(y) })).filter(y => y.net > 0)); if (!alts.length) break; push("add", null, alts, { job: row.k }); open--; continue; }
    let x = null, alts = [];
    if (basic && over("lands")) { x = cutLand(); alts = few(does.map(y => ({ ...y, net: gain(y) }))); }
    else for (const z of cutList(z => !dear(z) && !z.jobs.includes(row.k) && !(F.keep(z.r) && !z.jobs.some(over))).slice(0, 8)) { const ys = few(does.filter(y => !hurts(z, y)).map(y => ({ ...y, net: net(z, y) })).filter(y => y.net > 0)); if (ys.length) { x = z; alts = ys; break; } }
    if (!x || !alts.length) break; push("job", x, alts, { job: row.k });
  }
  const good = () => cands.filter(y => free(y) && !y.jobs.some(over) && (y.maybe || (c => played(c) && (c.edhrecRank ?? 12000) <= 12000)(y.c)));
  while (open > 0 && !G.cedh && list.filter(s => s.kind === "add").length < 8) { const alts = few(good().map(y => ({ ...y, net: gain(y) })).filter(y => y.net >= SW_MIN)); if (!alts.length) break; push("add", null, alts); open--; }
  if (G.cedh) return { list, n, size, W, S, T };                       // a combo deck isn't built on themes: only fix real gaps
  // 3. more lands than most decks run: the extra ones become cards
  while (basic && over("lands")) { const alts = few(good().map(y => ({ ...y, net: gain(y) })).filter(y => y.net >= SW_MIN)); if (!alts.length) break; push("full", cutLand(), alts, { job: "lands" }); }
  // 4. every other pair, best first: the whole deck after the swap against the whole deck before it
  const first = good().map(y => ({ y, g: gain(y) + mine(y) })).sort((a, b) => b.g - a.g), hope = new Set([...first.slice(0, 400), ...first.filter(e => e.y.own).slice(0, 200)].map(e => e.y));      // a big collection has thousands that never come close
  for (let k = 0; k < SW_MAX; k++) {
    const ys = [...hope].filter(y => free(y) && !y.jobs.some(over)), pre = ys.map(y => ({ y, g: gain(y) + mine(y) })).sort((a, b) => b.g - a.g), short = [...new Set([...pre.slice(0, 120), ...pre.filter(e => e.y.own).slice(0, 80)])].map(e => e.y);
    let best = null;
    for (const x of cutList(x => !dear(x)).slice(0, 25)) for (const y of short) { if (y.mv > x.mv + 3) continue; const v = net(x, y); if (v < SW_MIN || hurts(x, y)) continue; if (!best || v + mine(y) > best.v) best = { x, v: v + mine(y) }; }
    if (!best) break; const x = best.x, main = swMain(x.r.cd);
    const alts = few(short.filter(y => y.mv <= x.mv + 3 && !hurts(x, y)).map(y => ({ ...y, net: net(x, y) })).filter(y => y.net >= SW_MIN)), a = alts[0];
    const kind = x.jobs.some(over) ? "full" : main && a.jobs.includes(main) ? "same" : "weak";
    push(kind, x, alts, { job: kind === "same" ? main : undefined });
  }
  return { list, n, size, W, S, T, deck: deck.map(x => ({ name: x.r.c.name, keep: loss(x), safe: x.safe })) };
}
/** The counts of a deck before and after one swap, for the ones that change: [{ k, label, was, now, lo, hi }].
    rows = the balance table as the deck stands, plan = workCount() of it. */
function swDelta(rows, plan, out, inn) {
  const res = [], has = (z, k) => rows.some(r => r.k === k) ? (z?.jobs || []).includes(k) : (z?.w?.[k] || 0) >= 0.5, by = new Map(rows.map(r => [r.k, r]));
  for (const k of [...by.keys(), ...Object.keys(WP_LABEL)]) { const d = has(inn, k) - has(out, k), r = by.get(k), was = r ? r.v : plan[k] || 0; if (d) res.push({ k, label: r ? r.label : WP_LABEL[k], was, now: was + d, d, lo: r?.lo, hi: r?.hi }); }
  return res;
}
/** How many cards in the deck do each job properly. */
function workCount(rows) { const c = {}; for (const r of rows) for (const [k, v] of Object.entries(r.w ||= cardWork(r.cd, r.t))) if (v >= 0.5) c[k] = (c[k] || 0) + (r.c.qty || 1); return c; }

async function swRun(d, cs) {
  const sig = swSig(d, cs); if (SW.busy || (SW.sig === sig && SW.plan)) return;
  SW.busy = true; SW.err = ""; SW.sig = sig; SW.plan = null; SW.note = "Checking for combos to protect…";
  try {
    await swRanks(cs.map(c => DV.cards.get(c.card_id)).filter(Boolean));
    const sb = await swCombos(d, cs), combosOk = !!sb && !sb.error, R = deckRead(cs), F = ftRead(R), G = ftGoal(d, cs), BAL = ftBalance(d, cs, G), B = BAL.B;
    const inDeck = new Set([...cs.filter(c => c.board !== "maybe").map(c => c.name), ...(R.goals.skip || [])]), base = ftBase(d), fix = R.goals.fix || [];
    // ---- candidates: the Considering board, what you own, then searches for each thing the deck wants
    const pool = new Map(), poison = F.active.some(I => I.w.id === "poison"), fmt = deckFmt(), ci = deckIdent(d.id);
    const twoCard = new Map((sb?.almost || []).filter(x => x.cards.length <= 2 && x.missing?.length === 1).map(x => [x.missing[0], x]));
    const gcN = cs.filter(c => c.board !== "maybe" && gcCategory(c.name)).length, gcOk = B === 5 || (B === 4 && (G.p ?? 0) >= 6.5 && gcN < 6);
    const fits = c => { const t = (c.oracleText || "").toLowerCase();
      return !inDeck.has(c.name) && !isGimmick(c) && !isType(c, /Land/) && !/Conspiracy|Vanguard|Plane |Scheme|Dungeon/.test(c.typeLine || "") && (poison || !POISON_RE.test(t))
        && (!fix.includes("curve") || (c.manaValue || 0) <= 4) && (!fmt || !c.legal || legalIn(c, fmt)) && (ci == null || [...(c.colorIdentity || "")].every(x => ci.includes(x))) && (gcOk || !gcCategory(c.name))
        && (B >= 4 || (!/takes? an extra turn/.test(t) && !twoCard.has(c.name))) && (B === 5 || !/(destroy|exile) all lands|each player sacrifices [^.]*lands/.test(t)); };
    const add = (c, how) => { if (!pool.has(c.name) && fits(c)) pool.set(c.name, { ...c, ...how }); };
    for (const c of cs.filter(c => c.board === "maybe")) { const cd = DV.cards.get(c.card_id); if (cd) add(cd, { maybe: true, own: ownedCount(cd.name) > 0 }); }
    const mine = await swOwned(d, cs, inDeck);
    for (const c of mine.cards) { const w = whereIs(c.name), free = w.find(x => !x.deck); add(c, { own: true, inDeck: free ? null : w[0]?.deck?.name || null, where: free?.label || "" }); }
    const ask = [...BAL.rows.filter(r => r.st === "low" && SWAP[r.k]).map(r => SWAP[r.k].q)];
    for (const k of fix) if (FIXES[k]?.q) ask.push(SWAP[k]?.q || FIXES[k].q());
    if (!G.cedh) {
      if (F.P.steer) ask.push(...goalQs(F.P, 4));
      const jobs = new Set(R.main.filter(r => swFeed(F.fedBy.get(r) || []) < 2).map(r => swMain(r.cd)).filter(k => SWAP[k]));
      ask.push(...F.active.slice().sort((a, b) => b.pri * b.weight * (a.weak ? 1 : 1.4) - a.pri * a.weight * (b.weak ? 1 : 1.4)).slice(0, F.P.steer ? 4 : 7).map(I => I.w.q(I.p)), ...[...jobs].map(k => SWAP[k].q), ...planQs(winPlan(R, G)));
    }
    let missed = 0; const qs = [...new Set(ask)];
    for (const [k, q] of qs.entries()) { swSay(`Looking for better fits: ${k + 1} of ${qs.length}…`); const r = await ftSearch(q, base); if (!r) missed++; else for (const c of r.cards) add(c, {}); }
    const cards = [...pool.values()]; await swRanks(cards);
    const cards0 = cs.filter(c => c.board === "main" && isBasic(c)).sort((a, b) => b.qty - a.qty)[0];
    const plan = swPlan({ R, F, G, BAL, pool: cards, target: deckTarget(d), combo: new Set([...(combosOk ? sb.combos || [] : []), ...(typeof cpWins === "function" ? cpWins(d, cs).wins : [])].flatMap(c => c.cards)), kept: swKept(d.id), basic: cards0 && { name: cards0.name, cd: DV.cards.get(cards0.card_id) } });
    // full card details (set, number, prices) for the ones that can show up
    const full = await Cards.getMany(plan.list.flatMap(s => s.alts.filter(a => a.own).map(a => a.c.id)));
    for (const s of plan.list) for (const a of s.alts) { const c = full.get(a.c.id); if (c) a.c = { ...a.c, ...c }; const co = twoCard.get(a.c.name); if (co) a.combo = co.cards.filter(n => n !== a.c.name).map(cpShort).join(" + "); }
    plan.list.forEach((s, k) => s.id = k);
    Object.assign(SW, { plan, G, BAL, combosOk, unread: mine.failed, missed });
  } catch (e) { console.warn("swaps", e); SW.err = e.message || String(e); SW.plan = { list: [] }; }
  finally { SW.busy = false; if (route.v === "deck" && DV.tab === "suggest" && SYN.mode === "swap") redrawBehind(); }
}

const swOpen = () => { SYN.mode = "swap"; redraw(); window.scrollTo(0, 0); };
const swAlts = s => SW.ownOnly ? s.alts.filter(a => a.own) : s.alts;
/** The card a swap is showing now. */
const swIn = s => { const a = swAlts(s); return a.length ? a[s.at % a.length] : null; };
function swNext(id) {
  const s = SW.plan.list.find(x => x.id === id), a = swAlts(s), shown = new Set(SW.plan.list.filter(x => x !== s && !x.gone).map(x => swIn(x)?.c.name));
  for (let k = 1; k <= a.length; k++) if (!shown.has(a[(s.at + k) % a.length].c.name)) { s.at = (s.at + k) % a.length; break; }
  redraw();
}
function swKeep(id) {
  const s = SW.plan.list.find(x => x.id === id), k = swKept(DV.id); k.add(s.out.name); lsSet(swKeepKey(DV.id), JSON.stringify([...k])); SW.plan = null; toast(`Keeping ${s.out.name}. It won't be suggested as a cut in this deck.`); redraw();
}
function swUnkeep(name) { const k = swKept(DV.id); k.delete(name); lsSet(swKeepKey(DV.id), JSON.stringify([...k])); SW.plan = null; redraw(); }
/** The deck changed because of a swap here: keep the rest of the list as it is instead of starting over. */
const swSettle = did => { const d = Store.get("decks", did); if (d) SW.sig = swSig(d, deckCards(did)); };
async function swDo(id) {
  const did = DV.id, s = SW.plan?.list.find(x => x.id === id); if (!s || s.gone || s.wait) return; s.wait = true;
  const a = swIn(s); let c = null;
  if (a) { c = await Cards.get(a.c.id).catch(() => null) || a.c; if (!a.own && !a.maybe) c = await Cards.standard(c).catch(() => c); }
  s.wait = false; if (DV.id !== did || !SW.plan) return;
  const cs = deckCards(did), out = s.out && cs.find(x => x.board === "main" && x.name === s.out.name);
  if (s.out && !out) { s.gone = true; toast(`${s.out.name} isn't in the deck anymore.`); return redraw(); }
  if (out) { if (out.qty > 1) Store.save("deck_cards", { ...out, qty: out.qty - 1 }); else Store.remove("deck_cards", out.id); }
  const from = a?.maybe && cs.find(x => x.board === "maybe" && x.name === c.name);
  if (from) { if (from.qty > 1) Store.save("deck_cards", { ...from, qty: from.qty - 1 }); else Store.remove("deck_cards", from.id); }
  if (c) { DV.cards.set(c.id, c); deckAdd(did, c); }
  s.gone = true; SW.done.push({ id, out: out ? { ...out } : null, from: from ? { ...from } : null, add: c?.name || null }); swSettle(did);
  toast(out && c ? `${out.name} out, ${c.name} in` : c ? `Added ${c.name}` : `Removed ${out.name}`); redraw();
}
function swUndo(k) {
  const u = SW.done[k], did = DV.id; if (!u) return;
  const row = u.add && deckCards(did).find(x => x.board === "main" && x.name === u.add);
  if (row) { if (row.qty > 1) Store.save("deck_cards", { ...row, qty: row.qty - 1 }); else Store.remove("deck_cards", row.id); }
  for (const was of [u.out, u.from]) if (was) { const now = deckCards(did).find(x => x.name === was.name && x.board === was.board);
    if (now) Store.save("deck_cards", { ...now, qty: now.qty + 1 }); else Store.save("deck_cards", { ...was, qty: 1, deleted: false }); }
  SW.done.splice(k, 1); const s = SW.plan?.list.find(x => x.id === u.id); if (s) s.gone = false; swSettle(did); toast("Put back."); redraw();
}

const SW_SECS = [
  ["cut", "red", "Take out", s => `the deck is ${s.n} over: these are the ones it will miss least`],
  ["add", "teal", "Add", () => "there's room for these without taking anything out"],
  ["job", "blue", "Fix the balance", () => "fills a job the deck is short on"],
  ["full", "gold", "Trim what's over-full", () => "you have more than enough of these, so a few can become cards that fit the plan"],
  ["same", "teal", "Same job, better fit", () => "the new card does the same job and more for this deck"],
  ["weak", "gold", "Stronger for this deck", () => "with everything counted, the deck gains clearly more than it gives up"],
];
/** What a swap changes, in numbers: "Extra combats 2 → 3", "Lifegain 5 → 4". */
function swChange(s, a, now) {
  const chip = x => `<span class="swd ${x.d > 0 ? "up" : "down"}">${esc(x.label)} ${x.was} → <b>${x.now}</b></span>`, ds = swDelta(now.rows, now.plan, s.out, a), down = ds.filter(x => x.d < 0), thin = down.filter(x => x.lo != null && x.now < x.lo && x.k !== "tutor");
  if (!ds.length) return `<div class="small muted" style="margin-top:8px">Your counts stay the same.</div>`;
  return `<div class="swds" title="Your deck before and after this swap">${ds.filter(x => x.d > 0).concat(down).map(chip).join("")}</div>${thin.length ? `<div class="small" style="margin-top:4px;color:var(--gold)">${esc(thin.map(x => `${x.label} would be under the usual ${x.lo}–${x.hi}`).join("; "))}.</div>` : ""}`;
}
/** The cards behind a count. */
function swWho(k) {
  const R = deckRead(deckCards(DV.id)), rows = gUniq(R.cmdRows.concat(R.main).filter(r => BAL_LABEL[k] ? balJobs(r.cd).includes(k) : ((r.w ||= cardWork(r.cd, r.t))[k] || 0) >= 0.5));
  sheet(`<div class="shead" style="margin:-14px -18px 12px">${esc(BAL_LABEL[k] || WP_LABEL[k])}</div>${rows.length ? `<div class="divs">${rows.map(r => `<div class="row" style="padding:8px 0"><span class="grow">${esc(r.c.name)}</span><span class="muted small">${R.copies.get(r.c.name) > 1 ? R.copies.get(r.c.name) + "×" : ""}</span></div>`).join("")}</div>` : `<div class="empty small">None yet.</div>`}`);
}
function swCard(s, d, now) {
  const a = swIn(s), c = a?.c, more = swAlts(s).length;
  const pic = (id, img, name, cls, tag, badge = "") => `<button class="swpic ${cls}" onclick="swView('${id}')" title="${esc(name)}"><span class="swtag">${tag}</span><span class="swart" style="background-image:url('${esc(img)}')">${badge}</span><span class="swn">${esc(name)}</span></button>`;
  const pr = c && Cards.price(c), own = a && (a.own || a.maybe);
  const chip = !a ? "" : a.basic ? "" : a.maybe && !a.own ? `<span class="ownchip">${icon("decks", "s")} in Considering</span>` : a.own ? (c.inDeck ? `<span class="ownchip" style="color:var(--gold)">${icon("decks", "s")} yours, in ${esc(c.inDeck)}</span>` : `<span class="ownchip ok">${icon("inbox", "s")} you own ${ownPrint(c).here ? "this printing" : "another printing"}${c.where && c.where !== LOOSE ? ` · ${esc(c.where)}` : ""}</span>`) : `<span class="ownchip">${pr != null ? moneyK(pr) + " · " : ""}you don't own it</span>`;
  const who = a ? ftWho(a.fed) : [], job = s.job && a?.jobs.includes(s.job) ? SW_JOB[s.job] : "";
  const does = Object.entries(a?.w || {}).filter(([k, v]) => v >= 0.5 && k !== s.job && WP_SAY[k] && !(k === "wipe" && a.w.clear >= 0.5)).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k]) => WP_SAY[k]);
  const inWhy = a ? [job && s.kind !== "same" ? `is ${job === "lands" ? "another land" : job === "board wipes" ? "a board wipe" : job === "counterspells" ? "a counterspell" : job}` : "", does.length ? `gives you ${does.join(" and ")}` : "", who.length ? `feeds ${who.slice(0, 3).join(" · ")}` : "", a.pays.length ? `pays off your ${a.pays[0].label}` : "", a.combo ? `makes a combo with ${a.combo}` : "", a.hits?.length && !who.length ? `fits ${a.hits.join(" · ")}` : ""].filter(Boolean).join("; ") : "";
  return `<div class="card-s swcard ${s.out && c ? "" : "one"}"><div class="swpics">${s.out ? pic(s.out.cd.id, cardImg(s.out.cd.id, "normal"), s.out.name, "out", "Out") : ""}${s.out && c ? `<span class="swarrow">→</span>` : ""}${c ? pic(c.id, c.image || cardImg(c.id, "normal"), c.name, "in", "In", !own && pr != null ? `<span class="badge p">${moneyK(pr)}</span>` : "") : ""}</div>
    <div class="swinfo">${s.out ? `<div class="small"><b>${esc(cpShort(s.out.name))}</b> ${s.out.name && BASICS.test(s.out.name) ? `is one of your ${SW.BAL.n.lands} lands (most run ${SW.BAL.rows.find(r => r.k === "lands")?.lo}–${SW.BAL.rows.find(r => r.k === "lands")?.hi})` : /^(one of|the least)/.test(s.out.why) ? "is " + esc(s.out.why) : esc(s.out.why)}.</div>` : ""}
      ${c ? `<div class="small" style="margin-top:6px"><b>${esc(cpShort(c.name))}</b> ${esc(inWhy || "fills the gap")}.</div>${a.basic ? "" : swChange(s, a, now)}<div style="margin-top:8px">${chip}</div>${sugLegalNote(c, d)}` : a ? "" : swChange(s, null, now)}
      <div class="swbtns"><button class="btn primary small" onclick="swDo(${s.id})">${s.out && c ? `${icon("swap", "s")} Swap` : c ? `${icon("add", "s")} Add` : `${icon("remove", "s")} Take out`}</button>
        ${more > 1 ? `<button class="btn tonal small" onclick="swNext(${s.id})">Another card (${s.at % more + 1} of ${more})</button>` : ""}
        ${s.out && !BASICS.test(s.out.name) ? `<button class="btn text small" onclick="swKeep(${s.id})">Keep ${esc(cpShort(s.out.name))}</button>` : ""}</div></div></div>`;
}
function swView(id) { const c = DV.res?.find(x => x.id === id); if (c) viewCard(c, "nonfoil", DV.res); }

function swTab(d, cs) {
  if (SW.deck !== d.id) Object.assign(SW, { deck: d.id, sig: "", plan: null, done: [], open: {}, err: "" });
  swRun(d, cs);
  const kept = [...swKept(d.id)].filter(n => cs.some(c => c.name === n)), chip = (on, act, l) => `<button class="chip ${on ? "on" : ""}" onclick="${act}">${l}</button>`;
  const head = `<div class="card-s"><div class="t" style="text-align:left">Suggested swaps</div>
    <div class="muted small">One card out, one card in. Every swap is judged on the whole deck before and after, so what you lose counts too. Cards you own win when it's close. Combo pieces and finishers are never suggested as cuts.</div>${goalLine(deckRead(cs))}
    <div class="chips" style="margin-top:10px">${chip(!SW.ownOnly, "SW.ownOnly=false;redraw()", "Owned first")}${chip(SW.ownOnly, "SW.ownOnly=true;redraw()", "Only cards I own")}</div>
    ${SW.ownOnly ? "" : budgetChips("SW.plan=null;SYN.groups=null;")}
    ${kept.length ? `<div class="small" style="margin-top:10px"><span class="muted">Always keep (tap to undo):</span> ${kept.map(n => `<button class="btn text small" onclick="swUnkeep(${esc(JSON.stringify(n))})">${esc(cpShort(n))} ${icon("close", "s")}</button>`).join("")}</div>` : ""}</div>`;
  const done = SW.done.length ? `<div class="card-s" style="margin-top:10px"><div class="t" style="text-align:left">Done so far</div><div class="divs">${SW.done.map((u, k) => `<div class="row" style="padding:6px 0"><span class="grow small">${u.out ? esc(u.out.name) : ""}${u.out && u.add ? " → " : ""}${u.add ? `<b>${esc(u.add)}</b>` : u.out ? " taken out" : ""}</span><button class="btn text small" onclick="swUndo(${k})">Undo</button></div>`).join("")}</div></div>` : "";
  if (SW.busy || !SW.plan) return head + done + `<div class="empty"><span class="spinner"></span> <span id="swnote">${esc(SW.note)}</span></div>`;
  if (SW.err) return head + done + `<div class="empty">Couldn't work out swaps right now: ${esc(SW.err)}<br><button class="btn tonal small" style="margin-top:10px" onclick="SW.plan=null;redraw()">Try again</button></div>`;
  // counts as the deck stands now, so every swap made here moves them
  const now = ftBalance(d, cs, SW.G, SW.BAL.B), R = deckRead(cs), W = winPlan(R, SW.G); now.plan = workCount(R.main.concat(R.cmdRows));
  const tile = (k, v, label, note, st = "") => `<button class="swb ${st}" onclick="swWho('${k}')" title="See which cards">${`<b>${v}</b><span>${esc(label)}</span>${note ? `<small>${note}</small>` : ""}`}</button>`;
  const bal = `<div class="card-s" style="margin-top:10px"><div class="t" style="text-align:left">Your balance <span class="muted small">vs. Bracket ${now.B === 5 ? "5 (cEDH)" : now.B} decks</span></div><div class="swbal">${now.rows.filter(r => r.k !== "tutor" && (r.k !== "counter" || r.v)).map(r => r.k === "lands" ? `<div class="swb ${r.st}"><b>${r.v}</b><span>${esc(r.label)}</span><small>${r.st === "low" ? "low · " : r.st === "high" ? "high · " : ""}${r.lo}–${r.hi}</small></div>` : tile(r.k, r.v, r.label, `${r.st === "low" ? "low · " : r.st === "high" ? "high · " : ""}${r.lo}–${r.hi}`, r.st)).join("")}</div>
    ${SW.G.cedh ? "" : `<div class="t" style="text-align:left;margin-top:16px">How it wins <span class="muted small">by ${esc(W.how)}${W.world ? ` · theme: ${esc(W.world.label)}` : ""}</span></div><div class="swbal">${Object.keys(WP_LABEL).filter(k => W.fight >= 0.5 || ["finish", "clear", "protect"].includes(k)).map(k => tile(k, now.plan[k] || 0, WP_LABEL[k])).join("")}</div>`}
    <div class="muted small" style="margin-top:10px">Tap a number to see the cards. One card can count in several.</div></div>`;
  const notes = [!SW.combosOk && "The combo check didn't answer, so look out for combo pieces before you cut.", Sync.partial() && "Your library is still downloading, so some cards you own may be missing here.",
    SW.unread && `${SW.unread.toLocaleString()} of your cards couldn't be looked up this time.`, SW.missed && "Some searches didn't go through, so there may be better cards than these.",
    SW.BAL.part && "This deck isn't finished yet. Rough draft is better for filling it up; these are the clearest changes so far.", SW.G.cedh && "This deck wins with its combo, so only real gaps are suggested. Fine tune has tutors, protection and fast mana."].filter(Boolean);
  const live = SW.plan.list.filter(s => !s.gone && (s.kind === "cut" || swIn(s)));
  DV.res = live.flatMap(s => [s.out?.cd, swIn(s)?.c]).filter((c, k, xs) => c && xs.findIndex(x => x?.id === c.id) === k);
  const secs = SW_SECS.map(([kind, cls, title, sub]) => { const xs = live.filter(s => s.kind === kind); if (!xs.length) return "";
    const show = SW.open[kind] || kind === "cut" ? xs : xs.slice(0, 4);
    return `<div class="bsec ${cls}" style="margin-top:22px">${title} <span class="bn">${xs.length}</span><div class="bsub">${esc(sub({ n: Math.max(0, now.size - deckTarget(d)) }))}</div></div>${show.map(s => swCard(s, d, now)).join("")}${xs.length > 4 && kind !== "cut" ? `<button class="btn text small" onclick="SW.open['${kind}']=${!SW.open[kind]};redraw()">${SW.open[kind] ? "Show fewer" : `Show ${xs.length - 4} more`}</button>` : ""}`; }).join("");
  const none = live.length ? "" : `<div class="empty">${SW.done.length ? "That's all of them." : SW.ownOnly ? "Nothing you own is a clear upgrade here." : "No clear swaps: the deck's balance looks good and every card has a reason to be there."}</div>`;
  return head + (notes.length ? `<div class="small muted" style="margin:10px 4px">${notes.map(esc).join("<br>")}</div>` : "") + bal + done + secs + none
    + (SW.done.length ? `<button class="btn tonal" style="margin-top:18px" onclick="SW.plan=null;redraw()">Look again with these changes</button>` : "");
}

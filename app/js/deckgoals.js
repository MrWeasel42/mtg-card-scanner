/* What the deck is about, in the user's own say (Suggest tab). The app reads the deck and proposes themes; here the
   user picks 1–3 main and 1–3 sub themes, rules themes out, builds around a single card, or types it in plain words.
   Rough draft, Fine tune and Swaps all follow it. Saved with the deck (decks.goals), so it syncs to every device:
     { main: [ids], sub: [ids], off: [ids], fix: [ids], skip: [card names],
       note: what was typed, said: what the typed words put where (so re-reading an edited text replaces it) }   ids: "p1", "type:Wraith", "card:Nazgûl"
   No main list = automatic: the app's own pick.
   The text box is read by the rules below, on the device: theme names, creature types, the deck's own cards, "main / sub /
   don't want", and common complaints ("I run out of cards"). Most people don't say "main" or "sub": they say what the deck
   does and how it wins, so a theme without a role gets a best guess (goalGuess), shown with the words it came from and
   one tap to change. */
"use strict";

const GOAL_MAX = 3;
const GOAL = { deck: null, draft: "", got: null };
const goalsOf = did => (did && Store.get("decks", did)?.goals) || {};
const gName = r => r.c.name.split(" // ")[0];
const gUniq = rs => [...new Map(rs.map(r => [r.c.name, r])).values()];
const gQty = rs => rs.reduce((s, r) => s + (r.c.qty || 1), 0);

/** Themes that are only used when the user asks for them (too common, or too loose, to announce on their own). */
const lateWant = id => ({ give: (t, cd) => WANT[id].feed(t, cd), use: (t, cd) => !!WANT[id].pay(t, cd) });
const ASK_THEMES = [
  { id: "discard", label: "Discard", gv: "makes players discard", uv: "gets paid for it", gl: "discard cards", ul: "discard payoffs", ...lateWant("discard"),
    gq: [["more", "More discard", "more cards out of their hands", `(o:"each opponent discards" or o:"target player discards" or o:"each player discards")`]],
    uq: [["pay", "Discard payoffs", "gets paid each time someone discards", `(o:"opponent discards" or o:"player discards") (o:whenever or o:"no cards in hand")`]] },
  { id: "m1", label: "-1/-1 counters", gv: "puts -1/-1 counters out", uv: "gets paid for them", gl: "-1/-1 counter makers", ul: "-1/-1 counter payoffs", ...lateWant("m1"),
    gq: [["more", "More -1/-1 counters", "shrinks their board", `(o:"-1/-1 counter" or keyword:wither)`]],
    uq: [["pay", "-1/-1 counter payoffs", "rewards each counter", `o:"-1/-1 counter" (o:whenever or o:"for each" or o:proliferate)`]] },
  { id: "combat", label: "Attacking & extra combats", gv: "attacks often", uv: "gets paid for attacking", gl: "attack helpers", ul: "attack payoffs", give: t => WANT.attack.feed(t), use: t => WANT.attack.pay(t),
    gq: [["extra", "Extra combats and haste", "more attacks, more triggers", `(o:"additional combat phase" or o:"creatures you control have haste" or o:"creatures you control gain haste")`]],
    uq: [["pay", "Attack payoffs", "triggers when you attack", `(o:"whenever a creature you control attacks" or o:"whenever you attack" or o:"whenever one or more creatures you control attack" or o:"whenever one or more creatures you control deal combat damage")`]] },
  { id: "mill", label: "Mill", gv: "mills opponents", uv: "gets paid for full graveyards", gl: "mill cards", ul: "mill payoffs",
    give: t => /(opponent|player)s? mills?/.test(t), use: t => /opponents?' graveyards?|cards? (are|is) put into an opponent's graveyard|opponent's graveyard/.test(t),
    gq: [["more", "More mill", "empties their libraries", `(o:"each opponent mills" or o:"target player mills" or o:"target opponent mills")`]],
    uq: [["pay", "Mill payoffs", "uses what's in their graveyards", `(o:"opponent's graveyard" or o:"opponents' graveyards")`]] },
  { id: "legends", label: "Legends", gv: "plays lots of legends", uv: "gets paid for them", gl: "legends", ul: "legend payoffs", give: (t, cd) => /Legendary/.test(cd.typeLine || ""), use: t => /legendary (creature|permanent|spell)s?/.test(t),
    gq: [["more", "Strong legends", "more legends for your payoffs", `t:legendary t:creature`]],
    uq: [["pay", "Legend payoffs", "rewards your legends", `(o:"legendary creatures you control" or o:"legendary spell" or o:"legendary permanent")`]] },
  { id: "walkers", label: "Planeswalkers", gv: "plays planeswalkers", uv: "uses them better", gl: "planeswalkers", ul: "planeswalker payoffs", give: (t, cd) => /Planeswalker/.test(cd.typeLine || ""), use: t => /planeswalkers? you control|loyalty (abilit|counter)|proliferate/.test(t),
    gq: [["more", "More planeswalkers", "another planeswalker", `t:planeswalker`]],
    uq: [["pay", "Planeswalker payoffs", "more loyalty, more activations", `(o:"planeswalkers you control" or o:"loyalty abilities" or o:proliferate)`]] },
  { id: "big", label: "Big creatures", gv: "plays big creatures", uv: "gets them out or pays them off", gl: "big creatures", ul: "ways to use them",
    give: (t, cd) => ftCreature(cd) && ((cd.manaValue || 0) >= 6 || ftNum(cd.power) >= 6), use: t => /with power (4|5) or greater|cast a creature spell with mana value|creature spells you cast cost|creature cards? from your hand onto the battlefield|equal to (its|the greatest) power/.test(t),
    gq: [["more", "More big creatures", "big threats worth the mana", `t:creature mv>=6`]],
    uq: [["pay", "Cheat or pay them off", "gets big creatures out early, or rewards having them", `(o:"creature card from your hand onto the battlefield" or o:"creature spells you cast cost" or o:"power 4 or greater" or o:"greatest power among")`]] },
].concat(PLAYSTYLES.map(p => ({ ...p, style: true }))).map(t => ({ spec: 1, ask: true, ...t, gq: t.gq.map(p => PAIR(...p)), uq: t.uq.map(p => PAIR(...p)) }));

/** Things a deck can be told to get better at, whatever its themes. */
const FIXES = {
  draw: { label: "More card draw", why: "so you stop running out of cards", q: () => BAL_Q.draw, test: t => DO.draw(t) },
  ramp: { label: "Faster mana", why: "gets your plan going sooner", q: () => BAL_Q.ramp, test: (t, cd) => ROLES[0].test(t, cd) },
  removal: { label: "More removal", why: "answers for the threats that beat you", q: () => BAL_Q.removal, test: (t, cd) => ROLES[2].test(t, cd) },
  wipe: { label: "More board wipes", why: "a reset button when the table gets ahead", q: () => BAL_Q.wipe, test: (t, cd) => ROLES[3].test(t, cd) },
  counter: { label: "More counterspells", why: "stops the spells you can't answer later", q: () => BAL_Q.counter, test: (t, cd) => DO.counter(t, cd) },
  protect: { label: "Protect my board", why: "keeps your key cards alive, or gets them back", q: () => `(o:"creatures you control gain indestructible" or o:"creatures you control have hexproof" or o:"gains indestructible" or o:"gains hexproof" or o:"has hexproof" or o:"has shroud" or o:"phase out") -t:land`,
    test: t => /(has|have|gains?|gets?) [^.]*(hexproof|shroud|indestructible|protection from)|phases? out/.test(t) },
  evade: { label: "Get damage through", why: "so you stop getting blocked", q: () => `(o:"can't be blocked" or o:"creatures you control have flying" or o:"creatures you control gain flying" or o:"creatures you control have trample" or o:"creatures you control gain trample" or o:"creatures you control have menace") -t:land`,
    test: t => /can't be blocked|(have|has|gains?) [^.]*(flying|trample|menace|shadow|horsemanship)/.test(t) },
  finish: { label: "Close out games", why: "turns a lead into a win", q: () => `(o:"additional combat phase" or o:"creatures you control get +" or o:"creatures you control gain double strike" or o:"each opponent loses" or o:"you win the game") -t:land mv>=3`,
    test: t => /additional combat phase|creatures you control get \+|double strike|each opponent loses|you win the game/.test(t) },
  life: { label: "More lifegain", why: "harder to kill, so you stay in the game longer", q: () => BAL_Q.life, test: t => lifeOf(t) >= 0.5 },
  curve: { label: "Cheaper cards (mana value 4 or less)", why: "less stuck in your hand" },
};

/* ---------- themes made to order: a creature type, or a single card ---------- */
const typePl = ty => ({ Mouse: "Mice", Ox: "Oxen", Fungus: "Funguses", Elf: "Elves", Dwarf: "Dwarves", Wolf: "Wolves", Werewolf: "Werewolves" })[ty]
  || (/(folk|Eldrazi|Fish|Samurai|Moonfolk)$/.test(ty) ? ty : /[^aeiou]y$/.test(ty) ? ty.slice(0, -1) + "ies" : /(s|x|ch|sh)$/.test(ty) ? ty + "es" : ty + "s");
function typalTheme(ty) {
  const s = ty.toLowerCase(), pl = typePl(ty), p = pl.toLowerCase(), one = `(?:${s}|${p})`;
  const use = new RegExp(`\\b${one}( creatures?| cards?| permanents?)? you control|\\b(other|each|another|all) ${one}\\b|\\b${s} (creature )?(spells?|cards?)\\b|whenever (a|an|one or more) ${one}\\b|of the chosen type|shares? a creature type`);
  const line = new RegExp(`\\b${ty}\\b`), token = new RegExp(`create[^.]*\\b${one}\\b[^.]*tokens?|amass ${p}\\b`);
  return { id: "type:" + ty, type: ty, label: pl, spec: 1.4, give: (t, cd) => line.test((cd.typeLine || "").split(" // ")[0]) || token.test(t) || /\bchangeling\b/.test(t), use: t => use.test(t),
    gv: `plays a lot of ${pl}`, uv: "pays them off", gl: `cards that are or make ${pl}`, ul: `${pl} payoffs`,
    gq: [PAIR("more", `More ${pl}`, `another ${ty}`, `(t:"${ty}" or (o:create o:"${ty} creature token")) -t:land`, true)],
    uq: [PAIR("lord", `${ty} payoffs`, `rewards your ${pl}`, `(o:"${pl} you control" or o:"${ty} you control" or o:"${ty} spells" or o:"other ${pl}")`),
         PAIR("any", "Payoffs for any type", `name ${ty} and it works for all of them`, `(o:"chosen type" (o:"creatures you control" or o:"spells" or o:"whenever")) -t:land`)] };
}
/** The part of a card that DOES something over and over (triggers and activated abilities). Keywords it simply has, like
    deathtouch, are left out: nine Nazgûl don't make a deck about deathtouch. */
const trigText = (t, cd) => isType(cd, /Instant|Sorcery/) ? t : t.split("\n").filter(l => /\b(when|whenever|at the beginning)\b|^[^"]{1,60}:|^[ivx, ]+ —/.test(l)).join("\n");
const CARD_SKIP = new Set(["etb", "spell", "art", "ench", "eq", "altwin", "counter", "crown"]);
/** What a single card wants (its payoffs) and what it makes, from its rules text. */
function cardReads(row, R) {
  const types = R.types ||= ftTypes(R.rows), trig = trigText(row.t, row.cd);
  const wants = WANTS.map(w => ({ w, p: (row.cmd || !w.cmdOnly) && w.pay(row.t, row.cd, types) })).filter(x => x.p).map(x => ({ ...x, p: x.p === true ? null : x.p }));
  const makes = THEMES.filter(th => !CARD_SKIP.has(th.id) && trig && th.give(trig, row.cd));
  const ids = [...new Set([...wants.filter(x => x.w.id === "typal").map(x => "type:" + x.p), ...makes.map(m => m.id).filter(id => id !== "ring"), ...wants.flatMap(x => x.w.th).filter(id => id !== "typal" && THEME_BY[id]), ...makes.map(m => m.id)])];
  return { wants, makes, ids };
}
function cardTheme(row, R) {
  const { wants, makes } = cardReads(row, R), nm = cpShort(row.c.name), many = (R.copies.get(row.c.name) || 1) >= 3 && !isType(row.cd, /Legendary/) && ftCreature(row.cd);
  const lab = x => typeof x.w.label === "function" ? x.w.label(x.p) : x.w.label, isIt = cd => cd.name === row.c.name;
  const copy = t => many && /cop(y|ies) of (target|a|another|that|up to one)[^.]*creature|that's a copy of/.test(t);
  const gq = wants.map(x => PAIR("w-" + x.w.id, `${nm} wants: ${lab(x)}`, `each one makes ${nm} do more`, x.w.q(x.p), true));
  const uq = makes.slice(0, 3).map(m => PAIR("m-" + m.id, `${m.label}: ${m.uq[0].label.toLowerCase()}`, `builds on what ${nm} does`, m.uq[0].q));
  if (many) uq.push(PAIR("copy", `Copy ${nm}`, `one more ${nm} past the ones you can run`, `o:"that's a copy of" (o:"creature you control" or o:"target creature")`));
  if (gq.length + uq.length < 2) gq.push(PAIR("safe", `Keep ${nm} safe`, "protection for the card the deck is built around", ROLES.find(r => r.id === "protect").q));
  return { id: "card:" + row.c.name, card: row.c.name, label: nm, spec: 1.5, reads: { wants: wants.map(lab), makes: makes.filter(m => !wants.some(x => x.w.id === m.id)).map(m => m.label) },
    give: (t, cd) => !isIt(cd) && wants.some(x => x.w.feed(t, cd, x.p)), use: (t, cd) => !isIt(cd) && (makes.some(m => m.use(t, cd)) || copy(t)),
    gv: `feeds ${nm}`, uv: `builds on what ${nm} does`, gl: `cards that feed ${nm}`, ul: `cards that build on it`, gq, uq };
}

/* ---------- the picks, matched to the deck ---------- */
/** One theme measured against the deck: who makes it, who uses it. */
function themeStat(R, th) {
  const pop = r => r.cd.edhrecRank ?? 99999, side = f => R.main.filter(r => f(r.t, r.cd)).sort((a, b) => pop(a) - pop(b));
  const g = side(th.give), u = side(th.use), cg = R.cmdRows.some(r => th.give(r.t, r.cd)), cu = R.cmdRows.some(r => th.use(r.t, r.cd));
  // copies of one card count once, unless the theme is what that card is there for
  const eff = xs => gUniq(xs).reduce((s, r) => s + (R.focus?.name === r.c.name && R.focus.ids.includes(th.id) ? Math.min(R.copies.get(r.c.name), 10) : 1), 0);
  return { th, g, u, gn: gQty(g), un: gQty(u), ge: eff(g), ue: eff(u), cg, cu, n: gQty([...new Set(g.concat(u))]) };
}
function goalTheme(R, id) {
  const have = R.themes.find(t => t.th.id === id); if (have) return have;
  R.made ||= new Map(); if (R.made.has(id)) return R.made.get(id);
  const [k, v] = [id.slice(0, 5), id.slice(5)]; let th = THEME_BY[id] || ASK_THEMES.find(t => t.id === id);
  if (k === "type:") th = typalTheme(v);
  if (k === "card:") { const row = R.rows.find(r => r.c.name === v); th = row && cardTheme(row, R); }
  const e = th ? themeStat(R, th) : null; R.made.set(id, e); return e;
}
/** The themes in play: the user's, or the app's own pick. steer = they should outrank the app's general reading. */
function goalPicks(R) {
  const G = R.goals || {}, off = new Set(G.off || []), get = ids => (ids || []).map(id => goalTheme(R, id)).filter(Boolean);
  if (G.main?.length || G.sub?.length) return { main: get(G.main), sub: get(G.sub), off, auto: false, steer: true };
  const ids = R.themes.map(t => t.th.id).filter(id => !off.has(id)), focus = (R.focus?.ids || []).filter(id => ids.includes(id)).slice(0, 2);
  const main = focus.length ? focus : ids.slice(0, 1), sub = ids.filter(id => !main.includes(id)).sort((a, b) => (R.focus?.ids.includes(b) ? 1 : 0) - (R.focus?.ids.includes(a) ? 1 : 0)).slice(0, 1);
  return { main: get(main), sub: get(sub), off, auto: true, steer: !!R.focus || off.size > 0 };
}
/** How well a card fits the picked themes. Something plenty of the deck already does counts for less. */
function goalFit(P, t, cd) {
  let s = 0, seed = 0; const hits = [];
  for (const [list, w] of [[P.main, 1], [P.sub, 0.5]]) for (const e of list) {
    const u = e.th.use(t, cd), g = !u && e.th.give(t, cd); if (!u && !g) continue;
    // a playstyle the deck hardly has yet starts with the cards that ARE the plan (stax pieces, Vehicles); payoffs count once there's something to pay off
    const few = e.th.style && e.gn < 12, full = e.th.style ? Math.min(1, (e.gn + 4) / 12) : 1;
    s += w * Math.max(u ? 1.2 * full : 0, g || (few && e.th.give(t, cd)) ? (few ? 1.4 : Math.min(1, 15 / Math.max(1, e.gn))) : 0); hits.push(e.th.label);
    if (!P.auto && e.gn < 12 && e.th.give(t, cd)) seed += w * (1 - e.gn / 12);       // a theme the user picked that the deck doesn't really have yet: the cards that would start it
  }
  return { s, hits, seed };
}
/** Does this want (Fine tune) belong to that theme? */
function wantIn(I, id) {
  if (id.startsWith("type:")) return I.w.id === "typal" && I.p === id.slice(5);
  if (id.startsWith("card:")) return I.payoffs.some(r => r.c.name === id.slice(5));
  return I.w.th.includes(id) || !!ASK_THEMES.find(t => t.id === id)?.wants?.includes(I.w.id);
}
function wantPri(I, P) {
  if (!P.steer) return 1;
  if (P.main.some(e => wantIn(I, e.th.id))) return 2;
  if (P.sub.some(e => wantIn(I, e.th.id))) return 1.4;
  return [...P.off].some(id => wantIn(I, id)) ? 0.15 : P.auto ? 1 : 0.6;
}
/** The wants a new card feeds. A card that has you choose ONE creature type only helps one tribe, so only the best counts. */
function wantFed(list, t, cd) {
  const fed = list.filter(I => I.w.feed(t, cd, I.p)); if (!/choose a creature type|chosen type/.test(t)) return fed;
  const best = fed.filter(I => I.w.id === "typal").sort((a, b) => b.weight * b.pri - a.weight * a.pri)[0]; return fed.filter(I => I.w.id !== "typal" || I === best);
}
const goalKey = did => { const { note, said, ...g } = goalsOf(did); return JSON.stringify(g); };
/** Search limits that come from what the user said. */
const goalBase = did => goalsOf(did).fix?.includes("curve") ? "mv<=4" : "";
/** Searches for the picked themes themselves (Fine tune and Swaps look wider with these), main themes first. */
const goalQs = (P, n = 6) => { const by = [...P.main, ...P.sub].map(e => (e.un < e.gn ? [...e.th.uq, ...e.th.gq] : [...e.th.gq, ...e.th.uq]).map(p => p.q)), out = [];
  for (let k = 0; k < 4; k++) for (const qs of by) if (qs[k]) out.push(qs[k]); return [...new Set(out)].slice(0, n); };

/* ---------- changing them ---------- */
function goalsSave(did, g) {
  for (const k of ["main", "sub", "off", "fix", "skip"]) if (g[k] && !g[k].length) delete g[k];
  Store.save("decks", { ...Store.get("decks", did), goals: g }); goalsChanged();
}
function goalsChanged() { SYN.groups = null; SYN.plan = null; FT.cands = null; FT.theme = null; SW.plan = null; SYN.open = {}; }
/** The picks on screen as plain lists, so the first change starts from what the user is looking at. */
function goalsNow(did, R) { const g = JSON.parse(JSON.stringify(goalsOf(did))), P = goalPicks(R); g.main = P.main.map(e => e.th.id); g.sub = P.sub.map(e => e.th.id); return g; }
/** Put a theme in a slot (main | sub | off | null = nowhere). False when the slot is full. */
function goalPut(g, id, slot) {
  if (slot && slot !== "off" && !(g[slot] || []).includes(id) && (g[slot] || []).length >= GOAL_MAX) return false;
  for (const k of ["main", "sub", "off"]) if (k !== slot || !(g[k] || []).includes(id)) g[k] = (g[k] || []).filter(x => x !== id);
  if (slot && !g[slot].includes(id)) g[slot].push(id);
  return true;
}
const goalRead = () => deckRead(deckCards(DV.id));
function goalSet(id, slot) {
  const g = goalsNow(DV.id, goalRead());
  if (!goalPut(g, id, slot)) { toast(`You already have ${GOAL_MAX} ${slot} themes. Take one off first.`); return; }
  goalsSave(DV.id, g); redraw();
}
async function goalTap(id) {
  const R = goalRead(), P = goalPicks(R), e = goalTheme(R, id); if (!e) return;
  const at = P.main.includes(e) ? "main" : P.sub.includes(e) ? "sub" : P.off.has(id) ? "off" : "";
  const k = await menu(e.th.label, [at !== "main" && ["main", "star", "Make it a main theme"], at !== "sub" && ["sub", "add", "Make it a sub theme"], at !== "off" && ["off", "remove", "Not what this deck is about"], at && ["none", "close", at === "off" ? "Allow it again" : "Take it off"]].filter(Boolean));
  if (k) goalSet(id, k === "none" ? null : k);
}
function goalFixOff(k) { const g = goalsNow(DV.id, goalRead()); if (goalPicks(goalRead()).auto) { delete g.main; delete g.sub; } g.fix = (g.fix || []).filter(x => x !== k); GOAL.got = null; goalsSave(DV.id, g); redraw(); }
function goalSkipOff(n) { const g = JSON.parse(JSON.stringify(goalsOf(DV.id))); g.skip = (g.skip || []).filter(x => x !== n); goalsSave(DV.id, g); redraw(); }
function goalReset() { GOAL.got = null; GOAL.draft = ""; goalsSave(DV.id, {}); toast("Back to the app's own reading of the deck."); redraw(); }

/** Every creature type in Magic, for decks that want one they don't run yet. Kept on the device. */
let CTYPES = null;
async function goalTypes() {
  if (CTYPES) return CTYPES;
  const kept = await Store.cacheGet("creature-types").catch(() => null); if (kept?.length) CTYPES = kept;
  else { const r = await Cards.api("/catalog/creature-types").catch(() => null); if (r?.data?.length) { CTYPES = r.data; Store.cacheSet("creature-types", CTYPES); } }
  return CTYPES || [];
}
/** "+ Add": themes found in the deck, typal, every playstyle by group, the deck's own cards; typing searches all of it by any name. */
function goalAdd(slot) {
  const R = goalRead(), P = goalPicks(R), taken = new Set([...P.main, ...P.sub].map(e => e.th.id)), pop = r => r.cd.edhrecRank ?? 99999, cardsN = n => n ? `${n} card${n === 1 ? "" : "s"}` : "";
  const nick = t => t.label + (THEME_NICK[t.id] ? ` (${THEME_NICK[t.id]})` : "");
  let typal = false;
  const all = new Map([...THEMES, ...ASK_THEMES].map(t => [t.id, { id: t.id, l: nick(t), n: goalTheme(R, t.id).n, aka: [THEME_AKA[t.id], t.aka].filter(Boolean).join(", ") }]));
  const found = R.themes.map(t => ({ id: t.th.id, l: nick(t.th), n: t.n })), isFound = new Set(found.map(x => x.id));
  const cards = gUniq(R.rows.filter(r => !isType(r.cd, /Land/))).sort((a, b) => (R.copies.get(b.c.name) >= 3) - (R.copies.get(a.c.name) >= 3) || b.cmd - a.cmd || pop(a) - pop(b)).map(r => ({ id: "card:" + r.c.name, l: gName(r), note: R.copies.get(r.c.name) > 1 ? `${R.copies.get(r.c.name)} copies` : r.cmd ? "commander" : "" }));
  // creature types: the ones in the deck first (with how many), then every other one
  const count = new Map(); for (const r of R.rows) if (/Creature|Kindred|Tribal/.test(r.cd.typeLine || "")) for (const ty of ((r.cd.typeLine || "").split(" // ")[0].split(" — ")[1] || "").split(" ").filter(Boolean)) count.set(ty, (count.get(ty) || 0) + (r.c.qty || 1));
  const types = () => [...[...count].sort((a, b) => b[1] - a[1]).map(x => x[0]), ...[...(R.types ||= ftTypes(R.rows))].map(x => x[1]).concat(CTYPES || []).sort()].filter((ty, k, xs) => xs.indexOf(ty) === k).map(ty => ({ id: "type:" + ty, l: typePl(ty), n: count.get(ty) || 0, aka: ty }));
  const chip = x => `<button class="chip" data-id="${esc(x.id)}"${x.aka ? ` title="${esc(x.aka)}"` : ""}>${esc(x.l)}${x.n ? ` <small>${x.n}</small>` : ""}</button>`;
  const line = x => `<div class="mi" data-id="${esc(x.id)}"><span class="grow">${esc(x.l)}${x.aka && !x.id.startsWith("type:") ? `<br><span class="muted small">${esc(x.aka)}</span>` : ""}</span><span class="muted small" style="white-space:nowrap">${esc(x.note ?? (x.id.startsWith("type:") ? cardsN(x.n) || "creature type" : cardsN(x.n)))}</span></div>`;
  const sec = (t, xs, as) => xs.length ? `<div class="hd" style="margin:16px 0 6px">${esc(t)}</div>${as === chip ? `<div class="chips">${xs.map(chip).join("")}</div>` : xs.map(line).join("")}` : "";
  const typalChip = `<button class="chip" data-typal="1" title="tribal: a deck about one creature type">Typal / tribal: pick a creature type…</button>`;
  const list = q => {
    const f = foldText(q.trim()), free = xs => xs.filter(x => !taken.has(x.id)), hit = xs => free(xs).filter(x => foldText(x.l + " " + (x.aka || "")).includes(f)).sort((a, b) => foldText(b.l).includes(f) - foldText(a.l).includes(f));
    if (typal) return `<button class="btn text small" data-typal="0" style="padding:4px 0">← All playstyles</button>` + (sec("In this deck", hit(types().filter(x => x.n)), chip) + sec("Every creature type", hit(types().filter(x => !x.n)), chip) || `<div class="empty small">No creature type called that.</div>`);
    if (!f) return sec("Found in this deck", free(found), chip) + `<div class="hd" style="margin:16px 0 6px">One creature type</div><div class="chips">${typalChip}</div>` + THEME_GROUPS.map(([t, ids]) => sec(t, free(ids.map(id => all.get(id)).filter(x => !isFound.has(x.id))), chip)).join("") + sec("Build around a card (type to find any)", free(cards).slice(0, 6), chip);
    const tw = f.length > 1 && ["typal", "tribal", "creature type"].some(w => w.startsWith(f));
    return (tw ? `<div class="chips" style="margin-top:14px">${typalChip}</div>` : "") + sec("Themes", hit([...found.filter(x => !all.has(x.id)), ...all.values()]).filter(x => !x.id.startsWith("type:")), line) + sec("Creature types", hit(types()).slice(0, 12), line) + sec("Build around a card", free(cards).filter(x => foldText(x.l).includes(f)).slice(0, 20), line)
      || `<div class="empty small">Nothing called that. Try a theme, a creature type, or a card in this deck.</div>`; };
  const d = sheet(`<div class="shead" style="margin:-14px -18px 12px">${slot === "main" ? "Add a main theme" : "Add a sub theme"}</div><input id="goalq" placeholder="Theme, creature type, or a card in the deck" autocomplete="off"><div class="menu" id="goall">${list("")}</div>`,
    e => { const t = e.target.closest("[data-typal]"), m = e.target.closest("[data-id]");
      if (t) { typal = t.dataset.typal === "1"; const i = d.querySelector("#goalq"); i.value = ""; i.placeholder = typal ? "Which creature type?" : "Theme, creature type, or a card in the deck"; show(); if (!PHONE) i.focus(); d.querySelector(".box")?.scrollTo?.(0, 0); }
      else if (m) { closeSheet(); goalSet(m.dataset.id, slot); } });
  const show = () => { const l = d.querySelector("#goall"), i = d.querySelector("#goalq"); if (l) l.innerHTML = list(i.value); };
  d.querySelector("#goalq")?.addEventListener("input", show); if (!PHONE) d.querySelector("#goalq")?.focus(); goalTypes().then(show);
}

/* ---------- plain words ---------- */
const SAY_THEMES = [
  // how people say it without the theme's name; the more exact ones first
  ["altwin", /(draw|deck|mill)(ing)? (out )?(my|the|our|its?) (whole|entire|full|own) (deck|library)|deck(ing)? myself|draw(ing)? myself out|draw(ing)? out my (deck|library)|lab(oratory)? ?man(iac)?s?\b|empty(ing)? (my )?library|no (cards|library) left in my (deck|library)|self[- ]mill win|thassa'?s? oracle|\bthoracle\b/],
  ["gyard", /mill(ing)? (myself|my own \w+)/], ["turns", /(take|taking|chain\w*|get|keep taking) (all (of )?the |infinite |extra |more |a bunch of |a ton of |lots of |so many )turns/],
  ["cascade", /for (free|nothing|0|zero)\b|(makes?|making|are|is|be|become|cast|play|casting) [^,.]{0,30}\bfree\b(?! (up|to))|without (having to )?pay(ing)?|costs? (nothing|zero|0|no mana)/],
  ["counter", /counter(ing)? (everything|anything|their|all|whatever|any|stuff|things|it|what|opponents?'?|people|everyone|the important|important|big)|say(ing)? no\b|blue player|permission\b|counter ?spells?|\bcounter magic\b|countering/],
  ["ring", /\b(the )?ring(-| )?(tempt\w*|bearer)?\b(?! of)|tempt\w*/], ["m1", /[-−]1\/[-−]1( counters?)?|minus one counters?/], ["p1", /\+1\/\+1( counters?)?|plus (one|1) counters?|(?<!-1 |flood |poison |lore |energy |charge )\bcounters\b(?! (everything|their|my|all|it|that|any|stuff|spells|things|what))/],
  ["voltron", /(load|loading|suit|suiting|pump|pumping|beef|beefing|power|powering) (\w+ )?(up )?(my commander|him|her|it|one (creature|guy)|the commander)|one[- ]?shot\w*|21 (commander )?damage|(put|stick|throw|slap|attach)\w* (\w+ ){0,3}(equipment|auras?|swords?|armor|weapons?) on/],
  ["pillow", /(nobody|no one|no body|they|people|opponents?|everyone) (can'?t|cannot|won'?t|don'?t|doesn'?t|can|wants? to|has to pay to) (attack|swing|hit|come)( at)? (at )?me|hid(e|ing) behind/],
  ["stax", /\block ?out\b|(nobody|no one|no body|they|people|opponents?|everyone) (can'?t|cannot|can) (\w+ )?(play|cast|do|draw|search|tutor|untap)( \w+)?|(slow|lock|shut)(ing|ting)? (everyone|everybody|them|people|the table|opponents?|others) (down|out|off)|(stop|keep|prevent)(ping|ing)? (\w+ )?(opponents?|people|everyone|them|players) from (playing|casting|doing|drawing|searching|tutoring)/],
  ["control", /\bstall(s|ing)?\b|never let (anything|them|anyone|people)|control(ling)? (the )?(board|game|table|pace|battlefield)|(answer|stop|remove|deal with|kill|bounce|destroy)(ing)? (everything|anything|whatever|all their|every threat|their (threats|stuff|creatures|board))|(always|hold(ing)?|have|keep) (up )?(an )?answers?/],
  ["steal", /steal\w*|theft|(taking|take|using|use|borrow\w*|play|playing|cast|casting) (their|(my )?opponents?'?s?|other people'?s?|everyone'?s?|everybody'?s?) (own )?(\w+ )?(cards?|creatures?|stuff|things|spells?|decks?|board|best \w+|commanders?|permanents?|graveyards?)|borrow\w*/],
  ["discard", /(make|making|force|forcing) (them|opponents?|everyone|people|everybody) (to )?discard|(empty|attack|rip|strip|destroy)\w* (up |apart )?(their|opponents?'?) hands?|hand (attack|destruction|disruption)/], ["mill", /mill(s|ing)? (them|everyone|everybody|opponents?|people|the table|their \w+)|(empty|run\w* out) (of )?their (library|libraries|decks?)/],
  ["landgy", /(because of|for each|for every|counts?|number of|equal to) (all )?(of )?(the |my )?(islands?|swamps?|mountains?|forests?|plains|lands)\b|lands? (\w+ )?(\w+ )?back\b( from (the|my) (graveyard|yard|bin))?|lands (in|into|to) (the|my) (graveyard|yard|bin)|lands? (back )?(from|out of) (the|my) (graveyard|yard|bin)|(recur|replay|reuse|sac|sacrific\w+|return\w*|bring\w* back) (\w+ )?(\w+ )?lands?|lots of lands in (the|my) (graveyard|yard)/],
  ["land", /land ?fall|lands matter|(extra|a lot of|lots of|tons of|a ton of|a bunch of|more|multiple|ton of|so many|all my|my) lands( (out|drops?|in(to)? play|on the battlefield|entering|per turn|a turn|each turn))?|lands? (drops?|entering|enters?|coming in|hitting)|(play|drop|put|get|dump|cheat)\w* (\w+ )?(\w+ )?lands|flood\w* (all |my |the )?(\w+ )?(lands?|islands?|permanents)|flood counters?/],
  ["sac", /(when|whenever|every time|each time|as) (my |a |any |all |other |\w+ )?(creatures?|things|stuff|guys|dudes|goblins|tokens|little \w+) (\w+ )?(die|dies|dying)|(kill|killing|eat|eating|feed|feeding|throw|throwing) (off )?(my own|away) ?\w*|sacrific\w*|\bsac\b|aristocrats?|death triggers?/],
  ["rean", /(bring|brings|bringing|get|gets|getting|put|puts|putting|pull|pulling|return|returning|cheat|cheating) [^,.]{0,40}(back to life|from (the|my|any|their|a) (graveyard|yard|dead)|out of (the|my|any) (graveyard|yard)|back (to|onto|into) (the )?(battlefield|play))|(bring|brings|bringing) [^,.]{0,24}\bback\b|from the dead|reanimat\w*|graveyards?|recursion|recur\w*/],
  ["tok", /\btokens?\b|go(ing|es)?[- ]wide|\bswarm\w*|(build|make|making|have|create|creating|building|get|getting|amass\w*) (up )?(an|a huge|a big|a massive|my|a giant|a whole) (\w+ )?army|flood(ing)? the board|(a bunch|lots|tons|a ton|a lot|hordes?|so many|an army) of (little |small |tiny |random |cheap )?(creatures|guys|dudes|goblins|bodies|minions|kobolds)/],
  ["wheels", /(everyone|everybody|each player|all players) (\w+ )?(discards?|throws?) (\w+ )?(their )?hands?|new hands?/],
  ["bigmana", /(a ton|tons|lots|a lot|loads|a bunch|so much|a shit ?load|infinite|crazy|insane|huge) ?(of|amounts? of)? mana\b|ramp(ing)? (hard|into|up|like( crazy| mad)?)|dump(ing)? (all )?(my )?mana|mana sink|\btron\b|urza lands/],
  ["colorless", /colou?rless/],
  ["big", /(big|huge|giant|massive|scary|large|enormous|gigantic|fat|beefy)( \w+)? (creatures?|guys?|stuff|things?|dudes?|monsters?|beaters?|boys?|bodies|bombs?|eldrazi|dragons?|threats?|idiots?)|sea (monsters?|creatures?)|fatt(y|ies)|stompy|(7|8|9|10|11|12)[- ]drops/],
  ["draw", /draw(ing|s)? (a |an )?(lot|lots|ton|tons|bunch|bunches|shit ?load|insane amount|ridiculous amount|load|loads|so many|extra|a million|more and more|all (the|my)|tons and tons)( of)?( the)?( \w+)?( cards?)?|draw(ing|s)? (\w+ )?(cards?|engine)|refill\w* my hand|card[- ]?(draw( engine)?|advantage)|keep(ing)? my hand full|full hand/],
  ["slug", /(hurt|damage|punish|bleed|ping)\w* (everyone|everybody|the (whole |entire )?table|all (of )?my opponents|each opponent)/], ["drain", /(make|making) (them|everyone|opponents?|everybody|people) loses? life|loses? life/], ["burn", /(throw|shoot|deal)\w* (\w+ )?(direct )?(damage|bolts?) (at|to) (the )?(face|faces|players|everyone)|(non-?combat|direct) damage/],
  ["storm", /\bcheerios?\b|(zero|0|free)[- ](mana|cost|drops?|cmc) (artifacts?|spells?|rocks?|creatures?)|(one|a single|1) (big |giant |huge )?turn\b/],
  ["combo", /\bturbo\b|ad naus(eam)?\b|go(ing|es)? infinite|combo(ing)? (off|out|them|people)|\bloop(s|ed|ing)?\b|assembl\w+|two[- ]card|combo pieces/],
  ["evas", /(sneak|slip|get)\w* (\w+ )?(past|through|by|around) (the |their |any )?block\w*|(can'?t|cannot) (be )?block(ed)?/],
  ["life", /life ?gain\w*|gain\w* (\w+ )?(\w+ )?(\w+ )?life|life ?total (really |super |very )?(high|huge|up)|lots of life/], ["clone", /(copy|copying|clone|cloning|cop(y|ies) of) (\w+ )?(creatures?|commanders?|permanents?|things|stuff|everything|him|her)/],
  ["copy", /cop(y|ying|ies) (of )?(my |the |all my |those |big |their )?(\w+ )?(spells?|instants?|sorcer\w+)/],
  ...PLAYSTYLES.map(t => [t.id, t.say]),                       // then by name: "treasure" before artifacts, "storm" before spells
  ["crown", /monarch|\bcrown\b/], ["etb", /blink\w*|flicker\w*|\betbs?\b|enter(s|ing)? (the battlefield|abilit\w+|triggers?)|when (they|it|creatures?|things|stuff) (come|comes|enter|enters)( in)?( into play)?/],
  ["spell", /spell ?slinger|instants?( (and|&|or|n) sorcer(y|ies|ys))?|sorcer(y|ies|ys)|(a bunch of|lots of|tons of|big|cheap|my|the|noncreature|cast\w*|sling\w*|many|all( of)? my)? ?(?<!free |counter )\bspells\b|\bcast(ing)? (stuff|things|a bunch|a lot|lots|tons)/],
  ["dt", /death ?touch\w*/], ["poison", /infect|poison|toxic/],
  ["art", /artifacts?/], ["ench", /enchantments?|enchantress/], ["eq", /equipments?|\bauras?\b/], ["discard", /(?<!i )discard\w*/],
  ["combat", /(?<!(they|people|opponents|everyone) |can'?t )\battack(ing|s|ers?)?\b(?! (on )?me)|combat( damage| steps?| phases?)?|extra combats?|aggro|aggressive\w*|\bswing(ing|s)?\b(?! (at|into) me)|beat(ing)? ?(down|face|sticks?|them down|people (down|up)|them up|face in)|(run|running|stomp|smash|trampl|steamroll|crush)(ing|e|ing)? (them|people|everyone|everybody|faces?|opponents|over \w+)( over)?|hit(ting)? (hard|people|them|face|players|everyone|opponents)|creature damage|\bhaste\b|turn\w* (\w+ )?(\w+ )?sideways/],
  ["mill", /\bmill(s|ed|ing)?\b/], ["legends", /\blegends?\b|legendary|legendaries/], ["walkers", /planeswalkers?|walkers\b|super ?friends/],
];
const SAY_FIX = [
  ["life", /(more|need|want|short on|not enough|add( \w+)?|some|handful of) (ways? to )?(gain(ing)? life|life ?gain)|die too (fast|quick\w*|early)|(get|gets|getting|got|i'?m|im) (always |usually |often )?(killed|knocked out|run over|beat down|focused|targeted|ganged up on|taken out|attacked)( \w+)?( (first|early|fast|quick\w*|all the time|right away|every game|a lot))?|\bi (always |usually |just )?die\b(?! on purpose)|(always |usually )?(the )?first (one )?(to die|out|dead)|(kill|kills|killing|target|targets|attack|attacks|focus) me\b|(gang|gangs|ganging) up on me|\barchenemy\b|life total (is )?(too )?low|stay (alive|in the game)|harder to kill/],
  ["counter", /(more|need|want|short on|not enough|add( \w+)?) counter ?(spells?|magic)/],
  ["wipe", /(more|need|want|short on|not enough|add( \w+)?) (board )?(wipes?|sweepers?)|(get|gets|getting|got) (overrun|swarmed)/],
  ["protect", /(keeps?|kept|always|constantly|just|gets?|getting) (on )?(dying|killed|removed|destroyed|exiled|countered|wiped|blown up)|\bdies? (to|too|right away|immediately|every|before)|(die|dies|lose|loses|losing|fold) [^.]*(board ?)?wipes?|(lose|losing|loses) (my|the) (whole )?(board|creatures|commander)|(get|gets|getting|got) (board )?wiped|can'?t (rebuild|recover)|\b(they|people|opponents?|everyone|everybody|someone|somebody|players) (\w+ )?(\w+ )?(kill|remove|remov|destroy|exile|exil|counter|wipe|wip|bounce|bounc|blow up|blow|steal)(s|es|ing)?( up)? (my|him|her|it|everything|all my|CMDR)\b|(no|without) protection|protect\w*|keep (it|them|him|her|my \w+) alive|after a (board ?)?wipe/],
  ["draw", /(run|runs|running|ran) (\w+ )?out of (cards?|gas|steam|stuff|things)|(empty|no cards? in|nothing in) (my )?hand|top ?deck(ing|ed)\b|(mana )?flood(ed|ing) out|mana flood\w*|too many lands|draw (nothing but|only|all) lands|never (have|draw|find|see|get) (\w+ )?(\w+ )?(pieces|cards|what i need)|(need|want|way|ways)[^,.]{0,20} refill|(more|need|want|short on|not enough|enough) (card[- ]?)?(draw|cards)\b(?! that)|draw more|hellbent/],
  ["ramp", /(too|so|really|super|bit|kinda|pretty|starts?( out| off)?|very|is) slow\w*|takes? (too long|forever|a while|a long time|ages|so long) to (get (going|started|set up|there|\w+ out)|set ?up|start|come online|do anything)|nothing to do (early|the first|until|on turn)|do(es)?(n'?t)? (do )?(nothing|anything|much) (early|the first|until (turn|late))|slow start|mana ?screw\w*|(not enough|more|need|short on|low on) (mana|lands?|ramp)|stuck on (\w+ )?(lands?|mana)|(?<!\bi )\bramp\b(?! (like|hard|into|a lot))|(get|gets|getting) (going|started|\w+ out) (faster|sooner|earlier|quicker)|speed (it|this) up|faster|can'?t afford/],
  ["removal", /(can'?t|cannot|don'?t|nothing to|no way to|struggle to|hard to) (\w+ )?(deal with|answer|handle|kill|remove|stop)|(more|need|want|short on|not enough) (removal|interaction|answers)/],
  ["evade", /(get|gets|getting|keeps?|always) (\w+ )?(chump )?blocked|(can'?t|cannot|don'?t|hard to) (get|connect|hit)( \w+)?( through)?\b(?= *(through|past|damage|$))|evasion|evasive|unblockable|damage through/],
  ["finish", /(can'?t|cannot|don'?t|never|struggle to|hard to|trouble) (\w+ )?(win|winning|close|closing|finish|finishing|end|seal)|(no|need|needs|want|more|better) (a )?(finishers?|win ?cons?|win conditions?|ways? to win)|games? (drags?|go(es)?|takes?) (on )?(too )?(long|forever)|close out|(fizzle|fizzles|peter|peters|runs? out of steam)\w*( out)?|never (actually )?(win|finish|get there)/],
  ["curve", /too expensive to (cast|play)|clunky|top[- ]heavy|high curve|lower (the |my )?curve|curve is (too )?high|stuck in (my )?hand|(can'?t|cannot) cast|costs? too much mana|cheaper to cast|too many (big|expensive) (cards|spells|things)/],
];
const SAY_OFF = /\b(don'?t|do not|dont|doesn'?t|not|no|never|stop|quit|less|fewer|without|ignore|skip|forget( about)?|hate|remove|drop(?! (a|an|giant|big|huge|my|massive|fat|some|out|down|lands|all|eldrazi|bombs?)\b)|instead of|rather than|enough with|avoid|over(?= \w+$))\b/g;
const SAY_OFF_POST = /coincidental\w*|incidental\w*|accident\w*|by chance|happens? to|(is|are|was|were)(n'?t| not) (the |a |really |my |what |why |part )|doesn'?t matter|don'?t matter|not important|(is|are)n'?t (that |really |very |so |super )?(important|a (big )?(thing|deal|priority)|relevant)|side effect|by-?product|for (flavor|fun|show)|(is|are) (just )?(there|filler|irrelevant)|can go\b|useless|pointless|sucks?\b|a waste|not (a|the|my) (theme|focus|point|plan)/;
const SAY_NOTTOP = /not (my |the |a )?(top|main|first|biggest|highest)( \w+)?( priority| theme| focus| goal)?|less important|lower priority/;
const SAY_MAIN = /\bmain(ly)?\b|focus\w*|whole (point|thing|idea)|whole deck (is|revolves|wants|does)|revolves? around|bread and butter|\bpoint of\b|built? around|building around|all about|is about|priorit\w*|primary|number one|#1|most important|\bcore\b|centered|center piece|centerpiece|first and foremost|star of/;
const SAY_SUB = /\bsub[- ]?(theme)?s?\b|secondary|second(ary)? theme|on the side|side theme|back ?up|minor|a little( bit)? of|some\b|supporting|bonus|also (like|have|want)/;
/* for the best guess: words that say how the deck wins, what's a fallback, and what's only helping */
const SAY_WIN = /\b(win|wins|winning|wing(?= with)|won|victory|lethal|kill|kills|killing|finish(er|es|ing)?|ends? (the|it|games?)|ending (the|it)|beat (them|everyone|people|the table)|take (people|everyone|them|the table) out|knock\w* (people|everyone|them) out|wincon|win con\w*|close (it|the game) out)\b/;
const SAY_ALT = /\b(sometimes|maybe|otherwise|alternat\w*|plan b|back ?up|fall ?back|if (that|it|this) (fails|doesn'?t)|if i (have to|need to|can'?t)|worst case|in a pinch|occasionally|every now and then|can also|could also|once in a while)\b/;
const SAY_HELP = /\b(help|helps|helping|support\w*|protect\w*|along the way|in the meantime|a few|a couple|a little|a bit|few|backed up by|buy time|stay alive|survive|throw in|sprinkle|keep me alive|set ?up)\b/;
const SAY_PLAN = /\b(supposed to|meant to|designed to|built to|made to|wants? to|tr(y|ies|ying) to|goal|plan|game ?plan|idea|aim|strategy|purpose|objective|like to|deck that|does is|what it does|basically|mostly|usually|mainly)\b/;
/** Misspelled theme words, one letter off: "sorcerys" and "graveyrad" are still clear. */
const SAY_WORDS = "graveyard graveyards sacrifice counterspell counterspells sorcery sorceries instants artifact artifacts enchantment enchantments equipment creature creatures planeswalker planeswalkers treasure treasures tokens lifegain voltron aristocrats reanimate landfall infinite library commander removal protection attacking opponents combat counters reanimator deathtouch spellslinger".split(" ");
function sayFix(w) {
  if (w.length < 6 || SAY_WORDS.includes(w)) return w;
  const near = v => { if (Math.abs(v.length - w.length) > 1 || v === w + "s" || w === v + "s" || v[0] !== w[0]) return false; let i = 0; while (i < v.length && v[i] === w[i]) i++;
    const a = v.slice(i), b = w.slice(i); return a.slice(1) === b || b.slice(1) === a || a.slice(1) === b.slice(1) || (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2)); };
  return SAY_WORDS.find(near) || w;
}
const SAY_FILLER = /^(yes|yeah|yep|no|ok|okay|well|so|like|please|thanks|thank you|bro|hey|hi|lol|idk|i think|i guess|in some way|probably|maybe|and|it|this|that|is|are|the|theres|there's|a lot( of)?|lots( of)?)+$/;

/** Read what the user typed. → { set: [[id, slot]], fix, skip, price, missed: [clauses] }. ctx: what names can be meant. */
function goalSay(text, R, { types = [], seen = [] } = {}) {
  const norm = s => foldText(s).replace(/[’‘`]/g, "'").replace(/[−–]/g, "-").replace(/[a-z]{6,}/g, sayFix).replace(/\b(is|are|does|do|did|ca|wo|was|has|have|could|should|would)nt\b/g, (m, v) => (v === "ca" ? "can" : v) + (v === "ca" ? "'t" : "n't")).replace(/\b(that|it|there|he|she)s\b(?! own)/g, "$1's");
  const cards = gUniq(R.rows).map(r => ({ id: "card:" + r.c.name, full: norm(gName(r)), short: norm(cpShort(r.c.name)), raw: gName(r), sure: r.cmd || R.copies.get(r.c.name) >= 3 || /Legendary/.test(r.cd.typeLine || "") })).filter(c => c.full.length > 2);
  const inDeck = new Map([...(R.types ||= ftTypes(R.rows))].filter(([k]) => R.rows.some(r => new RegExp(`\\b${k}\\b`, "i").test(r.cd.typeLine || ""))));
  const typeWords = [...[...inDeck.values()].flatMap(ty => [[norm(ty), ty], [norm(typePl(ty)), ty]]), ...types.filter(ty => !inDeck.has(ty.toLowerCase())).map(ty => [norm(typePl(ty)), ty])].filter(([w]) => w.length > 2);
  const rx = w => new RegExp(`(?<![a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?(?![a-z0-9])`, "g");
  // "my commander", a commander's first name, or "my bear" when the commander is the only Bear
  const cmds = gUniq(R.cmdRows), cmdWords = [];
  if (cmds.length) {
    for (const r of cmds) { const first = norm(r.c.name.split(/[ ,]/)[0]); if (first.length > 3 || cmds.length > 1) cmdWords.push([first, "card:" + r.c.name]);
      if (first.length > 4 && cmds.length > 1) cmdWords.push([first.slice(0, 3), "card:" + r.c.name]);
      for (const [k] of inDeck) if (new RegExp(`\\b${k}\\b`, "i").test(r.cd.typeLine || "") && R.rows.filter(x => new RegExp(`\\b${k}\\b`, "i").test(x.cd.typeLine || "")).length <= 2) cmdWords.push([`my ${norm(k)}`, "card:" + r.c.name], [`(the|a|this) ((giant|big|huge|massive|fat|scary) )?${norm(k)}\\b(?!s)`, "card:" + r.c.name]); }
    cmdWords.push(["my commander(?! damage)", "card:" + cmds[0].c.name], ["the commander(?! damage)", "card:" + cmds[0].c.name], ["my general", "card:" + cmds[0].c.name]);
  }
  const names = cmds.flatMap(r => [norm(r.c.name), norm(cpShort(r.c.name)), norm(r.c.name.split(/[ ,]/)[0])]).filter(x => x.length > 3).sort((a, b) => b.length - a.length), cmdRx = names.length ? new RegExp(`(?<![a-z])(${names.map(x => x.replace(/[^a-z0-9 ]/g, ".")).join("|")})(?![a-z])`, "g") : null;
  /** Everything named in a clause: [{ id, at, end }], longest names first so "Lord of the Nazgûl" isn't read as Nazgûl. */
  const targets = (s, raw) => {
    const out = [], free = (a, b) => !out.some(x => a < x.end && b > x.at), add = (id, m) => { const row = id.startsWith("card:") && R.rows.find(r => r.c.name === id.slice(5)); if (row && !row.cmd && DO.win(row.t) && THEME_BY.altwin.use(row.t, row.cd)) id = "altwin";     // "win with Laboratory Maniac" is a plan, not a card to feed
      if (id === "p1" && /^counters$/.test(m[0]) && goalTheme(R, "counter").n > goalTheme(R, "p1").n) id = "counter";                 // "hold up counters" in a counterspell deck
      if (id === "type:Giant" && /^giant \w/.test(s.slice(m.index)) && !/^giant (tribal|typal|deck|theme|creatures)/.test(s.slice(m.index))) return;
      if (free(m.index, m.index + m[0].length)) out.push({ id, at: m.index, end: m.index + m[0].length }); };
    for (const name of seen) { const w = norm(name.split(" // ")[0]); if (w.length > 5 && (w.includes(" ") || raw.includes(name))) for (const m of s.matchAll(rx(w))) add("skip:" + name, m); }
    for (const [key, w] of cards.flatMap(c => [[c, c.full], [c, c.short]]).sort((a, b) => b[1].length - a[1].length)) {
      if (w.length < 4 || (!w.includes(" ") && !w.includes("-") && !key.sure && !raw.includes(key.raw))) continue;       // "Wonder" or "Anger" in a sentence is just a word
      for (const m of s.matchAll(rx(w))) add(key.id, m); }
    for (const c of cards) if (!c.full.includes(" ") && c.full.length > 4) for (const m of s.matchAll(new RegExp(`(?<=\\b(cast|casting|play|playing|resolve|resolving|using|find|finding|land|landing) )${c.full.replace(/[^a-z0-9]/g, ".")}(?![a-z])`, "g"))) add(c.id, m);
    for (const c of cards) { const f = c.full.split(" ")[0]; if (f.length < 7 || f === c.full || cards.some(x => x !== c && x.full.startsWith(f)) || types.some(ty => norm(ty) === f) || SAY_THEMES.some(([, re]) => re.test(f))) continue;      // "win with craterhoof"
      for (const m of s.matchAll(new RegExp(`(?<=\\b(with|into|cast|casting|play|find|then|like|or|drop) )${f.replace(/[^a-z0-9]/g, ".")}(?![a-z])`, "g"))) add(c.id, m); }
    for (const [w, id] of cmdWords) for (const m of s.matchAll(w.includes("(") ? new RegExp(`\\b${w}`, "g") : rx(w))) add(id, m);
    for (const [w, ty] of typeWords) for (const m of s.matchAll(new RegExp(`(?<![a-z0-9])${w}(?![a-z0-9])`, "g"))) add("type:" + ty, m);
    for (const [id, re] of SAY_THEMES) for (const m of s.matchAll(new RegExp(re.source, "g"))) if (m[0].trim()) add(id, m);
    return out.sort((a, b) => a.at - b.at);
  };
  const out = { set: [], fix: [], skip: [], price: null, missed: [], guess: {} }, put = (id, slot) => { const k = out.set.findIndex(x => x[0] === id); if (k >= 0) out.set.splice(k, 1); out.set.push([id, slot]); };
  let last = [], firstSeg = true;
  /** No role said? Score it by what the sentence is doing: how the deck wins counts most, then the plan, then the help. */
  const wantIn = (t, x) => { const ts = targets(t, x).filter(k => !k.id.startsWith("skip:")), m = SAY_FIX.map(([, re]) => t.match(re) || (cmdRx && t.replace(cmdRx, "CMDR").match(re))).find(Boolean);
    return !m ? ts : /\b(need|want|more|add)\b/.test(t) ? ts.filter(k => k.at >= m.index + m[0].length && !k.id.startsWith("card:")) : []; };      // "need faster creatures and extra combats"
  const guess = parts => {
    const segs = []; for (const raw of parts) { let con = ""; for (const x of raw.split(/\b(so that|so|until|till|then|or|while|by|which|to (?=win|kill|finish|beat|end|close)|and(?= +(?:then |eventually |finally |just |also |maybe |sometimes |i |it |he |she |they |we |everyone |everything |nobody |win|wing |swing|attack|kill|draw|cast|play|take|make|put|get|go |deck |drain|beat|sac|hit|use |counter |bounce|control |drop|lab ?man)))\b/i)) { if (/^(so that|so|until|till|then|or|while|by|which|to |and)$/i.test(x)) { con = x.trim().toLowerCase(); continue; }
      const t = norm(x).replace(/\s+/g, " "); if (!t.trim()) continue; segs.push({ raw: x.trim().replace(/\s+/g, " "), t, con, win: SAY_WIN.test(t), ts: wantIn(t, x) }); } }
    segs.forEach((g, i) => { if (!SAY_WIN.test(g.t) || g.ts.length) return;                    // "…until I win" is about what came before, "I win by…" about what comes next
      const next = segs[i + 1], prev = segs[i - 1]; if (next?.ts.length && (next.con === "by" || !prev?.ts.length)) next.win = true; else if (prev) prev.win = true; });
    segs.forEach((g, i) => { if (i && g.con === "or" && segs[i - 1].win) g.win = true; });
    const plan = SAY_PLAN.test(norm(parts.join(", ")));
    for (const g of segs) { if (!g.ts.length) continue;
      const alt = g.con === "or" || SAY_ALT.test(g.t), help = SAY_HELP.test(g.t);
      for (const t of g.ts) {
        const id = t.id, row = id.startsWith("card:") && R.rows.find(r => r.c.name === id.slice(5)), lots = /(lots|tons?|a lot|bunch|loads) (of )?(\w+ )?$/.test(g.t.slice(0, t.at));
        if (/\b(there'?s|there are|(already )?(have|got|has)) (already )?(enough|plenty of) (\w+ )?$/.test(g.t.slice(0, t.at))) continue;      // "there's enough wraiths": not a plan, just don't add more
        if (id === "combat" && g.ts.some(x => x.id === "voltron")) continue;                            // "swing for lethal commander damage" is one plan
        const e = goalTheme(R, id), top = R.themes.slice(0, 3).some(x => x.th.id === id), had = out.guess[id];
        const s = (g.win ? 4 : 2) - (alt ? 2 : 0) - (help ? 1 : 0) + (plan ? 0.5 : 0) + (firstSeg ? 1 : 0) + (lots ? 0.5 : 0) + (top ? 1 : 0) + (/\b(really|actually|mostly|mainly|primarily|especially|real (plan|goal|point|win))\b/.test(g.t) ? 1 : 0) - (!firstSeg && /^so/.test(segs[segs.indexOf(g) + 1]?.con || "") ? 1 : 0) + (!row && e?.n >= 10 ? 0.5 : 0) - (!row && !e?.n ? 0.5 : 0) - (row?.cmd && !(g.win && !alt) ? 1.5 : 0);
        out.guess[id] = { s: Math.max(s, had?.s ?? -9) + (had ? 0.5 : 0), why: had && had.s >= s ? had.why : g.raw.replace(/^(and|then|just|but)\s+/i, ""), from: t.id };
      }
      firstSeg = false; }
  };
  const plain = String(text).replace(/\bvs\.?/g, "versus");
  const sentences = plain.split(/[.!?;\n]+(?=\s|$)|\s[-—]\s/).filter(s => s.trim());
  for (const sen of sentences) {
    // a clause has one job: split at but / because / commas, and at "and" when both halves say what they're for
    const parts = []; for (const p of sen.split(/,|\b(?:but|because|cause|though|although|however|while|since|except)\b/i)) {
      const h = p.split(/\band\b/i), cue = s => SAY_MAIN.test(norm(s)) || SAY_SUB.test(norm(s)) || SAY_FIX.some(([, re]) => re.test(norm(s))) || new RegExp(SAY_OFF.source).test(norm(s));
      if (h.length > 1) { let cur = h[0]; for (const x of h.slice(1)) { if (cue(cur) && cue(x)) { parts.push(cur); cur = x; } else cur += " and " + x; } parts.push(cur); } else parts.push(p); }
    let carry = null;                                              // "wraiths, +1/+1 counters and the ring are the main themes": a bare list takes the role next to it
    const bare = [];
    guess(parts);
    const nMiss = out.missed.length, nKnown = out.set.length + out.fix.length;
    let turn = false, skipped = false, prev = null;                                              // "deathtouch isn't my priority, wraiths are"
    for (const raw of parts) {
      const s = norm(raw).replace(/\s+/g, " "); if (!s.trim()) continue;
      const price = s.match(/(?:under|below|less than|max(?:imum)?(?: of)?|no more than|over|more than|cheaper than|up to) ?\$ ?(\d+(?:\.\d+)?)|(?:under|below|less than|max|cheaper than) (\d+(?:\.\d+)?) (?:dollars|bucks)|\$ ?(\d+(?:\.\d+)?) (?:or less|max|and under)/);
      if (price) out.price = +(price[1] || price[2] || price[3]); else if (/\b(any price|money is no|price doesn'?t matter)/.test(s)) out.price = 0; else if (/\b(on a budget|budget (cards|friendly|options)|cheap(er)? (cards|options)|too pricey|cost too much money)\b/.test(s) && !/mana/.test(s)) out.price = 3;
      const sc = cmdRx ? s.replace(cmdRx, "CMDR") : s, fixes = SAY_FIX.filter(([, re]) => re.test(s) || re.test(sc)).map(x => x[0]), ts = targets(s, raw), isMain = SAY_MAIN.test(s), isSub = SAY_SUB.test(s) && !/\bsome (day|times?|how|one|thing)/.test(s), notTop = SAY_NOTTOP.test(s);
      const negFix = /\b(enough|plenty of|too much|too many|don'?t (need|want)( any)?( more)?|no more|stop \w+( me)?) (more )?(card[- ]?draw|ramp|removal|(board )?wipes?|counter ?spells?|protection)/.test(s) && !/not enough/.test(s);
      if (fixes.length && !negFix) { for (const f of fixes) if (!out.fix.includes(f)) out.fix.push(f); if (!isMain && !isSub) { last = ts.filter(t => !t.id.startsWith("skip:")); continue; } }
      for (const t of ts.filter(t => t.id.startsWith("skip:"))) { const n = t.id.slice(5); if (!out.skip.includes(n) && new RegExp(SAY_OFF.source + "|\\b(bad|useless|sucks?|wrong|dumb|terrible)\\b").test(s)) { out.skip.push(n); skipped = true; } }
      const real = ts.filter(t => !t.id.startsWith("skip:") && !(fixes.includes("draw") && t.id === "draw") && !(fixes.includes("counter") && t.id === "counter"));
      const post = !notTop && s.match(SAY_OFF_POST);
      if (!real.length) {                                          // "…but that's coincidental" is about what came just before
        const role = notTop ? "sub" : post || /^\s*(not|no|ignore|skip|drop) (that|it|those|them|this)/.test(s) ? "off" : isMain ? "main" : isSub ? "sub" : null;
        if (role && last.length && /\b(that'?s?|thats|it'?s?|its|those|they'?re?|theyre|them|this|these|which|is|are)\b/.test(s)) last.forEach(t => put(t.id, role));
        else if (role === "main" || role === "sub") { if (bare.length) { bare.splice(0).forEach(t => put(t.id, role)); } else carry = role; }
        else if (!price && out.price == null && !fixes.length && !ts.length && !skipped && s.trim().split(" ").length >= 3 && !SAY_FILLER.test(s.trim().replace(/[^a-z' ]/g, ""))) out.missed.push(raw.trim().replace(/\s+/g, " "));
        continue;
      }
      const negs = notTop ? [] : [...s.matchAll(new RegExp(SAY_OFF.source, "g"))].filter(m => !/^(not|no) (just|only)/.test(s.slice(m.index)) && !/^(no (one|body|matter)|not (let|enough)|(don'?t|do not|doesn'?t) (let|have|get|see|draw|find|run)|never (have|get|see|draw|find|enough|really get)|stop (them|people|everyone|opponents?|their|others)|without (pay|having))/.test(s.slice(m.index)) && !(m.index < 2 && /^ ?no (the|it'?s|this|i|we|that|my)\b/.test(s)) && !/\bsay(ing)? $/.test(s.slice(0, m.index)) && !(post && m.index >= post.index)).map(m => m.index);
      
      for (const t of real) {
        const off = negs.some(k => k < t.at) || (post && post.index >= t.end);
        const role = off ? "off" : notTop ? "sub" : isMain ? "main" : isSub ? "sub" : /^\s*(with|and|plus)\b/.test(s) ? prev : null;
        if (role) { put(t.id, role); } else if (turn && /\b(is|are)\s*$/.test(s)) { put(t.id, "main"); } else if (carry) { put(t.id, carry); } else if (/\b(want|like|love|need|more|should|lean|push|care|prefer|going for|trying to)\b/.test(s)) { put(t.id, "want"); } else bare.push(t);
      }
      if ((isMain || isSub) && !negs.length && bare.length && parts.length > 1) { for (const t of bare.splice(0)) put(t.id, isMain ? "main" : "sub"); }
      last = real; if (!negs.length && !post) prev = isMain ? "main" : isSub ? "sub" : prev; turn = notTop || !!post || negs.length > 0;
    }
    if (out.set.length + out.fix.length > nKnown || bare.length || out.price != null) out.missed.length = nMiss;      // it got the sentence; no need to list the words around it
    for (const t of bare) if (!out.set.some(x => x[0] === t.id)) out.set.push([t.id, "seen"]);
  }
  return out;
}

/** Apply what was typed to the deck's goals, and say back what changed. The text stays in the box: change a word, press again, and it's read afresh. */
async function goalTell() {
  const box = $("#goalsay"), text = (box ? box.value : GOAL.draft).trim(), did = DV.id, before = goalsOf(did); if (!text && !before.note) { box?.focus(); return; }
  const types = text ? await goalTypes() : []; if (DV.id !== did) return;
  GOAL.draft = text;
  if (!text) { const g = goalUnsay(before, true); delete g.note; GOAL.got = null; goalsSave(did, g); toast("Cleared what you typed."); redraw(); return; }
  const seen = [...new Set((typeof FTQ === "undefined" ? [] : [...FTQ.values()]).flatMap(r => r.cards.map(c => c.name)))].filter(n => !deckCards(did).some(c => c.name === n));
  const say = goalSay(text, goalRead(), { types, seen }), base = goalUnsay(before, say.set.length || Object.keys(say.guess).length);
  const R = goalRead(); R.goals = base; const auto = goalPicks(R).auto, now = JSON.parse(JSON.stringify(base)), P = goalPicks(R); now.main = P.main.map(e => e.th.id); now.sub = P.sub.map(e => e.th.id);
  const g = goalApply(now, say, auto, R);
  if (say.price != null) { SYN.budget = say.price; }
  GOAL.got = { text, lines: g.lines, missed: say.missed, read: g.read };
  const said = {}; for (const k of ["main", "sub", "off", "fix", "skip"]) { const was = new Set(auto && (k === "main" || k === "sub") ? [] : base[k] || []), put = (g.goals[k] || []).filter(x => !was.has(x)); if (put.length) said[k] = put; }
  goalsSave(did, { ...g.goals, note: text, said: { ...(base.said || {}), ...said } }); redraw();
}
/** The goals without what the last typed text put there (themes only when the new text names some). */
function goalUnsay(G, themes) {
  const g = JSON.parse(JSON.stringify(G)), was = g.said || {}; delete g.said;
  for (const k of ["main", "sub", "off", "fix", "skip"]) { if (!was[k]) continue; if (!themes && ["main", "sub", "off"].includes(k)) { (g.said ||= {})[k] = was[k]; continue; }
    g[k] = (g[k] || []).filter(x => !was[k].includes(x)); if (!g[k].length) delete g[k]; }
  return g;
}
function goalApply(g, say, auto, R) {
  const label = id => goalTheme(R, id)?.th.label || id, lines = [], full = [], by = k => say.set.filter(x => x[1] === k).map(x => x[0]);
  const main = by("main"), sub = by("sub"), off = by("off"), told = new Set([...main, ...sub, ...off]), why = {};
  // everything named without a role: the best guesses fill what's open, strongest first
  const guess = Object.entries(say.guess).filter(([id, x]) => !told.has(id) && !told.has(x.from) && goalTheme(R, id)).sort((a, b) => b[1].s - a[1].s), wanted = new Set(by("want")), gm = [], gs = [];
  for (const [id, x] of guess) { const strong = x.s >= 3 || !(main.length + gm.length); why[id] = x.why;
    if (strong && !main.length && gm.length < GOAL_MAX) gm.push(id); else if (x.s >= 0 || wanted.has(id)) { if (gs.length + sub.length < GOAL_MAX) gs.push(id); else full.push(id); } }
  const touched = main.length + sub.length + off.length + gm.length + gs.length;
  if (auto && !touched) { delete g.main; delete g.sub; }                         // nothing said about themes: leave the reading automatic
  if (auto && (main.length || gm.length)) { g.main = []; g.sub = (g.sub || []).filter(x => !main.includes(x) && !gm.includes(x)); }      // what they call the main theme replaces the app's guess
  if (auto && (sub.length || gs.length)) g.sub = [];
  const put = (ids, slot) => ids.filter(id => goalPut(g, id, slot) || (full.push(id), false));
  put(off, "off"); put(main, "main"); put(sub, "sub"); put(gm.filter(id => !(g.main || []).includes(id)), "main"); put(gs.filter(id => !(g.main || []).includes(id)), "sub");
  const read = [...new Set([...main, ...gm, ...sub, ...gs, ...off])].filter(id => !full.includes(id)).map(id => ({ id, why: why[id] || "", guess: !told.has(id) })), at = k => read.filter(x => (g[k] || []).includes(x.id)).map(x => label(x.id));
  for (const [k, t] of [["main", "Main theme"], ["sub", "Sub theme"], ["off", "Not what this deck is about"]]) if (at(k).length) lines.push(`${t}: ${at(k).join(", ")}`);
  if (full.length) lines.push(`No room for ${[...new Set(full)].map(label).join(", ")}: ${GOAL_MAX} main and ${GOAL_MAX} sub themes is the most. Take one off first`);
  if (say.fix.length) { g.fix = [...new Set([...(g.fix || []), ...say.fix])]; lines.push(`Work on: ${say.fix.map(k => FIXES[k].label.toLowerCase()).join(", ")}`); }
  if (say.skip.length) { g.skip = [...new Set([...(g.skip || []), ...say.skip])]; lines.push(`Won't suggest: ${say.skip.join(", ")}`); }
  if (say.price != null) lines.push(say.price ? `Price: under $${say.price}` : "Price: any");
  return { goals: g, lines, read };
}
/** What the app made of the text: each theme with its slot and the words it came from; a tap changes it. */
function goalGot(R, got) {
  const G = goalsOf(DV.id), slot = id => ["main", "sub", "off"].find(k => (G[k] || []).includes(id)), arg = id => esc(JSON.stringify(id)), SLOT = { main: "Main", sub: "Sub", off: "Not wanted" };
  const rows = (got.read || []).filter(x => goalTheme(R, x.id)), rest = got.lines.filter(l => !/^(Main theme|Sub theme|Not what)/.test(l)), guessed = rows.some(x => x.guess);
  return `<div class="goalgot small">${rows.length || rest.length ? `<b>${guessed ? "Here's how I read that." : "Got it."}</b>${rows.length ? ` <span class="muted">Tap one to change it.</span>` : ""}` : `<b>I couldn't tell what to do with that.</b>`}
    ${rows.map(x => `<div class="gotrow" onclick="goalTap(${arg(x.id)})"><span class="tag ${slot(x.id) || ""}">${SLOT[slot(x.id)] || "Off"}</span><span><b>${esc(goalTheme(R, x.id).th.label)}</b>${x.guess && x.why ? ` <span class="muted">from “${esc(x.why.length > 70 ? x.why.slice(0, 67) + "…" : x.why)}”</span>` : ""}</span></div>`).join("")}
    ${rest.length ? `<div style="margin-top:6px">${rest.map(esc).join(". ")}.</div>` : ""}
    ${got.missed.length ? `<div class="muted" style="margin-top:6px">Didn't catch: ${got.missed.map(x => `“${esc(x)}”`).join(", ")}.${rows.length || rest.length ? "" : " Try how the deck wins (“attack with a big army”), what it does to get there, or what goes wrong (“too slow”, “I run out of cards”)."}</div>` : ""}</div>`;
}

/* ---------- the card at the top of Rough draft and Fine tune ---------- */
const budgetChips = after => { const list = BUDGETS.some(b => b[0] === SYN.budget) ? BUDGETS : [...BUDGETS, [SYN.budget, `Under $${SYN.budget}`]];
  return `<div class="chips" style="margin-top:10px">${list.map(([v, l]) => `<button class="chip ${SYN.budget === v ? "on" : ""}" onclick="SYN.budget=${v};${after}redraw()">${l}</button>`).join("")}</div>`; };
function goalCard(d, R, extra = "") {
  if (GOAL.deck !== d.id) Object.assign(GOAL, { deck: d.id, draft: goalsOf(d.id).note || "", got: null });
  const P = goalPicks(R), G = goalsOf(d.id), arg = id => esc(JSON.stringify(id)), picked = new Set([...P.main, ...P.sub].map(e => e.th.id));
  const chip = (e, on) => `<button class="chip ${on ? "on" : ""}" onclick="goalTap(${arg(e.th.id)})">${esc(e.th.label)} <small>${e.n}</small></button>`;
  const row = (k, title, list) => `<div class="goalrow"><div class="gl"><b>${title}</b></div><div class="chips">${list.map(e => chip(e, true)).join("")}${list.length < GOAL_MAX ? `<button class="chip add" onclick="goalAdd('${k}')">${icon("add", "s")} Add</button>` : ""}</div></div>`;
  const rest = R.themes.filter(t => !picked.has(t.th.id) && !P.off.has(t.th.id)).slice(0, 8), off = [...P.off].map(id => goalTheme(R, id)).filter(Boolean), got = GOAL.got;
  const small = (xs, title, html) => xs.length ? `<div class="goalrow"><div class="gl muted">${title}</div><div class="chips">${xs.map(html).join("")}</div></div>` : "";
  const f = R.focus && `${R.copies.get(R.focus.name)} copies of ${R.focus.name}`;
  return `<div class="card-s"><div class="t" style="text-align:left">What this deck is about</div>
    <div class="muted small">${P.auto ? `${f ? `You run ${esc(f)}, so the app reads the deck around what it does.` : "This is the app's reading."} Tap a theme to change it, or add your own: up to ${GOAL_MAX} main and ${GOAL_MAX} sub.` : `Your picks. Rough draft, Fine tune and Swaps all follow them.`}</div>
    ${R.rows.length ? row("main", "Main", P.main) + row("sub", "Sub", P.sub) : `<div class="muted" style="margin-top:10px">Not enough cards to read the deck yet.</div>`}
    ${small(rest, "Also found", e => chip(e, false))}
    ${small(off, "Not wanted", e => `<button class="chip off" onclick="goalTap(${arg(e.th.id)})">${esc(e.th.label)}</button>`)}
    ${small(G.fix || [], "Working on", k => FIXES[k] ? `<button class="chip on" onclick="goalFixOff('${k}')" title="Tap to take it off">${esc(FIXES[k].label)} ${icon("close", "s")}</button>` : "")}
    ${small(G.skip || [], "Won't suggest", n => `<button class="chip off" onclick="goalSkipOff(${arg(n)})" title="Tap to allow it again">${esc(n)} ${icon("close", "s")}</button>`)}
    <div class="goalsay"><textarea id="goalsay" rows="3" placeholder="Or just say it: how it wins, how it gets there, what goes wrong. “Nazgûl get huge with counters and swing for the win. Deathtouch is coincidental. I run out of cards.”" oninput="GOAL.draft=this.value">${esc(GOAL.draft)}</textarea><button class="btn primary small" onclick="goalTell()">Read this</button></div>
    ${got ? goalGot(R, got) : ""}
    ${extra}${P.auto && !G.fix && !G.skip && !G.off ? "" : `<button class="btn text small" style="padding:2px 0;margin-top:6px" onclick="goalReset()">Start over with the app's reading</button>`}</div>`;
}
/** One line for Swaps, which follows the same picks. */
function goalLine(R) { const P = goalPicks(R), l = xs => xs.map(e => e.th.label).join(", ");
  return P.main.length ? `<div class="small" style="margin-top:8px"><b>Following:</b> ${esc(l(P.main))}${P.sub.length ? ` <span class="muted">· sub: ${esc(l(P.sub))}</span>` : ""} <button class="btn text small" style="padding:0 6px" onclick="SYN.mode='rough';redraw()">Change</button></div>` : ""; }

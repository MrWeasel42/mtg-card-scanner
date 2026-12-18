/* Synergy suggestions for a deck: our own engine, not EDHREC's popularity lists.
   1. Read every card in the deck and tag what it DOES (enablers: puts +1/+1 counters, makes tokens, sacrifices…) and what
      it CARES ABOUT (payoffs: "for each +1/+1 counter", "whenever a creature dies", doublers like Hardened Scales…).
   2. A theme is "on" when the deck has enough of it (the commander counts triple).
   3. Search Scryfall for cards in the commander's colors that fill the OTHER side of each theme: a deck full of
      counter-placers gets payoffs and multipliers (Hardened Scales, "indestructible as long as it has a counter"),
      a deck full of payoffs gets enablers.
   4. Score each candidate by how many of the deck's themes it serves and how strongly; very popular staples get a
      small penalty so lesser-known commons and uncommons that do the same job can rise.
   Budget mode caps the price and adds the cheapest normal printing. */
"use strict";

IC.bulb = "M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9v1zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7z";

/** Each theme: what makes a card an enabler (does it) or a payoff (cares about it), and the Scryfall query for candidates. */
const THEMES = [
  { id: "p1", label: "+1/+1 counters",
    en: /(put|puts|with|enters with) (a|an|one|two|three|x|that many|\w+) \+1\/\+1 counters?|\+1\/\+1 counters? on (it|each|target)|adapt \d|evolve|outlast|bolster|support \d|modular|graft|riot|mentor|training|backup \d/,
    pay: /for each \+1\/\+1 counter|with (a|one or more) \+1\/\+1 counters? on (it|them)|has (a|one or more) \+1\/\+1 counters? on it|\+1\/\+1 counters? (would be )?(put|placed) on|that many plus one|twice that many|proliferate|move (a|all|any number of) \+1\/\+1 counters?|remove (a|one|an?) \+1\/\+1 counter/,
    q: '(o:"+1/+1 counter" or o:proliferate)' },
  { id: "ctr", label: "Counters of all kinds",
    en: /(loyalty|charge|oil|shield|stun|lore|time|energy|experience|poison|quest|level|fade|age|ki|blood|verse|page|study|flood|depletion|storage|divinity|fate|luck) counters?/,
    pay: /proliferate|for each counter|with (a|one or more) counters? on (it|them)|counters? on it|double the number of each kind of counter|each kind of counter/,
    q: '(o:proliferate or o:"each kind of counter" or o:"counter on it")' },
  { id: "tok", label: "Tokens",
    en: /create[^.]*tokens?|populate|amass|fabricate|embalm|eternalize|incubate|investigate/,
    pay: /whenever (a|one or more|another) (creature |nontoken )?tokens?|tokens you control|for each (creature )?token|token would be created|tokens? (would be|are) created|creatures you control get \+|populate|convoke/,
    q: '(o:"tokens you control" or o:"token would be created" or o:populate or (o:create o:token))' },
  { id: "sac", label: "Sacrifice (aristocrats)",
    en: /sacrifice (a|an|another|any number of|x) (other )?(creature|permanent|artifact|token|nonland permanent)s?|exploit|casualty|emerge|bargain/,
    pay: /whenever (a|another|one or more) (other )?(creatures?|nontoken creatures?|permanents?)( you control)? (dies|die|is put into a graveyard)|whenever you sacrifice|for each creature (that )?died|blood artist|each opponent loses \d life/,
    q: '(o:"whenever another creature you control dies" or o:"whenever a creature you control dies" or o:"whenever you sacrifice" or o:"sacrifice another creature" or o:"sacrifice a creature:")' },
  { id: "life", label: "Lifegain",
    en: /you gain (\d+|x|that much) life|gain (\d+|x) life|lifelink|extort/,
    pay: /whenever you gain life|if you would gain life|for each 1 life you gained|life you gained this turn|you gained life this turn/,
    q: '(o:"whenever you gain life" or o:"if you would gain life" or o:"gained life this turn" or o:lifelink)' },
  { id: "gy", label: "Graveyard",
    en: /mills? (\d+|x|that many|a|two|three)|put the top \w+ cards? of your library into your graveyard|surveil|discard (a|two|x|your hand)|dredge|self-mill/,
    pay: /from your graveyard (to|onto) the battlefield|return target [^.]* card from your graveyard|cards? in your graveyard|flashback|escape|unearth|delve|threshold|delirium|embalm|disturb|reanimate/,
    q: '(o:"from your graveyard" or o:flashback or o:escape or o:delirium or o:threshold or o:mill or o:surveil)' },
  { id: "spell", label: "Instants & sorceries",
    en: /^$/, // enablers are counted from card types below
    pay: /whenever you cast (an|a|your first)? ?(instant|sorcery|noncreature)|magecraft|prowess|copy target instant or sorcery|instant and sorcery spells you cast cost|for each instant and sorcery/,
    q: '(o:"instant or sorcery spell" or o:magecraft or o:prowess or o:"noncreature spell")' },
  { id: "art", label: "Artifacts",
    en: /create[^.]*(treasure|clue|food|blood|map|powerstone|gold) tokens?|artifact creature token|fabricate/,
    pay: /whenever (an|another|one or more) (other )?(nontoken )?artifacts?|artifacts you control|for each artifact|affinity for artifacts|metalcraft|improvise|sacrifice an artifact/,
    q: '(o:"artifacts you control" or o:"whenever an artifact" or o:"for each artifact" or o:improvise or o:metalcraft or o:"sacrifice an artifact")' },
  { id: "ench", label: "Enchantments",
    en: /^$/,
    pay: /whenever (an|another) enchantment|enchantments you control|constellation|for each enchantment|whenever you cast an enchantment/,
    q: '(o:"enchantments you control" or o:constellation or o:"whenever you cast an enchantment" or o:"for each enchantment")' },
  { id: "land", label: "Landfall & ramp",
    en: /play an additional land|put (a|up to (one|two)|any number of) land cards? [^.]*onto the battlefield|search your library for [^.]*lands? cards?[^.]* onto the battlefield|return target land card/,
    pay: /landfall|whenever a land (you control )?enters|lands you control|for each land you control|play lands from your graveyard/,
    q: '(o:landfall or o:"whenever a land enters" or o:"play an additional land" or o:"for each land you control")' },
  { id: "draw", label: "Card draw",
    en: /draws? (two|three|four|x|that many|\d+) cards|each player draws/,
    pay: /whenever (you|a player|an opponent) draws? (a|your second) card|for each card drawn|whenever you draw/,
    q: '(o:"whenever you draw" or o:"draws a card" or o:"your second card")' },
  { id: "etb", label: "Enter-the-battlefield & blink",
    en: /exile (another )?target (creature|permanent)[^.]* (you control|you own)[^.]*return (it|that card) to the battlefield|flicker|blink|exile [^.]*then return (it|them|that card) to the battlefield/,
    pay: /triggers an additional time|enters the battlefield or|whenever (a|another) (nontoken )?creature enters the battlefield under your control/,
    q: '(o:"triggers an additional time" or (o:exile o:"return" o:"to the battlefield under its owner\'s control"))' },
  { id: "eq", label: "Equipment & Auras",
    en: /^$/,
    pay: /equipped creature|enchanted creature gets|whenever (an|a) (aura|equipment)|for each (aura|equipment)|attach (target|an?) equipment|equip \{0\}|equipment you control|auras? you control/,
    q: '(o:"equipment you control" or o:"for each aura" or o:"for each equipment" or o:"whenever an aura" or o:"equip abilities")' },
];
const MULTIPLIER = /twice that many|double the number|that many plus one|triggers an additional time|additional time|instead create twice/;

function cardThemes(cd) {
  const t = (cd.oracleText || "").toLowerCase().replace(/\s+/g, " ").replace(new RegExp((cd.name || "").toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), "this"), type = cd.typeLine || "";
  const out = {};
  const noP1 = t.replace(/\+1\/\+1 counters?/g, "");               // "counters of all kinds" = the other counters only
  for (const th of THEMES) {
    const tt = th.id === "ctr" ? noP1 : t;
    let en = th.en.test(tt), pay = th.pay.test(tt);
    if (th.id === "spell") en = /Instant|Sorcery/.test(type.split(" // ")[0]);
    if (th.id === "ench") en = /Enchantment/.test(type);
    if (th.id === "eq") en = /Equipment|Aura/.test(type);
    if (th.id === "art" && /Artifact/.test(type)) en = true;
    if (en || pay) out[th.id] = { en, pay };
  }
  return out;
}

/** The deck's themes: [{ th, en, pay, cmd }] strongest first. */
function deckThemes(cs) {
  const acc = new Map();
  for (const c of cs) { if (c.board !== "main" && c.board !== "commander") continue;
    const cd = DV.cards?.get(c.card_id); if (!cd || isBasic(c)) continue;
    const w = c.board === "commander" ? 3 : 1;
    if (/infect|toxic|poison counter/.test((cd.oracleText || "").toLowerCase())) { const a = acc.get("poison") || acc.set("poison", { en: 0, pay: 0, cmd: false, names: [] }).get("poison"); a.en += w; }
    for (const [id, r] of Object.entries(cardThemes(cd))) { const a = acc.get(id) || acc.set(id, { en: 0, pay: 0, cmd: false, names: [] }).get(id);
      if (r.en) a.en += w; if (r.pay) a.pay += w; if (w > 1) a.cmd = true; if (a.names.length < 40) a.names.push(c.name); } }
  SYN.poison = (acc.get("poison")?.en || 0) >= 5; acc.delete("poison");
  return [...acc.entries()].map(([id, a]) => ({ th: THEMES.find(t => t.id === id), ...a, strength: a.en + a.pay * 1.5 }))
    .filter(x => x.strength >= 4 || x.cmd).sort((a, b) => b.strength - a.strength);
}

const SYN = { deck: null, sig: "", busy: false, res: null, themes: null, off: new Set(), budget: 0, err: "" };
const BUDGETS = [[0, "Any price"], [10, "Under $10"], [3, "Under $3"], [1, "Under $1"], [0.25, "Under 25¢"]];
function synSig(d, cs) { return d.id + "|" + cs.filter(c => c.board !== "maybe" && c.board !== "side").map(c => c.name).sort().join(",") + "|" + [...SYN.off].join(",") + "|" + SYN.budget; }

async function synRun(d, cs) {
  const sig = synSig(d, cs); if (SYN.busy || (SYN.sig === sig && SYN.res)) return;
  SYN.busy = true; SYN.err = ""; SYN.sig = sig; SYN.deck = d.id;
  try {
    const themes = deckThemes(cs); SYN.themes = themes;
    const on = themes.filter(t => !SYN.off.has(t.th.id)).slice(0, 5);
    if (!on.length) { SYN.res = []; return; }
    const ci = deckIdent(d.id), have = new Set(cs.map(c => c.name));
    const base = `${ci == null ? "" : `id<=${(ci || "c").toLowerCase()}`} ${deckFmt() ? `f:${deckFmt()}` : ""} game:paper -t:basic -is:digital ${SYN.budget ? `usd<=${SYN.budget}` : ""}`;
    const pool = new Map();
    for (const t of on) {                                     // the complement side of each theme, most played first (2 pages)
      for (const page of [1, 2]) {
        const q = `${t.th.q} ${base} ${SYN.budget ? "prefer:usd-low" : "prefer:default"}`;
        const r = await Cards.api(`/cards/search?unique=cards&order=edhrec&page=${page}&q=${encodeURIComponent(q)}`).catch(() => null);
        for (const x of r?.data || []) { const c = Cards.fromScryfall(x); if (!have.has(c.name) && !pool.has(c.name)) pool.set(c.name, c); }
        if (!r?.has_more) break;
        await new Promise(res => setTimeout(res, 110));          // Scryfall asks for ~10 requests a second at most
      }
    }
    const scored = [];
    for (const c of pool.values()) {
      const low = (c.oracleText || "").toLowerCase();
      if (!SYN.poison && /infect|toxic \d|poison counter/.test(low)) continue;   // poison cards only for poison decks
      const ct = cardThemes(c); let s = 0; const why = [];
      for (const t of on) { const r = ct[t.th.id]; if (!r) continue;
        const w = (t.cmd ? 1.6 : 1) * (t.th.id === "ctr" && ct.p1 ? 0.4 : 1);   // don't count +1/+1 cards twice
        if (r.pay) { const v = w * Math.min(1.5, t.en / 8 + 0.2); s += v; why.push([v, `pays off your ${t.en} ${t.th.label.toLowerCase()} card${t.en === 1 ? "" : "s"}`]); }
        if (r.en) { const v = w * 0.7 * Math.min(1.5, t.pay / 5 + 0.2); s += v; why.push([v, `feeds your ${t.pay} ${t.th.label.toLowerCase()} payoff${t.pay === 1 ? "" : "s"}`]); }
        if (r.en && r.pay) s += 0.3; }
      if (!s) continue;
      const mult = MULTIPLIER.test(low); if (mult) { s += 1.5; why.unshift([9, "multiplies what your deck already does"]); }
      if (Object.keys(ct).filter(k => on.some(t => t.th.id === k)).length >= 2) s += 0.4;
      const rank = c.edhrecRank ?? 30000; if (!mult) s *= 1 - 0.15 * clamp01((2500 - rank) / 2500);   // the most played staples: small penalty
      if (c.legal?.length && deckFmt() && !c.legal.includes(deckFmt())) continue;
      scored.push({ c, s, why: why.sort((a, b) => b[0] - a[0]).slice(0, 2).map(x => x[1]) });
    }
    SYN.res = scored.sort((a, b) => b.s - a.s).slice(0, 60);
  } catch (e) { SYN.err = e.message || String(e); SYN.res = []; }
  finally { SYN.busy = false; if (route.v === "deck" && DV.tab === "suggest") redraw(); }
}

function deckSuggestTab(d, cs) {
  if (cs.some(c => !DV.cards?.get(c.card_id))) return `<div class="empty"><span class="spinner"></span></div>`;
  if (SYN.deck !== d.id) { SYN.res = null; SYN.off = new Set(); SYN.sig = ""; }
  synRun(d, cs);
  const themes = SYN.themes || deckThemes(cs);
  const head = `<div class="card-s"><div class="t" style="text-align:left">Synergy suggestions</div>
    <div class="muted small">Cards that pay off or feed what your deck already does, not just popular picks. Tap a theme to turn it off.</div>
    <div class="chips" style="margin-top:10px">${themes.length ? themes.map(t => `<button class="chip ${SYN.off.has(t.th.id) ? "" : "on"}" onclick="synToggle('${t.th.id}')">${esc(t.th.label)} <small>${t.en} do · ${t.pay} care${t.cmd ? " · ★" : ""}</small></button>`).join("") : `<span class="muted">Not enough cards to find themes yet: add a commander and some cards.</span>`}</div>
    <div class="chips" style="margin-top:6px">${BUDGETS.map(([v, l]) => `<button class="chip ${SYN.budget === v ? "on" : ""}" onclick="SYN.budget=${v};SYN.res=null;redraw()">${l}</button>`).join("")}</div></div>`;
  if (SYN.busy || SYN.res == null) return head + `<div class="empty"><span class="spinner"></span> Looking for cards that fit…</div>`;
  if (SYN.err) return head + `<div class="empty">Couldn't search right now: ${esc(SYN.err)}</div>`;
  if (!SYN.res.length) return head + (themes.length ? `<div class="empty">Nothing found${SYN.budget ? " in that budget" : ""}.</div>` : "");
  DV.res = SYN.res.map(x => x.c);
  return head + SYN.res.map(({ c, why }) => { const pr = Cards.price(c);
    return `<div class="dline" onclick="resView('${c.id}')"><div class="art full" style="background-image:url('${esc(c.image || cardImg(c.id))}')">${pr != null ? `<span class="badge p">${moneyK(pr)}</span>` : ""}</div>
      <div class="info"><div class="n">${esc(c.name)}</div><div style="margin-top:4px">${mana(c.manaCost)}</div><div class="muted small" style="margin-top:4px">${why.map(esc).join(" · ")}</div></div>
      <div class="qc">${resCtl(c, d.id)}</div></div>`; }).join("");
}
function synToggle(id) { SYN.off.has(id) ? SYN.off.delete(id) : SYN.off.add(id); SYN.res = null; redraw(); }

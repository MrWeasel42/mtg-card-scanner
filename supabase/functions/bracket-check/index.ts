// Deck check for the Schmidt TCG app: asks Commander Spellbook (1) its bracket estimator, for mass land denial, extra
// turns, locks and the two-card combos it judges, and (2) "Find My Combos", for every combo in the deck of any
// size (3-card, 4-card…). Returns them compactly; the app applies Wizards' bracket rules itself.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const BASE = "https://backend.commanderspellbook.com";

type Any = any;   // deno-lint-ignore-line no-explicit-any
/** What a combo does, wins first: the list can run past a dozen, and a kill at the end of it still has to be seen. */
const WIN = /win the game|infinite damage|infinite life ?loss|infinite mill|lose the game|each opponent loses/i;
const results = (v: Any) => (v.produces || []).map((p: Any) => p?.feature?.name).filter(Boolean)
  .sort((a: string, b: string) => Number(WIN.test(b)) - Number(WIN.test(a))).slice(0, 12);

/** Find My Combos comes in pages: a deck full of combos doesn't fit on the first one. */
async function findCombos(main: string[], commanders: string[]) {
  const included: Any[] = [], almostIncluded: Any[] = [];
  let path: string | null = "/find-my-combos", partial = false;
  for (let page = 0; path; page++) {
    if (page >= 8) { partial = true; break; }
    let r: Any;
    try { r = await post(path, main, commanders); } catch (e) { if (!page) throw e; partial = true; break; }
    included.push(...(r?.results?.included || [])); almostIncluded.push(...(r?.results?.almostIncluded || []));
    const next: string = r?.next || "";
    path = next.replace(/^http:/, "https:").startsWith(BASE + "/") ? next.replace(/^http:/, "https:").slice(BASE.length) : null;
  }
  return { results: { included, almostIncluded }, partial };
}

async function post(path: string, main: string[], commanders: string[]) {
  const body = { main: main.map(card => ({ card, quantity: 1 })), commanders: commanders.map(card => ({ card, quantity: 1 })) };
  let r = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });
  if (r.ok) return r.json();
  const first = `${r.status} ${(await r.text()).slice(0, 300)}`;
  // plain-text deck list fallback
  const text = commanders.map(n => `1 ${n}`).join("\n") + (commanders.length ? "\n\n" : "") + main.map(n => `1 ${n}`).join("\n");
  r = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "text/plain", Accept: "application/json" }, body: text });
  if (r.ok) return r.json();
  throw new Error(`Commander Spellbook said: ${first} / ${r.status} ${(await r.text()).slice(0, 300)}`);
}

const name = (c: any) => c?.card?.name ?? c?.name ?? "";
const shape = (v: any) => ({ id: v.id, cards: (v.uses || []).map(name), needs: (v.requires || []).map((t: any) => t?.template?.name).filter(Boolean),
  results: results(v), setup: String(v.notablePrerequisites || "").slice(0, 300) || null,
  tag: v.bracket >= 5 ? "R" : v.bracket === 4 ? "P" : null,      // competitive / powerful, for the app's combo suggestions
  salt: typeof v.salt === "number" ? Math.round(v.salt * 100) / 100 : null });

/* Some combos need more than their named cards: "a permanent castable for {C}", "a creature with persist". Find My Combos
   lists them whether or not the deck has one, so each need is looked up on Scryfall among the deck's own cards.
   lacks = the needs nothing else in the deck fills. A need that can't be looked up is left out of lacks (the app then
   shows the combo with what it needs, as before). */
async function addLacks(combos: Any[], variants: Any[], names: string[]) {
  const q = new Map<string, string>(), wants = new Map<string, Any[]>();
  for (const v of variants) { const rs = (v.requires || []).filter((r: Any) => r?.template?.name); if (rs.length) wants.set(v.id, rs);
    for (const r of rs) if (r.template.scryfallQuery && q.size < 10) q.set(r.template.name, r.template.scryfallQuery); }
  const uniq = [...new Set(names)], fits = new Map<string, string[]>(), stop = AbortSignal.timeout(8000);
  for (const [tpl, query] of q) try {
    const found: string[] = [];
    for (let i = 0; i < uniq.length;) {
      let any = "";      // Scryfall takes 1,000 characters at most
      for (; i < uniq.length && (!any || query.length + any.length + uniq[i].length < 950); i++) any += `${any ? " or " : ""}!"${uniq[i].replace(/"/g, "")}"`;
      const r = await fetch(`https://api.scryfall.com/cards/search?q=${encodeURIComponent(`(${query}) (${any})`)}`, { signal: stop, headers: { Accept: "application/json", "User-Agent": "deck-check/1.0" } });
      if (r.status !== 404 && !r.ok) throw new Error(String(r.status));
      const d = await r.json(); if (r.ok) found.push(...d.data.map((c: Any) => c.name));
      await new Promise(z => setTimeout(z, 100));
    }
    fits.set(tpl, found);
  } catch { /* not known: say nothing about it */ }
  for (const c of combos) { const own = new Set(c.cards.map((n: string) => n.split(" // ")[0]));
    c.lacks = (wants.get(c.id) || []).filter((r: Any) => fits.has(r.template.name) && fits.get(r.template.name)!.filter(n => !own.has(n.split(" // ")[0])).length < (r.quantity || 1)).map((r: Any) => r.template.name); }
}

const NO_FLAGS = { twoCard: false, arguablyTwoCard: false, speed: null, mld: false, maybeMld: false, extraTurn: false, lock: false, skipTurns: false };
/* The estimator answers with reasons: { rule, notAllowed: [brackets], judgementCall: [brackets], cards: [names], variants: [combo ids] }.
   (Until the end of December 2026 it sent every card and combo with its own yes/no flags. When that changed, the app read
   the missing flags as "no": nothing was ever a two-card combo or land denial. So an answer without reasons is an error now.) */
const RULE: Record<string, Any> = { two_card_combo: { twoCard: true }, contextual_two_card_combo: { arguablyTwoCard: true }, lock: { lock: true }, control_all_opponents: { lock: true },
  mass_land_denial: { mld: true }, unlikely_mass_land_denial: { maybeMld: true }, infinite_extra_turns: { extraTurn: true }, skip_turns: { skipTurns: true } };
const CARD_RULE: Record<string, Any> = { mass_land_denial: { mld: true }, unlikely_mass_land_denial: { maybeMld: true }, extra_turn_cards: { extraTurn: true }, unlikely_extra_turns: { extraTurn: true }, banned_cards: { banned: true } };
function comboFlags(est: Any) {
  const by = new Map<string, Any>();
  for (const r of est.reasons) if (RULE[r.rule]) for (const id of r.variants || []) by.set(id, { ...by.get(id), ...RULE[r.rule] });
  return by;
}
function judge(est: Any, included: Any[]) {
  if (!Array.isArray(est?.reasons)) throw new Error("Commander Spellbook changed how it answers, so the bracket can't be checked right now.");
  const byCard = new Map<string, Any>();
  for (const r of est.reasons) { const gc = /game_changers$/.test(r.rule) ? { gc: true } : CARD_RULE[r.rule];
    if (gc) for (const n of r.cards || []) byCard.set(n, { ...byCard.get(n), ...gc }); }
  const cards = [...byCard].map(([name, f]) => ({ name, gc: false, mld: false, maybeMld: false, extraTurn: false, banned: false, ...f }));
  const flags = comboFlags(est), seen = new Set<string>();
  const combos = included.filter(v => !seen.has(v.id) && seen.add(v.id)).map(v => ({ ...shape(v), ...NO_FLAGS, ...flags.get(v.id) }));
  return { cards, combos };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { main = [], commanders = [] } = await req.json();
    if (!Array.isArray(main) || main.length > 400) return json({ error: "Send { main: [card names], commanders: [card names] }" }, 400);
    const m = main.map(String), c = commanders.map(String);
    const [est, fmc] = await Promise.all([post("/estimate-bracket/", m, c), findCombos(m, c).catch(e => ({ error: String(e?.message || e) } as Any))]);
    const { cards, combos } = judge(est, fmc?.results?.included || []);
    // a combo the estimator flags that Find My Combos didn't return (or that search failed): look it up
    const have0 = new Set(combos.map((x: any) => x.id)), flags = comboFlags(est);
    const all: Any[] = [...(fmc?.results?.included || [])];
    const lost = [...flags.keys()].filter(id => !have0.has(id)).slice(0, 12);
    for (const v of await Promise.all(lost.map(id => fetch(`${BASE}/variants/${encodeURIComponent(id)}/`, { headers: { Accept: "application/json" } }).then(r => r.ok ? r.json() : null).catch(() => null))))
      if (v?.uses) { combos.push({ ...shape(v), ...NO_FLAGS, ...flags.get(v.id) }); all.push(v); }
    await addLacks(combos, all, m.concat(c));
    // combos one card away (inside the deck's colors), most played first, for the app's suggestions
    const have = new Set(m.concat(c).map(n => n.toLowerCase()));
    const almost = (fmc?.results?.almostIncluded || []).slice().sort((a: any, b: any) => (b.popularity || 0) - (a.popularity || 0)).slice(0, 60)
      .map((v: any) => { const s = shape(v); return { ...s, missing: s.cards.filter((n: string) => !have.has(n.toLowerCase()) && !have.has(n.split(" // ")[0].toLowerCase())), popularity: v.popularity ?? 0 }; })
      .filter((x: any) => x.missing.length === 1);
    return json({ spellbookBracket: est.bracket ?? null, cards, combos, almost, comboSearch: fmc?.error ? "failed" : fmc?.partial ? "partial" : "ok", checkedAt: new Date().toISOString() });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});

// Deck check for the Schmidt TCG app: asks Commander Spellbook (1) its bracket estimator, for Game Changers / mass land
// denial / extra turns and the two-card combos it judges, and (2) "Find My Combos", for every combo in the deck of any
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
  results: results(v), tag: v.bracketTag ?? null,
  salt: typeof v.salt === "number" ? Math.round(v.salt * 100) / 100 : null });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { main = [], commanders = [] } = await req.json();
    if (!Array.isArray(main) || main.length > 400) return json({ error: "Send { main: [card names], commanders: [card names] }" }, 400);
    const m = main.map(String), c = commanders.map(String);
    const [est, fmc] = await Promise.all([post("/estimate-bracket/", m, c), findCombos(m, c).catch(e => ({ error: String(e?.message || e) } as Any))]);
    const cards = (est.cards || []).filter((x: any) => x.gameChanger || x.massLandDenial || x.extraTurn || x.banned)
      .map((x: any) => ({ name: name(x), gc: !!x.gameChanger, mld: !!x.massLandDenial, extraTurn: !!x.extraTurn, banned: !!x.banned }));
    const combos = (est.combos || []).map((x: any) => ({ ...shape(x.combo || {}),
      twoCard: !!x.definitelyTwoCard, arguablyTwoCard: !!x.arguablyTwoCard, speed: x.speed ?? null, relevant: !!x.relevant,
      mld: !!x.massLandDenial, extraTurn: !!x.extraTurn, lock: !!x.lock, skipTurns: !!x.skipTurns }));
    const seen = new Set(combos.map((x: any) => x.id));
    for (const v of fmc?.results?.included || []) {                // every other combo in the deck (3, 4+ cards…)
      if (seen.has(v.id)) continue; seen.add(v.id);
      combos.push({ ...shape(v), twoCard: false, arguablyTwoCard: false, speed: null, relevant: false, mld: false, extraTurn: false, lock: false, skipTurns: false });
    }
    // the estimator's combos have no salt: take it from Find My Combos
    const saltById = new Map((fmc?.results?.included || []).map((v: any) => [v.id, typeof v.salt === "number" ? Math.round(v.salt * 100) / 100 : null]));
    for (const x of combos) if (x.salt == null && saltById.has(x.id)) x.salt = saltById.get(x.id);
    // combos one card away (inside the deck's colors), most played first, for the app's suggestions
    const have = new Set(m.concat(c).map(n => n.toLowerCase()));
    const almost = (fmc?.results?.almostIncluded || []).slice().sort((a: any, b: any) => (b.popularity || 0) - (a.popularity || 0)).slice(0, 60)
      .map((v: any) => { const s = shape(v); return { ...s, missing: s.cards.filter((n: string) => !have.has(n.toLowerCase()) && !have.has(n.split(" // ")[0].toLowerCase())), popularity: v.popularity ?? 0 }; })
      .filter((x: any) => x.missing.length === 1);
    return json({ spellbookTag: est.bracketTag ?? null, cards, combos, almost, comboSearch: fmc?.error ? "failed" : fmc?.partial ? "partial" : "ok", checkedAt: new Date().toISOString() });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});

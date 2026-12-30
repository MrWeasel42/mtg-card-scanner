// Prices for played cards (LP, MP, HP, DMG) from JustTCG, for app/js. Always up to 20 cards per request, never one request
// per card, and what comes back is kept in condition_prices, so a card is only asked about again when its price is older
// than `days`. One answer has every condition and finish of a printing, so changing a card's condition later costs nothing.
//   { ids: [scryfall ids], days: 28, fill: [ids that may top up a request], kind: "monthly" | "trade" }
//   -> { rows: { id: { at, p: { nonfoil: { LP: [price, unix time] } } } }, asked, left, error }
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { parseCards, plan } from "./parse.js";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const DAY_MAX = 90, MONTH_MAX = { monthly: 700, trade: 950 } as Record<string, number>;    // the plan is 100 a day and 1,000 a month; the monthly check always leaves room for trades

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: who } = await db.auth.getUser((req.headers.get("Authorization") || "").replace(/^Bearer /, ""));
    if (!who?.user) return json({ error: "Sign in first" }, 401);
    const { data: key, error: keyErr } = await db.rpc("condition_price_key", { uid: who.user.id });
    if (keyErr) throw new Error("key: " + keyErr.message);
    if (!key) return json({ rows: {}, asked: 0, left: 0, off: true });                      // not this account's key: the app estimates

    const b = await req.json(), clean = (xs: unknown) => (Array.isArray(xs) ? xs : []).map(String).filter(x => UUID.test(x)).slice(0, 3000);
    const ids = clean(b.ids), fill = clean(b.fill), kind = b.kind === "trade" ? "trade" : "monthly", days = Math.max(1, Number(b.days) || 28);
    const rows: Record<string, unknown> = {}, checked = new Map<string, number>(), all = [...new Set([...ids, ...fill])];
    for (let k = 0; k < all.length; k += 150) {
      const { data, error } = await db.from("condition_prices").select("card_id,prices,checked_at").in("card_id", all.slice(k, k + 150));
      if (error) throw new Error(error.message);
      for (const r of data!) { rows[r.card_id] = { at: r.checked_at, p: r.prices }; checked.set(r.card_id, Date.parse(r.checked_at)); }
    }

    const now = new Date(), { groups, left } = plan(ids, fill, checked, { days, now: now.getTime() });
    const used = async (from: Date) => { const { count, error } = await db.from("condition_lookups").select("id", { count: "exact", head: true }).gte("at", from.toISOString()); if (error) throw new Error(error.message); return count || 0; };
    let error = "", asked = 0, over = 0;
    if (groups.length) {
      let day = await used(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))), month = await used(new Date(now.getTime() - 31 * 864e5));
      for (const g of groups) {
        if (error || day >= DAY_MAX || month >= MONTH_MAX[kind]) { error ||= "The free JustTCG lookups are used up for now"; over += g.length; continue; }
        day++; month++; asked++;
        const r = await fetch("https://api.justtcg.com/v1/cards", { method: "POST", headers: { "x-api-key": key, "Content-Type": "application/json" },
          body: JSON.stringify(g.map(scryfallId => ({ scryfallId, include_price_history: false }))) });
        const text = await r.text(); let j: any = null; try { j = JSON.parse(text); } catch { /* not JSON */ }
        await db.from("condition_lookups").insert({ cards: g.length, kind, note: r.ok ? "" : `${r.status} ${j?.code || ""}`.trim() });
        if (!r.ok || !Array.isArray(j?.data)) { error = `JustTCG said ${r.status} ${j?.code || ""}`.trim(); over += g.length; continue; }
        const got = parseCards(j.data), at = new Date().toISOString();
        const save = g.map(id => ({ card_id: id, prices: got[id] || {}, found: !!got[id], checked_at: at }));
        const { error: e2 } = await db.from("condition_prices").upsert(save); if (e2) throw new Error(e2.message);
        for (const s of save) rows[s.card_id] = { at, p: s.prices };
      }
    }
    return json({ rows, asked, left: left + over, error });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});

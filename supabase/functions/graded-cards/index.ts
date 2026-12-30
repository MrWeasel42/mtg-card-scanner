// Graded cards (slabs), for app/js/graded.js: reads a slab's label from a photo, and gives the recent average sale price by
// company and grade. Both come from CardSight (free plan: 750 requests a month). One price answer has every grade of a printing
// and is kept in graded_prices, so a card is only asked about again when its answer is older than `days`.
//   { cards: [{id, finish, name, set, number}], days: 7 } -> { rows: { "id|finish": { at, s: {"TAG|10|": {v, n, from, to, last}, asks: {...}} } }, error }
//     only: false = the printing comes in other finishes too; alone: true = the only printing of that card in its set
//   { image: base64 } -> { slab: {co, g, tier, cert, sure, lines, card} or null }
//   { key: "..." }    -> { saved: true }     (Settings; the owner's account only)
//   {}                -> { ready: true }     is there a key?
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { asksByGrade, pickCard, readSlab, salesByGrade, titleQuery, withTitles } from "./parse.js";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, API = "https://api.cardsight.ai";
const MONTH_MAX = { price: 600, photo: 740 } as Record<string, number>;         // of 750: prices always leave room to read new slabs

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: who } = await db.auth.getUser((req.headers.get("Authorization") || "").replace(/^Bearer /, ""));
    if (!who?.user) return json({ error: "Sign in first" }, 401);
    const b = await req.json();

    if (typeof b.key === "string") {
      const k = b.key.trim(); if (!/^[\w.-]{8,200}$/.test(k)) return json({ error: "That doesn't look like a CardSight key" });
      const t = await fetch(`${API}/v1/subscription/`, { headers: { "X-API-Key": k } });
      if (t.status === 401 || t.status === 403) return json({ error: "CardSight doesn't accept that key" });
      const { data, error } = await db.rpc("graded_key_save", { uid: who.user.id, k }); if (error) throw new Error(error.message);
      return json(data ? { saved: true, checked: t.ok } : { error: "Only the app's owner can set this" });
    }

    const { data: key, error: keyErr } = await db.rpc("graded_key", { uid: who.user.id });
    if (keyErr) throw new Error("key: " + keyErr.message);
    if (!key) return json({ off: true, rows: {} });

    let used = -1;
    const ask = async (kind: string, path: string, init: RequestInit = {}) => {
      if (used < 0) { const { count, error } = await db.from("graded_lookups").select("id", { count: "exact", head: true }).gte("at", new Date(Date.now() - 31 * 864e5).toISOString()); if (error) throw new Error(error.message); used = count || 0; }
      if (used >= MONTH_MAX[kind]) throw new Error("The free CardSight lookups are used up for now");
      used++;
      const r = await fetch(API + path, { ...init, headers: { "X-API-Key": key, ...(init.headers || {}) } }), text = await r.text();
      let j: any = null; try { j = JSON.parse(text); } catch { /* not JSON */ }
      await db.from("graded_lookups").insert({ kind, note: r.ok ? "" : `${r.status} ${path.split("?")[0]} ${j?.code || j?.error || ""}`.slice(0, 200) });
      if (!r.ok && r.status !== 404) throw new Error(`CardSight said ${r.status}`);
      return r.ok ? j : null;
    };

    if (typeof b.image === "string") {
      if (b.image.length > 8e6) return json({ error: "That picture is too big" }, 413);
      const bytes = Uint8Array.from(atob(b.image), c => c.charCodeAt(0));
      const look = async (only: string) => readSlab(await ask("photo", "/v1/identify/card/mtg" + only, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: bytes }));
      return json({ slab: await look("") || await look("?slabOnly=true") });   // a close-up of only the label isn't seen as a card: read the label alone
    }
    if (!Array.isArray(b.cards)) return json({ ready: true });

    const cards = b.cards.slice(0, 200).filter((c: any) => UUID.test(c?.id) && typeof c.name === "string" && ["nonfoil", "foil", "etched"].includes(c.finish));
    const rows: Record<string, unknown> = {}, had = new Map<string, any>(), k = (c: any) => `${c.id ?? c.card_id}|${c.finish}`;
    if (cards.length) {
      const { data, error } = await db.from("graded_prices").select("*").in("card_id", [...new Set(cards.map((c: any) => c.id))]); if (error) throw new Error(error.message);
      for (const r of data!) had.set(k(r), r);
    }
    const old = Date.now() - Math.max(1, Number(b.days) || 7) * 864e5; let asked = 0, error = "";
    for (const c of cards) {
      const h = had.get(k(c)); if (h) rows[k(c)] = { at: h.checked_at, s: h.sales, found: !!h.source_id };
      if (h && Date.parse(h.checked_at) > old) continue;
      if (error || asked >= 25) continue;                                      // the rest next time
      asked++;
      try {
        let src = h?.source_id || null;
        if (!src) {
          const q = new URLSearchParams({ name: String(c.name).split(" // ")[0].slice(0, 200), number: String(c.number ?? "").slice(0, 20), take: "100" });
          src = pickCard((await ask("price", `/v1/catalog/cards?${q}`))?.cards, { name: c.name, number: c.number, set: String(c.set || "") })?.id || null;
        }
        const card = { name: c.name, number: c.number, set: String(c.set || ""), alone: c.alone === true }, only = c.only !== false;
        const own = src ? await ask("price", `/v1/pricing/${encodeURIComponent(src)}?period=1y&limit=500`) : null;
        // some sales are never tied to the card (a PSA 10 Lumra for $1,175 wasn't): find those by their title
        const q = new URLSearchParams({ q: titleQuery(card), period: "1y", limit: "500" });
        const all = withTitles(own, (await ask("price", `/v1/pricing/search?${q}`))?.results, card, src);
        const sales = { ...salesByGrade(all, c.finish, Date.now(), only), asks: asksByGrade(all, c.finish, Date.now(), only) }, at = new Date().toISOString();
        const { error: e2 } = await db.from("graded_prices").upsert({ card_id: c.id, finish: c.finish, source_id: src, sales, checked_at: at }); if (e2) throw new Error(e2.message);
        const row = { card_id: c.id, finish: c.finish, source_id: src, sales, checked_at: at };
        had.set(k(c), row); rows[k(c)] = { at, s: sales, found: !!src };
      } catch (e) { error = String((e as Error).message || e); }
    }
    return json({ rows, asked, error });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 502);
  }
});

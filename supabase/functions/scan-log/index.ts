// The log of the camera scanner in phone browsers (app/js/scan_log.js), kept so the scanner can be improved.
//   { add: { id, guess, miss, read, device, pic } }    one scan; miss: true, no guess: a card it couldn't recognize; pic: a small JPEG of just the card, base64
//   { ends: [{ id, final, outcome }] }                 what became of earlier scans: only your own
//   { owner: true }                                  is this the owner's account?
//   { list: { before, wrong } }                        the owner's Scan log page: 60 at a time, with links to the pictures that last 10 minutes
// Pictures share PICS bytes: past that the oldest are deleted, so this can never fill the free plan's storage.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { card, OUTCOMES, picture, readOf, UUID } from "./clean.js";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const PICS = 300e6, DAY_MAX = 3000, BUCKET = "scan-pics";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    // The evening check has no account: a pass made in the database (scan_log_pass), good for an hour, lets it look, and only look.
    if (req.headers.get("x-scan-pass")) {
      const { data: good } = await db.rpc("scan_log_pass_ok", { pass: req.headers.get("x-scan-pass") }); if (good !== true) return json({ error: "No such pass" }, 403);
      return json({ rows: await rowsOf(db, await req.json(), "") });
    }
    const { data: who } = await db.auth.getUser((req.headers.get("Authorization") || "").replace(/^Bearer /, "")), uid = who?.user?.id;
    if (!uid) return json({ error: "Sign in first" }, 401);
    const ok = <T>({ data, error }: { data: T; error: { message: string } | null }) => { if (error) throw new Error(error.message); return data; };
    const b = await req.json();

    if (b.add) {
      const guess = card(b.add.guess); if (!UUID.test(b.add.id) || (!guess && b.add.miss !== true)) return json({ error: "Not a scan" }, 400);
      const { count, error } = await db.from("scan_logs").select("id", { count: "exact", head: true }).eq("user_id", uid).gt("at", new Date(Date.now() - 864e5).toISOString());
      if (error) throw new Error(error.message);
      if ((count || 0) >= DAY_MAX) return json({ full: true });
      ok(await db.from("scan_logs").upsert({ id: b.add.id, user_id: uid, guess, read: readOf(b.add.read), device: String(b.add.device || "").slice(0, 40) }, { onConflict: "id", ignoreDuplicates: true }));
      const pic = picture(b.add.pic), mine = pic && ok(await db.from("scan_logs").select("id").eq("id", b.add.id).eq("user_id", uid).is("pic_bytes", null));
      if (pic && mine?.length) {
        ok(await db.storage.from(BUCKET).upload(b.add.id + ".jpg", pic, { contentType: "image/jpeg", upsert: true }));
        ok(await db.from("scan_logs").update({ pic_bytes: pic.length }).eq("id", b.add.id));
      }
      if (Math.random() < 0.05) {
        const old = (ok(await db.rpc("scan_pics_over", { max_bytes: PICS })) || []).map((r: { id: string }) => r.id);
        if (old.length) { ok(await db.storage.from(BUCKET).remove(old.map((id: string) => id + ".jpg"))); ok(await db.from("scan_logs").update({ pic_bytes: null }).in("id", old)); }
      }
      return json({ ok: true });
    }
    if (Array.isArray(b.ends)) {
      for (const e of b.ends.slice(0, 200)) if (UUID.test(e?.id) && OUTCOMES.includes(e.outcome))
        ok(await db.from("scan_logs").update({ final: card(e.final), outcome: e.outcome, ended_at: new Date().toISOString() }).eq("id", e.id).eq("user_id", uid));
      return json({ ok: true });
    }
    if (b.owner) return json({ owner: !!ok(await db.rpc("scan_log_owner", { uid })) });
    if (b.list) {
      if (!ok(await db.rpc("scan_log_owner", { uid }))) return json({ error: "Not yours to see" }, 403);
      return json({ rows: await rowsOf(db, b.list, uid) });
    }
    return json({ error: "Nothing to do" }, 400);
  } catch (e) { return json({ error: String((e as Error)?.message || e) }, 500); }
});
// deno-lint-ignore no-explicit-any
async function rowsOf(db: any, o: any, uid: string) {
  let q = db.from("scan_logs").select("id,at,guess,read,device,final,outcome,wrong,pic_bytes,user_id").order("at", { ascending: false }).limit(60);
  if (o.before) q = q.lt("at", new Date(o.before).toISOString());
  if (o.after) q = q.gt("at", new Date(o.after).toISOString());
  if (o.wrong) q = q.is("wrong", true);
  if (o.miss) q = q.is("guess", null);
  const got = await q; if (got.error) throw new Error(got.error.message);
  // deno-lint-ignore no-explicit-any
  const rows: any[] = got.data || [], has = rows.filter(r => r.pic_bytes).map(r => r.id + ".jpg"), urls = new Map();
  if (has.length) { const { data, error } = await db.storage.from(BUCKET).createSignedUrls(has, 600); if (error) throw new Error(error.message); for (const u of data) urls.set(u.path, u.signedUrl); }
  return rows.map(({ user_id, ...r }) => ({ ...r, mine: !!uid && user_id === uid, pic: urls.get(r.id + ".jpg") || null }));
}

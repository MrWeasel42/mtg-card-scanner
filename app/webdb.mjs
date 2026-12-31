/* The card database for the website's own searches: the weekly catalog.sqlite with every text stored once and nothing the
   pages don't use, about a quarter of the size. Pages see the same `cards` table (here a view), so the searches in cards.js
   run on it unchanged. Vercel makes it on each deploy (build.mjs); change WEBDB when the layout changes, browsers keep the file by name.
   Try it: node webdb.mjs catalog.sqlite out.db */
export const WEBDB = 1;
// the same for every printing of a card (mostly: printings that differ get their own row)
const TEXT = ["name", "type_line", "colors", "color_identity", "cmc", "reserved", "legal", "legal_more", "game_changer", "banned", "mana_cost", "oracle_text", "power", "toughness", "loyalty", "edhrec_rank", "layout"];
// few different values: a number that points into dict
const DICT = ["set_name", "set_type", "released_at", "rarity", "finishes", "promo_types", "frame", "border_color", "frame_effects", "lang", "artist", "tokens", "flavor_name"], TDICT = ["legal", "legal_more", "banned", "layout"];
const PLAIN = ["set_code", "collector_number", "full_art", "price_usd", "price_usd_foil", "price_usd_etched", "price_eur", "price_eur_foil", "tcgplayer_id"];

/* No indexes in the file: they'd be a third of the download. The browser makes them when it opens it (js/webcat.js). */
/** db: an open catalog in sql.js. Returns the bytes of the small one. */
export function makeWebDb(SQL, db) {
  const has = new Set(db.exec("SELECT name FROM pragma_table_info('cards')")[0].values.map(r => r[0]));
  const text = TEXT.filter(c => has.has(c)), dict = DICT.filter(c => has.has(c)), plain = PLAIN.filter(c => has.has(c)), front = "https://cards.scryfall.io/normal/front/";
  const out = new SQL.Database(); out.run("PRAGMA page_size = 8192; BEGIN");
  out.run(`CREATE TABLE dict (k INTEGER PRIMARY KEY, v TEXT); CREATE TABLE txt (k INTEGER PRIMARY KEY, oracle BLOB, ${text.join(", ")});
    CREATE TABLE prints (k INTEGER PRIMARY KEY, uid BLOB, t INTEGER, img, ${[...dict, ...plain].join(", ")}); CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)`);
  const seen = new Map(), texts = new Map(), addD = out.prepare("INSERT INTO dict VALUES (?, ?)");
  const word = v => { if (v == null || v === "") return v; let k = seen.get(v); if (!k) { k = seen.size + 1; seen.set(v, k); addD.run([k, v]); } return k; };
  const blob = u => u && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(u) ? Uint8Array.from(u.replace(/-/g, "").match(/../g), x => parseInt(x, 16)) : u;
  const addT = out.prepare(`INSERT INTO txt VALUES (?, ?, ${text.map(() => "?").join(", ")})`), addP = out.prepare(`INSERT INTO prints VALUES (NULL, ?, ?, ?, ${[...dict, ...plain].map(() => "?").join(", ")})`);
  const rows = db.prepare(`SELECT id, oracle_id, image_url, ${[...new Set([...text, ...dict, ...plain])].join(", ")} FROM cards ORDER BY name, oracle_id, released_at DESC, set_code, collector_number`);
  let n = 0;
  while (rows.step()) {
    const r = rows.getAsObject(), t = [r.oracle_id, ...text.map(c => r[c])], key = JSON.stringify(t); let k = texts.get(key);
    if (!k) { k = texts.size + 1; texts.set(key, k); addT.run([k, blob(r.oracle_id), ...text.map(c => TDICT.includes(c) ? word(r[c]) : r[c])]); }
    // the picture's address follows from the id; only the number after "?" doesn't
    const base = `${front}${r.id[0]}/${r.id[1]}/${r.id}.jpg?`, u = r.image_url || "", img = u.startsWith(base) && /^\d+$/.test(u.slice(base.length)) ? Number(u.slice(base.length)) : r.image_url;
    addP.run([blob(r.id), k, img, ...dict.map(c => word(r[c])), ...plain.map(c => r[c])]); n++;
  }
  rows.free(); [addD, addT, addP].forEach(s => s.free());
  for (const [k, v] of db.exec("SELECT key, value FROM meta")[0]?.values || []) out.run("INSERT INTO meta VALUES (?, ?)", [k, v]);
  const uuid = c => `CASE typeof(${c}) WHEN 'blob' THEN lower(substr(hex(${c}),1,8)||'-'||substr(hex(${c}),9,4)||'-'||substr(hex(${c}),13,4)||'-'||substr(hex(${c}),17,4)||'-'||substr(hex(${c}),21)) ELSE ${c} END`;
  const look = (c, t) => `CASE typeof(${t}.${c}) WHEN 'integer' THEN (SELECT v FROM dict WHERE k = ${t}.${c}) ELSE ${t}.${c} END AS ${c}`;
  out.run(`CREATE VIEW cards AS SELECT p.k AS rowid, ${uuid("p.uid")} AS id, p.uid AS uid, ${uuid("t.oracle")} AS oracle_id,
      CASE typeof(p.img) WHEN 'integer' THEN '${front}'||substr(lower(hex(p.uid)),1,1)||'/'||substr(lower(hex(p.uid)),2,1)||'/'||${uuid("p.uid")}||'.jpg?'||p.img ELSE p.img END AS image_url,
      ${text.map(c => TDICT.includes(c) ? look(c, "t") : `t.${c}`).join(", ")}, ${dict.map(c => look(c, "p")).join(", ")}, ${plain.map(c => `p.${c}`).join(", ")}
      FROM prints p JOIN txt t ON t.k = p.t; COMMIT; VACUUM`);
  const bytes = out.export(); out.close(); return { bytes, n };
}

if (process.argv[1] === import.meta.filename) {
  const { readFile, writeFile } = await import("node:fs/promises"), { gzipSync } = await import("node:zlib"), SQL = await (await import("sql.js")).default();
  const t = Date.now(), { bytes, n } = makeWebDb(SQL, new SQL.Database(await readFile(process.argv[2]))); await writeFile(process.argv[3], bytes);
  console.log(`${n} printings, ${(bytes.length / 1e6).toFixed(1)} MB, ${(gzipSync(bytes, { level: 9 }).length / 1e6).toFixed(1)} MB packed, ${Date.now() - t} ms`);
}

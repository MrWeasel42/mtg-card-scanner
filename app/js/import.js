/* Importing a collection from another app: a CSV file, or pasted text. Three steps, so nothing is added before you've seen it:
     importRead(text)      -> what each line says, whichever app wrote it
     importFind(read)      -> the exact printing of each line, 75 to a request
     importAdd(read, to)   -> into the collection, with an undo
   Tests: tools/app-check/import.test.js has a sample of each app's file. */
"use strict";

// ------------------------------------------------------------------------------------------------ reading the file
/** The text in a file. Excel saves "Unicode text" as UTF-16, and plain CSV in the PC's own letters. */
function importText(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0x50 && b[1] === 0x4b) throw new Error("That's an Excel or zip file. Open it, save it as CSV, and pick the CSV.");
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) throw new Error("That's a PDF. Pick the CSV file your other app made.");
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("windows-1252").decode(b); }
}
const imKey = s => foldText(s).replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** What the apps call each column (as imKey writes them), best first. */
const IM_COLS = {
  id: ["scryfall id", "scryfallid", "scryfall uuid"], tcg: ["product id", "tcgplayer id", "tcgplayer product id", "tcgp product id"],
  simple: ["simple name", "english card name", "english name"], name: ["name", "card name", "card", "product name", "cardname"],
  code: ["set code", "edition code", "setcode", "set id", "set abbreviation"], set: ["set name", "edition name", "set", "edition", "expansion", "expansion name"],
  num: ["collector number", "collectors number", "card number", "number", "collector no", "collector"],
  qty: ["quantity", "count", "qty", "quantityx", "amount", "total quantity", "reg qty", "regular qty"], fqty: ["foil quantity", "foil qty", "foil count"],
  fin: ["foil", "finish", "is foil", "foil etched", "printing", "extras", "variant"], cond: ["condition", "card condition"], lang: ["language", "lang"],
  binder: ["binder name", "binder", "folder name", "folder", "container name"], btype: ["binder type"], tags: ["tags", "tag"],
  paid: ["purchase price", "price bought", "price paid", "acquired price", "cost"], cur: ["purchase price currency", "purchase currency"],
  got: ["date acquired", "acquired date", "date i got it", "purchase date", "date bought", "date added", "acquired"], how: ["how acquired", "how i got it"],
  mis: ["misprint"], alt: ["altered", "altered art", "alter"], sig: ["signed", "is signed"], by: ["signed by"], proxy: ["proxy"],
  gco: ["grading company", "grader"], grade: ["grade"], cert: ["cert number", "certification number", "cert"], game: ["product line", "game", "tcg"] };
/** Which app a header is from, for the preview ("This looks like a Moxfield file"). */
const IM_APPS = [["Schmidt TCG", ["how acquired"]], ["ManaBox", ["binder type"]], ["ManaBox", ["manabox id"]], ["Dragon Shield", ["folder name", "card name", "printing"]], ["Delver Lens", ["quantityx"]],
  ["TCGplayer", ["simple name"]], ["TCGplayer", ["tcgplayer id"]], ["Moxfield", ["tradelist count", "last modified"]], ["Moxfield", ["tradelist count", "proxy"]], ["Deckbox", ["tradelist count"]],
  ["Archidekt", ["edition code", "multiverse id"]], ["Archidekt", ["edition code", "finish"]], ["Helvault", ["scryfall id", "extras"]], ["EchoMTG", ["reg qty"]], ["MTGGoldfish", ["card", "set id"]], ["Deckstats", ["is foil", "is signed"]]];
/** The TCGplayer app can leave the header line out. */
const IM_TCG_HEAD = "Quantity,Name,Simple Name,Set,Card Number,Set Code,Printing,Condition,Language,Rarity,Product ID,SKU".split(",");
const IM_LANGS = { english: "en", spanish: "es", espanol: "es", sp: "es", french: "fr", francais: "fr", german: "de", deutsch: "de", italian: "it", italiano: "it", portuguese: "pt", "portuguese brazil": "pt", portugues: "pt",
  japanese: "ja", jp: "ja", jap: "ja", korean: "ko", kr: "ko", russian: "ru", chinese: "zhs", "simplified chinese": "zhs", "chinese simplified": "zhs", "chinese s": "zhs", cs: "zhs", "zh cn": "zhs", "zh hans": "zhs",
  "traditional chinese": "zht", "chinese traditional": "zht", "chinese t": "zht", ct: "zht", "zh tw": "zht", "zh hant": "zht", phyrexian: "ph", latin: "la", hebrew: "he", arabic: "ar", sanskrit: "sa", "ancient greek": "grc" };
/** "" when the file doesn't say (or it's no language we know). */
function imLang(v) { const k = imKey(v); return !k ? "" : IM_LANGS[k] || (/^(en|es|fr|de|it|pt|ja|ko|ru|zhs|zht|ph|la|he|ar|sa|grc|qya)$/.test(k) ? k : ""); }
function imFinish(v) {
  const k = imKey(v);
  return /etched/.test(k) ? "etched" : !k || /^(non|normal|regular|no\b|false|0$|n$)/.test(k) ? "nonfoil" : /foil|holo|^(true|yes|y|x|1)$/.test(k) ? "foil" : "nonfoil";
}
/** Any app's condition as one of ours. "Played" is the step before Heavily Played on Deckbox and Moxfield, and the last but one elsewhere. */
function imCond(v, app = "") {
  const k = imKey(v).replace(/ /g, "").replace(/foil$/, "");
  if (!k || /^(nm|m$|mt|mint|nearmint|gemmint)/.test(k)) return "Near Mint";
  if (/damaged|^dmg|^dm$|^d$|^poor|^po$|^pr$/.test(k)) return "Damaged";
  if (/heav|^hp/.test(k)) return "Heavily Played";
  if (/moderate|^mp/.test(k)) return "Moderately Played";
  if (/light|slight|^lp|^sp|^ex/.test(k)) return "Lightly Played";
  if (/^(good|gd|vg|verygood)/.test(k)) return "Moderately Played";
  if (/^(played|pl)$/.test(k)) return app === "Deckbox" || app === "Moxfield" ? "Moderately Played" : "Heavily Played";
  return "Near Mint";
}
/** "$1,234.50", "1.234,50" and "1,50" as a number; null when there's none. */
function imMoney(v) {
  let s = String(v ?? "").replace(/[^\d.,-]/g, ""); if (!/\d/.test(s)) return null;
  s = /,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, ""); const n = parseFloat(s); return isNaN(n) ? null : n;
}
/** -> { app, header, rows, skipped, fatal }. A row: { line, row (its cells), name, simple, id, tcg, code, set, num, qty, finish, condition, lang, binder… } */
function importRead(text) {
  text = String(text || "").replace(/^\uFEFF/, "").replace(/\0/g, "");
  const out = { app: "", header: [], rows: [], skipped: [], fatal: "" };
  if (!text.trim()) return { ...out, fatal: "There's nothing in that file." };
  if (/^\s*(<!doctype|<html|\{|\[\s*\{)/i.test(text)) return { ...out, fatal: "That's not a CSV file or a card list. In your other app, look for Export and pick CSV." };
  const top = text.split(/\r\n|\r|\n/).filter(x => x.trim()).slice(0, 12), said = top[0].match(/^"?sep=(.)"?/i);
  const probe = top[said ? 1 : 0] || "", bare = probe.replace(/"[^"]*"/g, ""), sep = said ? said[1] : [",", ";", "\t", "|"].map(c => [bare.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const cells = parseCsv(text, sep), at = cells.slice(0, 12).findIndex(r => { const k = r.map(imKey); return r.length > 1 && [...IM_COLS.name, ...IM_COLS.id, ...IM_COLS.simple].some(n => k.includes(n)); });
  let body;
  if (at >= 0) { out.header = cells[at]; body = cells.slice(at + 1); }
  else if (cells[0].length === 12 && /^\d+$/.test(cells[0][0].trim()) && /^\d+$/.test(cells[0][10].trim())) { out.header = IM_TCG_HEAD; body = cells; }
  else return importReadList(text, out);
  const h = out.header.map(imKey), I = {}; for (const k in IM_COLS) I[k] = IM_COLS[k].map(n => h.indexOf(n)).find(i => i >= 0) ?? -1;
  if (I.name < 0) { I.name = I.simple; I.simple = -1; }
  out.app = (IM_APPS.find(([, need]) => need.every(n => h.includes(n))) || [""])[0];
  const both = I.code < 0 && I.set >= 0;                                  // one set column: a code in some apps, a name in others
  for (const r of body) {
    const g = k => I[k] < 0 ? "" : String(r[I[k]] ?? "").trim(), yes = k => !/^(|false|no|0|n)$/i.test(g(k));
    const name = g("name") || g("simple"), skip = reason => out.skipped.push({ line: r.line, name: name || g("id") || "(blank name)", reason, row: r });
    if (/^(back of (a )?magic card|magic card back|card back)$/i.test(name)) { skip("Card back, not a card"); continue; }
    if (!name && !g("id")) { skip("No card name or Scryfall ID"); continue; }
    if (g("game") && !/magic|mtg/i.test(g("game"))) { skip(`Not a Magic card (${g("game")})`); continue; }
    if (yes("proxy")) { skip("Marked as a proxy"); continue; }
    const num = v => { const m = String(v).replace(/^[x×]\s*/i, "").match(/^(\d+)(?:[.,]0+)?\s*[x×]?$/i); return m ? +m[1] : NaN; };
    const q = I.qty < 0 || (!g("qty") && !g("fqty")) ? (I.qty < 0 && I.fqty >= 0 ? 0 : 1) : num(g("qty") || 0), fq = g("fqty") ? num(g("fqty")) : 0;
    if (isNaN(q) || isNaN(fq) || q + fq < 1) { skip(`Quantity is "${isNaN(fq) || !g("qty") ? g("fqty") : g("qty")}"`); continue; }
    const cv = g("cond"), money = I.cur >= 0 && g("cur") && !/^(usd|us\$|\$)$/i.test(g("cur")) ? null : imMoney(g("paid"));
    const x = { line: r.line, row: r, name, simple: g("simple"), id: g("id").toLowerCase(), tcg: /^\d+$/.test(g("tcg")) ? g("tcg") : "", code: both ? "" : g("code"), set: g("set"), num: g("num").replace(/^#/, "").replace(/\s*\/.*$/, "").trim(),
      condition: imCond(cv, out.app), lang: imLang(g("lang")), binder: g("binder"), btype: g("btype").toLowerCase(), tags: g("tags").split(/[,;|]/).map(t => t.trim()).filter(Boolean),
      paid: money || (money === 0 && out.app === "Schmidt TCG") ? money : null,                    // other apps write 0 for "not filled in"
      got: dayRead(g("got")), how: HOWS.some(w => w[0] === g("how").toLowerCase()) ? g("how").toLowerCase() : null,
      marks: { grade: gradeFrom(g("gco"), g("grade"), g("cert")), misprint: yes("mis"), altered: yes("alt"), signed: yes("sig") || yes("by"), signed_by: g("by") } };
    const fin = imFinish(g("fin")), finish = fin === "nonfoil" && /foil\s*$/i.test(cv) ? "foil" : fin;
    if (q) out.rows.push({ ...x, qty: q, finish }); if (fq) out.rows.push({ ...x, qty: fq, finish: "foil" });
  }
  if (!out.rows.length && !out.skipped.length) out.fatal = "That file has no cards in it.";
  return out;
}
/** No header line: a plain list like "4 Lightning Bolt (2X2) 117 *F*", the way deck lists are written. */
function importReadList(text, out) {
  const lines = text.split(/\r\n|\r|\n/).map((s, i) => ({ s: s.trim(), line: i + 1 })).filter(x => x.s), listy = lines.filter(x => /^\d+x?\s+\D/i.test(x.s)).length;
  if (listy < lines.length / 2) return { ...out, fatal: `Couldn't find a column with the card names, so nothing was imported. The first line has: ${lines[0].s.slice(0, 120)}` };
  out.app = "list"; out.header = ["Card"];
  for (const { s, line } of lines) {
    if (!/^(SB:\s*)?\d+x?\s/i.test(s)) continue;                        // "Deck", "Sideboard", "// Lands"
    const l = listLine(s.replace(/^SB:\s*/i, ""));
    out.rows.push({ line, row: [s], name: l.name, simple: "", id: "", tcg: "", code: l.set || "", set: "", num: l.num || "", qty: l.qty, finish: l.foil || "nonfoil", condition: "Near Mint", lang: "", binder: "", btype: "", tags: [], paid: null, got: null, how: null, marks: {} });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ finding the printings
const imFront = s => tightName(String(s || "").split(/\s*\/\/?\s*/)[0]);
/** TCGplayer puts the version in the name: "Sol Ring (Borderless) (0123)". */
const imBare = s => String(s || "").replace(/(\s*[([][^()[\]]*[)\]])+\s*$/, "").replace(/\s+-\s+(borderless|extended art|showcase|foil etched).*$/i, "").trim() || String(s || "");
const imNames = x => [...new Set([x.name, x.simple, imBare(x.name)].filter(Boolean))];
const imSame = (c, x) => !!c && (!x.name || imNames(x).some(n => { const f = imFront(n); return f && [c.name, c.altName, ...(c.name || "").split(" // "), ...(c.altName || "").split(" // ")].some(m => m && imFront(m) === f); }));
const imNum = n => String(n ?? "").toLowerCase().replace(/^0+(?=.)/, "");
/** One request, tried again when Scryfall is busy. null = Scryfall says there's none; throws when it can't be reached. */
async function imAsk(path, opts) {
  for (let go = 0; ; go++) {
    const wait = Math.max(Cards._blocked - Date.now(), go ? 1000 * go : 0); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    try { return await Cards.api(path, opts); } catch (e) { if (go >= 3 || navigator.onLine === false) throw e; }
  }
}
const IM_REAL = "lang = 'en' AND (layout IS NULL OR layout NOT IN ('token_back','art_series'))";
/** Lower case name, whole or only its front side, to the names in the card database that it can mean. Asking the database about
    each line went through every card once per line: minutes for a long list. */
function imNameMap() {
  const m = new Map(), add = (k, n) => { const e = m.get(k); if (!e) m.set(k, [n]); else if (!e.includes(n)) e.push(n); };
  try { for (const { name } of Cards.sql(`SELECT DISTINCT name FROM cards WHERE ${IM_REAL}`)) { const k = name.toLowerCase(); add(k, name); for (let i = k.indexOf(" //"); i > 0; i = k.indexOf(" //", i + 1)) add(k.slice(0, i), name); } } catch { /* ask Scryfall */ }
  return m;
}
/** Many cards by {id}, {set, collector_number}, {name, set} or {name}: the card database on this device first, then Scryfall. */
async function imBatch(idents, tick = () => {}) {
  const seen = new Set(), out = []; let need = idents.filter(x => { const k = JSON.stringify(x); return !seen.has(k) && seen.add(k); }); const all = need.length;
  if (Cards.offline()) {
    const rest = [], byName = need.some(x => !x.id && !x.collector_number && !x.set) ? imNameMap() : null;
    for (const [i, x] of need.entries()) {
      if (i % 200 === 199) { tick(i, all); await new Promise(ok => setTimeout(ok)); }      // the page can show how far it is
      let r = null; try {
        r = x.id ? Cards.sql("SELECT * FROM cards WHERE id = ?", [x.id])[0]
          : x.collector_number ? Cards.sql("SELECT * FROM cards WHERE set_code = ? AND (collector_number = ? OR ltrim(collector_number,'0') = ?) LIMIT 1", [x.set, x.collector_number, x.collector_number])[0]
          : x.set ? Cards.sql(`SELECT * FROM cards WHERE (name = ? COLLATE NOCASE OR name LIKE ?) AND ${IM_REAL} AND set_code = ? ORDER BY released_at DESC LIMIT 1`, [x.name, x.name + " //%", x.set])[0]
          : (ns => ns && Cards.sql(`SELECT * FROM cards WHERE name IN (${ns.map(() => "?").join(",")}) AND ${IM_REAL} ORDER BY released_at DESC LIMIT 1`, ns)[0])(byName.get(x.name.toLowerCase()));
      } catch { /* ask Scryfall */ }
      if (r) out.push(Cards.fromRow(r)); else rest.push(x);
    }
    need = rest;
  }
  for (let i = 0; i < need.length; i += 75) {
    tick(all - need.length + i, all);
    const d = await imAsk("/cards/collection", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifiers: need.slice(i, i + 75) }) });
    for (const x of d?.data || []) { const c = Cards.fromScryfall(x); Cards._mem.set(c.id, c); out.push(c); }
  }
  return out;
}
/** The sets a line can mean, surest first. Set names differ between sites ("Commander: Streets of New Capenna" is Scryfall's
    "New Capenna Commander"), so near ones are tried too: a wrong one doesn't have that card at that number. */
function imSets(x, sets) {
  const got = [], add = c => { c = String(c).toLowerCase(); if (c && !got.includes(c)) got.push(c); }, byCode = new Set(sets.map(s => s.code.toLowerCase()));
  if (x.code && /^[a-z0-9]{2,6}$/i.test(x.code)) add(x.code);
  if (x.set) {
    const k = imKey(x.set), exact = sets.filter(s => imKey(s.name) === k); exact.forEach(s => add(s.code));
    if (!exact.length && /^[a-z0-9]{2,6}$/i.test(x.set) && (byCode.has(x.set.toLowerCase()) || !/[a-z]{6}/i.test(x.set))) add(x.set);
    if (!got.length || (!exact.length && k.length > 6)) {
      const words = s => new Set(imKey(s).split(" ").filter(w => !/^(the|of|and|a|in|universes|beyond|magic|gathering|edition|set|core|mtg)$/.test(w))), a = words(x.set);
      if (a.size) sets.map(s => { const b = words(s.name), n = [...a].filter(w => b.has(w)).length; return [b.size && (n === a.size || n === b.size) ? n / (a.size + b.size - n) : 0, s.code]; })
        .filter(s => s[0] >= 0.3).sort((p, q) => q[0] - p[0]).slice(0, 4).forEach(s => add(s[1]));
    }
  }
  return got;
}
/** Fills in row.c, and row.guess when the file didn't lead to one exact printing. Lines with no card go to read.skipped.
    Throws when the cards can't be looked up. */
async function importFind(read, say = () => {}) {
  const left = () => read.rows.filter(x => !x.c), tick = what => (n, of) => say(`Looking up ${what}: ${n.toLocaleString()} of ${of.toLocaleString()}…`);
  const ids = new Map((await imBatch(read.rows.filter(x => /^[0-9a-f-]{36}$/.test(x.id)).map(x => ({ id: x.id })), tick("cards"))).map(c => [c.id, c]));
  for (const x of read.rows) x.c = ids.get(x.id) || null;
  if (left().some(x => x.code || x.set)) {
    let sets = await Cards.sets(); if (!sets.length) { Cards._sets = null; sets = await Cards.sets(); if (!sets.length) { Cards._sets = null; throw new Error("no set list"); } }
    for (const x of left()) x.sets = imSets(x, sets);
    // set + number, and the name has to fit too: apps number a few promos and tokens their own way
    for (let k = 0; k < 6; k++) {
      const go = left().filter(x => x.num && x.sets[k]); if (!go.length) continue;
      const got = new Map((await imBatch(go.map(x => ({ set: x.sets[k], collector_number: imNum(x.num) })), tick("printings"))).map(c => [c.setCode.toLowerCase() + "|" + imNum(c.number), c]));
      for (const x of go) { const c = got.get(x.sets[k] + "|" + imNum(x.num)); if (imSame(c, x)) x.c = c; else if (c && !k) x.odd = c; }
    }
  }
  // TCGplayer's own number for the printing
  const tcg = [...new Set(left().map(x => x.tcg).filter(Boolean))], byTcg = new Map();
  if (Cards.offline()) for (let i = 0; i < tcg.length; i += 400) {
    const part = tcg.slice(i, i + 400).map(Number); try { for (const r of Cards.sql(`SELECT * FROM cards WHERE tcgplayer_id IN (${part.map(() => "?").join(",")})`, part)) if (!byTcg.has(String(r.tcgplayer_id))) byTcg.set(String(r.tcgplayer_id), Cards.fromRow(r)); } catch { /* ask Scryfall */ }
  }
  for (const [i, t] of tcg.entries()) {
    let c = byTcg.get(t) || byTcg.get(String(+t));
    if (!c) { if (i % 10 === 0) tick("printings")(i, tcg.length); const d = await imAsk("/cards/tcgplayer/" + t); c = d ? Cards.fromScryfall(d) : null; await new Promise(r => setTimeout(r, 110)); }
    if (c) byTcg.set(t, c);
  }
  for (const x of left()) { const c = byTcg.get(x.tcg); if (imSame(c, x)) x.c = c; }
  // the right set, with no number (or one that isn't there)
  const front = n => n.split(/\s*\/\/?\s*/)[0].trim();
  for (const pick of [x => x.name, x => x.simple || imBare(x.name)]) {
    const go = left().filter(x => x.sets?.length && x.name); if (!go.length) break;
    const got = new Map((await imBatch(go.map(x => ({ name: front(pick(x)), set: x.sets[0] })), tick("cards"))).map(c => [c.setCode.toLowerCase() + "|" + imFront(c.name), c]));
    for (const x of go) { const c = got.get(x.sets[0] + "|" + imFront(pick(x))); if (c) { x.c = c; x.guess = x.num ? "number" : x.code || [c.setName, c.setCode].some(s => imKey(s) === imKey(x.set)) ? "" : "set"; } }
  }
  // the name alone: a normal printing of the card
  const named = [];
  for (const pick of [x => x.name, x => x.simple || imBare(x.name)]) {
    const go = left().filter(x => x.name); if (!go.length) break;
    const got = await imBatch(go.map(x => ({ name: front(pick(x)) })), tick("names")), by = new Map(); for (const c of got) for (const n of [c.name, ...c.name.split(" // ")]) if (!by.has(imFront(n))) by.set(imFront(n), c);
    for (const x of go) { const c = by.get(imFront(pick(x))); if (c) { x.c = c; named.push(x); } }
  }
  // set + number led to a card under another name: a name in another language, or a misspelled one
  const fuzzy = [...new Set(left().filter(x => x.name).map(x => imBare(x.name)))].slice(0, 100), close = new Map();
  for (const [i, n] of fuzzy.entries()) { tick("misspelled names")(i, fuzzy.length); const d = await imAsk("/cards/named?fuzzy=" + encodeURIComponent(n)); if (d) close.set(n, Cards.fromScryfall(d)); }
  for (const x of left()) { const c = close.get(imBare(x.name)); if (c && x.odd && c.oracleId === x.odd.oracleId) x.c = x.odd; else if (c) { x.c = c; named.push(x); } else if (x.odd && x.lang && x.lang !== "en") x.c = x.odd; }
  if (named.length) {
    say("Picking normal printings…"); const one = [...new Map(named.map(x => [x.c.oracleId || x.c.name, x.c])).values()];
    await Cards.standards(one); for (const x of named) { x.c = Cards.stdKnown(x.c) || x.c; x.guess = x.code || x.set ? "set" : "none"; }
  }
  for (const x of left()) read.skipped.push({ line: x.line, name: x.name || x.id, row: x.row, reason: ["Not found on Scryfall", x.id ? "by ID" : "", x.num && (x.code || x.set) ? `as ${(x.code || x.set)} #${x.num}` : "", x.name ? "by name" : ""].filter(Boolean).join(", ").replace("Scryfall, ", "Scryfall ") });
  read.rows = read.rows.filter(x => x.c); read.skipped.sort((a, b) => a.line - b.line);
  for (const x of read.rows) {                                            // "normal" for a card that only comes in foil, "foil" for one that's only etched
    const f = x.c.finishes || []; if (f.length && !f.includes(x.finish)) { if (x.finish === "nonfoil") x.finish = f[0]; else if (x.finish === "foil" && f.includes("etched")) x.finish = "etched"; else if (x.finish === "etched" && f.includes("foil")) x.finish = "foil"; }
  }
  return read;
}

// ------------------------------------------------------------------------------------------------ adding them
/** Normal basic lands in the file that stay out of the collection (see offBasic). to: where cards without a binder go. */
function imBasics(read, to) {
  const at = new Map(folders().map(f => [f.name.toLowerCase(), f.id]));
  return read.rows.filter(x => !(x.binder && !at.has(x.binder.toLowerCase()) && /wish|list/.test(x.btype)) && skipBasic(x.c, { finish: x.finish, condition: x.condition, lang: x.lang, marks: x.marks }, x.binder ? at.get(x.binder.toLowerCase()) : to));
}
let IM_LAST = null;       // the last import on this screen: { lines: Map(row id -> copies added), folders, key }
/** Every copy goes on a line of its own kind (same printing, finish, condition, language, price, day), so nothing you have is changed. */
async function importAdd(read, folder = null, say = () => {}) {
  const binders = new Map(folders().map(f => [f.name.toLowerCase(), f.id])), undo = { lines: new Map(), folders: [], key: read.key }, at = wishMark(), got = []; let cards = 0;
  const wanted = new Map(Store.rows("items").filter(isWish).map(i => [i.id, i.qty]));       // the file's own wishlist stays: only what was wanted before comes off
  for (const [n, x] of read.rows.entries()) {
    let folder_id = folder; const b = x.binder.toLowerCase();
    if (b) {
      if (!binders.has(b)) { const f = Store.save("folders", { name: x.binder, kind: x.btype.includes("wish") ? "wishlist" : ["list", "box"].includes(x.btype) ? x.btype : "binder" }); binders.set(b, f.id); undo.folders.push(f.id); }
      folder_id = binders.get(b);
    }
    const it = addCopies(x.c, { qty: x.qty, finish: x.finish, condition: x.condition, folder_id, source: "import", tags: x.tags, lang: x.lang || x.c.lang || "en", acquired_at: x.got, got: { purchase_price: x.paid, ...(x.how ? { acquired_how: x.how } : {}) }, marks: x.marks, wish: false }); got.push([it, x.qty]);
    undo.lines.set(it.id, (undo.lines.get(it.id) || 0) + x.qty); cards += x.qty;
    if (n % 200 === 199) { say(`Adding cards: ${(n + 1).toLocaleString()} of ${read.rows.length.toLocaleString()}…`); await new Promise(ok => setTimeout(ok)); }
  }
  for (const [it, n] of got) wishGot(it, n, wanted);
  undo.wish = wishSince(at); IM_LAST = undo; imSeen(read.key, Date.now()); snapValue(); Sync.run();
  return cards;
}
/** Takes back exactly what the last import added. */
function importUndo() {
  const u = IM_LAST; if (!u) return 0; IM_LAST = null; let n = 0;
  for (const [id, q] of u.lines) { const i = Store.get("items", id); if (!i) continue; n += Math.min(q, i.qty); if (i.qty > q) Store.save("items", { ...i, qty: i.qty - q }); else Store.remove("items", id); }
  wishBack(u.wish);
  for (const id of u.folders) if (!Store.rows("items").some(i => i.folder_id === id)) Store.remove("folders", id);
  imSeen(u.key, 0); snapValue(); Sync.run(); return n;
}
/** When this very file was imported on this device before (so it isn't added twice by accident). at: remember it, 0 forgets. */
function imSeen(key, at) {
  let m = {}; try { m = JSON.parse(lsGet("imported", "{}")) || {}; } catch { /* start over */ }
  if (at === undefined) return m[key] || 0;
  if (at) m[key] = at; else delete m[key]; lsSet("imported", JSON.stringify(Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 20))));
}
const imHash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return `${Sync.user?.id || ""}:${s.length}:${h}`; };

// ------------------------------------------------------------------------------------------------ the screen
const importCard = () => `<div class="card-s"><div style="font-weight:600;font-size:17px">Already have your collection in another app?</div><p class="muted" style="margin:6px 0 12px">Bring it over from ManaBox, Moxfield, Dragon Shield, TCGplayer and others. No need to scan it all again.</p><button class="btn primary" onclick="go('import')">${icon("upload")} Import my collection</button></div>`;
/** Where Export is in each app. */
const IM_HOW = [["ManaBox", "Collection tab, then the menu at the top right, then export as CSV. Your binders come over too."],
  ["Moxfield", "On the website: Collection, then More, then Export CSV."],
  ["Dragon Shield", "In the app: open the folder's menu and export it. On the website: the Export button."],
  ["TCGplayer app", "In the app's settings, set the export format to CSV. Then in your collection's menu, pick Export to file."],
  ["Archidekt", "Collection, then Export. Leave Edition Code, Foil and Scryfall ID ticked, and tick Quantity and Collector Number if they aren't."],
  ["Deckbox", "Open your inventory, then Tools, then Export."],
  ["Delver Lens", "Export as CSV, and pick All fields."],
  ["Something else", "Look for Export or Download and pick CSV. Any file with a column of card names works. A set code and collector number, or a Scryfall ID, gets you the exact printing."]];
V.import = () => { const fs = folders().filter(f => f.kind !== "deckfolder"); return `<div class="panel"><h2 style="margin-top:0">Import your collection</h2>
    <p class="muted">Pick the CSV file from your other app. You'll see what's in it before anything is added.</p>
    <label class="btn primary" style="display:inline-flex;cursor:pointer">${icon("upload")} Choose a file<input type="file" id="im_file" accept=".csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values,text/comma-separated-values,application/csv,application/vnd.ms-excel,application/octet-stream" style="position:absolute;opacity:0;width:1px;height:1px"></label>
    <div id="im_msg" class="small" style="margin-top:10px" role="status"></div>
    <details style="margin-top:12px"><summary>How do I get the file out of my other app?</summary>${IM_HOW.map(([a, t]) => `<p style="margin:10px 0"><b>${a}</b><br><span class="muted">${t}</span></p>`).join("")}</details>
    <details style="margin-top:12px"><summary>Paste a list instead</summary><textarea id="im_text" rows="7" style="margin-top:10px" placeholder="4 Lightning Bolt (2X2) 117&#10;1 Sol Ring"></textarea><button class="btn" style="margin-top:8px" onclick="importStart($('#im_text').value)">Read the list</button></details>
    ${fs.length ? `<label class="f" style="margin-top:14px"><span>Put cards with no binder name into</span><select id="im_f"><option value="">The collection (no binder)</option>${fs.map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join("")}</select></label>` : ""}
    ${IM_LAST ? `<button class="btn outline" onclick="importTakeBack()">Undo the last import</button>` : ""}</div>
  <div class="panel"><h2 style="margin-top:0">Export</h2><p class="muted small">ManaBox-format CSV (also imports into Moxfield and most other sites).</p>
    <div class="row wrap"><button class="btn" onclick="exportRows(collectionRows(),'Collection')">⇩ Whole collection</button>${fs.map(f => `<button class="btn small" onclick="exportRows(collectionRows('${f.id}'),folderName('${f.id}'))">⇩ ${esc(f.name)}</button>`).join("")}</div></div>
  <div class="panel"><h2 style="margin-top:0">Decks</h2><p class="muted small">Decks go on the Decks page (＋ New deck): paste a list or a link from Moxfield, Archidekt or ManaBox.</p></div>`; };
V.import.after = () => { $("#im_file").onchange = async e => { const f = e.target.files[0]; if (!f) return; e.target.value = "";
  let t; try { t = importText(await f.arrayBuffer()); } catch (x) { return importReport({ fatal: x.message || "Couldn't open that file." }); }
  importStart(t); }; };
function importTakeBack() { const n = importUndo(); closeSheet(); redraw(); toast(`Undone: ${n.toLocaleString()} card${n === 1 ? "" : "s"} taken back out.`); }
let IM_BUSY = false;
async function importStart(text) {
  if (IM_BUSY) return; IM_BUSY = true;
  const to = $("#im_f")?.value || null, say = t => { const m = $("#im_msg"); if (m) m.innerHTML = t ? `<span class="spinner"></span> ${esc(t)}` : ""; };
  try {
    say("Reading the file…"); const read = importRead(text); read.key = imHash(text); if (read.fatal) return importReport(read);
    try { await importFind(read, say); } catch (e) { console.warn("import", e); return importReport({ fatal: "Couldn't reach Scryfall to look up the cards. Check your internet connection and try again. Nothing was imported." }); }
    if (!read.rows.length) return importReport({ ...read, added: 0, cards: 0 });
    read.basics = imBasics(read, to); if (read.basics.length) { const out = new Set(read.basics); read.rows = read.rows.filter(x => !out.has(x)); }
    say(""); IM_BUSY = false; if (!await importPreview(read, to) || IM_BUSY) return;      // not busy while asking: leaving the page never answers
    IM_BUSY = true;
    say("Adding cards…"); const cards = await importAdd(read, to, say);
    if (route.v === "import") redraw(); importReport({ ...read, added: read.rows.length, cards });
  } catch (e) { console.warn("import", e); importReport({ fatal: "Something went wrong reading that file. If it keeps happening, send it to Eric." }); }
  finally { IM_BUSY = false; say(""); }
}
const imCount = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;
const imSkips = xs => `<div style="max-height:32vh;overflow:auto;border:1px solid var(--line);border-radius:8px">${xs.slice(0, 300).map(x => `<div class="row" style="padding:7px 10px;border-bottom:1px solid var(--line);align-items:flex-start"><span class="muted small" style="min-width:58px">Line ${x.line}</span><div class="grow"><div>${esc(x.name)}</div><div class="muted small">${esc(x.reason)}</div></div></div>`).join("")}${xs.length > 300 ? `<div class="muted small" style="padding:8px 10px">+${xs.length - 300} more</div>` : ""}</div>`;
/** What's in the file, before anything is added. Resolves true for "Add them". */
function importPreview(read, to) {
  const less = (read.basics || []).reduce((t, x) => t + x.qty, 0), n = read.rows.reduce((t, x) => t + x.qty, 0), names = [...new Set(read.rows.map(x => x.binder).filter(Boolean))], have = Store.rows("items").filter(inColl).reduce((t, i) => t + i.qty, 0), was = imSeen(read.key);
  const value = read.rows.reduce((t, x) => t + (copyPrice(x.c, x.finish, x.condition, x.lang || x.c.lang) || 0) * x.qty, 0), guess = read.rows.filter(x => x.guess), show = [...read.rows].sort((a, b) => (Cards.price(b.c, b.finish) || 0) - (Cards.price(a.c, a.finish) || 0)).slice(0, 12);
  return new Promise(ok => {
    const done = v => { closeSheet(); ok(v); };
    sheet(`<div class="shead" style="margin:-14px -18px 12px">Ready to import</div>
      <div style="font-size:22px;font-weight:700">${imCount(n, "card")}</div><div class="muted">${[read.app === "list" ? "from your list" : read.app ? `from ${read.app}` : "", `worth ${moneyK(value)} today`].filter(Boolean).join(", ")}</div>
      <div class="hscroll" style="margin:12px 0">${show.map(x => `<div class="gc" style="pointer-events:none"><div class="img" style="background-image:url('${esc(x.c.image)}')"></div></div>`).join("")}</div>
      ${was ? `<p class="warn" style="font-weight:600">You already imported this file on ${new Date(was).toLocaleDateString()}. Adding it again gives you every card twice.</p>` : ""}
      <p class="small">${names.length ? `They go into ${names.length === 1 ? `the binder ${esc(names[0])}` : `${names.length} binders: ${esc(names.slice(0, 6).join(", "))}${names.length > 6 ? "…" : ""}`}.` : to ? `They go into ${esc(folderName(to))}.` : "They go into your collection."}${have ? ` They're added to the ${imCount(have, "card")} you already have here.` : ""}</p>
      ${less ? `<p class="small">Minus ${basicsText(less)}: normal basics stay out of your collection. Full art, foil and $1 or more basics are added. To bring them all in, turn on "Count normal basic lands" in Settings first.</p>` : ""}
      ${guess.length ? `<details style="margin:10px 0"><summary class="warn">${imCount(guess.length, "line")} didn't match an exact printing</summary><p class="muted small">These get a normal printing of the card. You can pick the right one later by tapping the card.</p><div class="small" style="max-height:22vh;overflow:auto">${guess.slice(0, 300).map(x => `<div>${esc(x.c.name)} <span class="muted">→ ${esc(x.c.setCode)} #${esc(x.c.number)}</span></div>`).join("")}</div></details>` : ""}
      ${read.skipped.length ? `<details style="margin:10px 0"><summary class="warn">${imCount(read.skipped.length, "line")} can't be imported</summary><div style="margin-top:8px">${imSkips(read.skipped)}</div></details>` : ""}
      <div class="row" style="margin-top:16px;gap:10px"><button class="btn grow" data-back>Cancel</button><button class="btn primary grow" data-a="go">Add ${imCount(n, "card")}</button></div>`,
      e => { if (e.target.closest("[data-a=go]")) done(true); }, { back: () => done(false) });
  });
}
/** The end-of-import dialog: what came in, every line that didn't with the reason (also as a CSV), and an undo. */
function importReport({ added = 0, cards = 0, skipped = [], header = [], basics = [], fatal }) {
  sheet(`<div class="shead" style="margin:-14px -18px 12px">${fatal || !added ? "Import failed" : skipped.length ? "Import finished, with skips" : "Import finished"}</div>
    ${fatal ? `<div class="bad" style="font-size:16px">${esc(fatal)}</div>` : added ? `<div style="font-size:18px;font-weight:600" class="good">✓ ${imCount(cards, "card")} added</div>` : `<div class="bad" style="font-size:16px">${basics.length ? "Only normal basic lands were found, and those stay out of your collection, so nothing was imported." : "None of the cards in that file could be found, so nothing was imported."}</div>`}
    ${skipped.length ? `<div class="warn" style="margin:12px 0 6px;font-weight:600">${imCount(skipped.length, "line")} couldn't be imported:</div>${imSkips(skipped)}<button class="btn text" data-a="dl">${icon("download")} Download these lines (CSV)</button>` : ""}
    <div class="row" style="margin-top:16px;gap:10px">${added ? `<button class="btn outline grow" data-a="undo">Undo</button><button class="btn primary grow" data-a="go">View collection</button>` : `<button class="btn primary grow" data-a="x">Close</button>`}</div>`,
  e => { const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
    if (a === "x") closeSheet();
    if (a === "undo") importTakeBack();
    if (a === "go") { closeSheet(); go("collection"); }
    if (a === "dl") download("skipped lines.csv", toCsv([[...header, "Reason"], ...skipped.map(x => [...x.row, x.reason])])); });
}

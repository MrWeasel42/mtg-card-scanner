/* Deck link reader: GET /api/deck-link?url=<a public deck link>
   Moxfield, Archidekt, ManaBox, TappedOut, MTGGoldfish, Deckstats, Scryfall, EDHREC and AetherHub block browsers from
   reading their decks from another site (CORS), so this small Vercel function reads the deck for the app and hands it
   back as a plain list the app's normal paste importer already understands:
     { site, name, format, description, text }
   `text` has section headers (Commander / Deck / Sideboard / Maybeboard), "1 Name (SET) 123" lines and #Tags.
   Only the sites below are fetched (no open proxy). */
"use strict";

const UA = "Mozilla/5.0 (compatible; SchmidtTCG/1.0; +https://schmidt-tcg.vercel.app)";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const FORMAT_WORDS = {
  commander: "commander", edh: "commander", "1v1commander": "commander", duelcommander: "commander", duel: "commander", cedh: "commander",
  paupercommander: "commander", pauperedh: "commander", predh: "commander", canadianhighlander: "commander",
  standard: "standard", futurestandard: "standard", alchemy: "standard", pioneer: "pioneer", explorer: "pioneer", modern: "modern",
  premodern: "legacy", legacy: "legacy", vintage: "vintage", pauper: "pauper", brawl: "brawl", standardbrawl: "brawl",
  historicbrawl: "brawl", oathbreaker: "oathbreaker", cube: "cube",
};
/** Archidekt's deckFormat numbers. */
const ARCHIDEKT_FORMATS = { 1: "standard", 2: "modern", 3: "commander", 4: "legacy", 5: "vintage", 6: "pauper", 7: "casual", 8: "casual",
  9: "standard", 10: "casual", 11: "commander", 12: "commander", 13: "brawl", 14: "oathbreaker", 15: "pioneer", 16: "casual",
  17: "commander", 18: "standard", 19: "pioneer", 20: "brawl", 21: "casual", 22: "legacy", 23: "commander", 24: "casual", 25: "commander" };
const fmtWord = f => FORMAT_WORDS[String(f || "").toLowerCase().replace(/[^a-z0-9]/g, "")] || (f ? "casual" : "");

class Oops extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

async function get(url, { json = false, browser = false, headers = {} } = {}) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: "follow", headers: { "User-Agent": browser ? BROWSER_UA : UA,
      Accept: json ? "application/json" : "text/html,text/plain,*/*", "Accept-Language": "en-US,en;q=0.9", ...headers } });
    if (r.status === 404) throw new Oops("That deck wasn't found. Is it public (or unlisted), and is the link right?", 404);
    if (r.status === 401 || r.status === 403) { const e = new Oops("The site wouldn't share that deck (it may be private).", 403); e.blocked = true; e.detail = `${r.headers.get("server") || ""} ${r.headers.get("cf-mitigated") || ""} ${(await r.text().catch(() => "")).slice(0, 60).replace(/\s+/g, " ")}`; throw e; }
    if (!r.ok) throw new Oops(`The deck site answered ${r.status}. Try again in a minute.`, 502);
    return json ? await r.json() : await r.text();
  } catch (e) {
    if (e instanceof Oops) throw e;
    throw new Oops(e.name === "AbortError" ? "The deck site took too long to answer." : "Couldn't reach the deck site.", 502);
  } finally { clearTimeout(t); }
}

const clean = s => String(s ?? "").replace(/[\r\n]+/g, " ").trim();
const line = (q, name, set, num, tags = []) => `${q} ${clean(name)}${set && num ? ` (${String(set).toUpperCase()}) ${num}` : ""}${tags.filter(Boolean).map(t => ` #${clean(t).replace(/#/g, "")}`).join("")}`;
/** boards: { commander: [lines], main: [...], side: [...], maybe: [...] } → one list with headers. */
function listText(boards) {
  const heads = { commander: "Commander", companion: "Companion", main: "Deck", side: "Sideboard", maybe: "Maybeboard" };
  return Object.entries(heads).filter(([k]) => boards[k]?.length).map(([k, h]) => `${h}\n${boards[k].join("\n")}`).join("\n\n");
}
const decodeHtml = s => String(s || "").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
const htmlTitle = (html, cut) => { const m = String(html).match(/<title[^>]*>([^<]*)<\/title>/i); let t = decodeHtml(m?.[1] || "").trim(); if (cut) t = t.replace(cut, "").trim(); return t; };
const metaContent = (html, prop) => { const m = String(html).match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, "i")) || String(html).match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, "i")); return decodeHtml(m?.[1] || "").trim(); };

// ------------------------------------------------------------------------------------------------ the sites
async function moxfield(u) {
  const id = u.pathname.match(/\/decks\/([\w-]+)/)?.[1]; if (!id) throw new Oops("That Moxfield link doesn't point at a deck.");
  let j = null, lastErr; const tried = [];
  for (const api of [`https://api2.moxfield.com/v3/decks/all/${id}`, `https://api2.moxfield.com/v2/decks/all/${id}`, `https://api.moxfield.com/v2/decks/all/${id}`]) {
    for (const browser of [false, true]) {
      try { j = await get(api, { json: true, browser, headers: { Origin: "https://moxfield.com", Referer: "https://moxfield.com/" } }); break; }
      catch (e) { lastErr = e; tried.push(`${api.split("/")[2]}${browser ? " (browser)" : ""}: ${e.status} ${e.detail || ""}`); if (e.status === 404) throw e; }
    }
    if (j) break;
  }
  if (!j && u.searchParams.get("debug") === "1") throw new Oops(tried.join(" | "), 502);
  if (!j) { const e = new Oops("Moxfield wouldn't share that deck with the app right now. On Moxfield tap More → Export → Copy plain text, then paste it here instead.", lastErr?.status || 502); throw e; }
  const tags = j.authorTags || {};
  const cardsOf = b => !b ? [] : Array.isArray(b) ? b : b.cards ? Object.values(b.cards) : Object.values(b);
  const board = k => cardsOf(j.boards ? j.boards[k] : j[k]).map(c => line(c.quantity || 1, c.card?.name, c.card?.set, c.card?.cn, tags[c.card?.name] || []));
  const boards = { commander: [...board("commanders"), ...board("signatureSpells")], companion: board("companions"), main: board("mainboard"),
    side: [...board("sideboard"), ...board("attractions"), ...board("stickers"), ...board("contraptions")], maybe: board("maybeboard") };
  return { site: "Moxfield", name: j.name || "", format: fmtWord(j.format === "none" ? "" : j.format), description: j.description || "", text: listText(boards) };
}

async function archidekt(u) {
  const id = u.pathname.match(/\/(?:api\/)?decks\/(\d+)/)?.[1]; if (!id) throw new Oops("That Archidekt link doesn't point at a deck.");
  const j = await get(`https://archidekt.com/api/decks/${id}/`, { json: true });
  const cats = new Map((j.categories || []).map(c => [c.name, c]));
  const boards = { commander: [], main: [], side: [], maybe: [] };
  for (const c of j.cards || []) {
    const cs = c.categories || [], name = c.card?.oracleCard?.name || c.card?.displayName || c.card?.name; if (!name) continue;
    const out = cs.some(n => cats.get(n) && cats.get(n).includedInDeck === false);
    const b = cs.includes("Commander") ? "commander" : cs.some(n => /^maybe/i.test(n)) ? "maybe" : cs.some(n => /^sideboard$/i.test(n)) ? "side" : out ? "maybe" : "main";
    const tags = cs.filter(n => !/^(commander|maybeboard|maybe|sideboard)$/i.test(n));
    boards[b].push(line(c.quantity || 1, name, c.card?.edition?.editioncode, c.card?.collectorNumber, tags));
  }
  return { site: "Archidekt", name: j.name || "", format: ARCHIDEKT_FORMATS[j.deckFormat] || "", description: (j.description || "").replace(/<[^>]+>/g, "").slice(0, 4000), text: listText(boards) };
}

/** ManaBox share pages are server-rendered (Astro). The deck rides along as JSON in the island props; read any object that
    looks like a card line, and fall back to the visible "1 Card Name" text. */
async function manabox(u) {
  if (!/\/decks\/[\w-]+/.test(u.pathname)) throw new Oops("That ManaBox link doesn't point at a deck.");
  const html = await get(u.href, { browser: true });
  if (/does not exist or has been removed/i.test(html)) throw new Oops("ManaBox says that deck doesn't exist or isn't shared anymore. In ManaBox use ⋮ → Share → Update link, then try again.", 404);
  const name = metaContent(html, "og:title") || htmlTitle(html, /\s*[-|•·]\s*ManaBox.*$/i);
  const found = [];
  // Astro islands: props="{...}" with Astro's [type, value] encoding
  const unAstro = v => Array.isArray(v) && v.length === 2 && typeof v[0] === "number" ? (v[0] === 1 ? v[1].map(unAstro) : v[0] === 0 && v[1] && typeof v[1] === "object" && !Array.isArray(v[1]) ? Object.fromEntries(Object.entries(v[1]).map(([k, x]) => [k, unAstro(x)])) : v[1]) : Array.isArray(v) ? v.map(unAstro) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unAstro(x)])) : v;
  const blobs = [];
  for (const m of html.matchAll(/\sprops="([^"]*)"/g)) { try { blobs.push(unAstro(JSON.parse(decodeHtml(m[1])))); } catch { /* not JSON */ } }
  for (const m of html.matchAll(/<script[^>]*type="application\/(?:ld\+)?json"[^>]*>([\s\S]*?)<\/script>/g)) { try { blobs.push(JSON.parse(m[1])); } catch { /* skip */ } }
  let meta = {};
  const walk = (o, board, depth = 0) => {
    if (!o || typeof o !== "object" || depth > 12) return;
    if (Array.isArray(o)) { o.forEach(x => walk(x, board, depth + 1)); return; }
    if (!meta.format && typeof o.format === "string") meta.format = o.format;
    if (!meta.description && typeof o.description === "string" && o.description.length > 3) meta.description = o.description;
    if (!meta.name && typeof o.name === "string" && (o.cards || o.boards || o.format)) meta.name = o.name;
    const nm = o.name || o.cardName || o.card?.name, q = o.quantity ?? o.qty ?? o.count ?? o.amount;
    if (typeof nm === "string" && Number.isFinite(+q) && +q > 0 && !o.cards) {
      const b = /commander/i.test(String(o.board ?? o.boardType ?? o.section ?? o.category ?? board ?? "")) || o.isCommander || o.commander === true ? "commander"
        : /side/i.test(String(o.board ?? o.boardType ?? o.section ?? board ?? "")) ? "side" : /maybe|consider/i.test(String(o.board ?? o.boardType ?? o.section ?? board ?? "")) ? "maybe" : "main";
      found.push({ b, l: line(+q, nm, o.setCode || o.set || o.card?.setCode || o.card?.set, o.collectorNumber || o.card?.collectorNumber) });
      return;
    }
    for (const [k, v] of Object.entries(o)) walk(v, /commander|side|maybe|consider/i.test(k) ? k : board, depth + 1);
  };
  blobs.forEach(b => walk(b, null));
  let text = "";
  if (found.length) { const boards = { commander: [], main: [], side: [], maybe: [] }; for (const f of found) boards[f.b].push(f.l); text = listText(boards); }
  else {   // plain page text: lines like "1 Sol Ring"
    const body = decodeHtml(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<(br|\/div|\/li|\/p|\/h\d|\/tr)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " "));
    text = body.split("\n").map(s => s.replace(/\s+/g, " ").trim()).filter(s => /^(\d+x?\s+\S|commander|deck|sideboard|maybeboard)/i.test(s)).join("\n");
  }
  if (!text.trim()) throw new Oops("Couldn't read that ManaBox deck. In ManaBox use ⋮ → Share → Text and paste the list here instead.", 422);
  return { site: "ManaBox", name: meta.name || name, format: fmtWord(meta.format), description: meta.description || "", text };
}

async function tappedout(u) {
  const slug = u.pathname.match(/\/mtg-decks\/([\w-]+)/)?.[1]; if (!slug) throw new Oops("That TappedOut link doesn't point at a deck.");
  const base = `https://tappedout.net/mtg-decks/${slug}/`;
  const [text, html] = await Promise.all([get(base + "?fmt=txt"), get(base).catch(() => "")]);
  const name = metaContent(html, "og:title") || htmlTitle(html, /\s*\(.*$|\s*[-|].*TappedOut.*$/i) || slug.replace(/-/g, " ");
  const fmt = (html.match(/\/mtg-decks\/search\/\?format=([\w-]+)/) || [])[1] || (html.match(/<a[^>]+href="\/mtg-decks\/[\w-]*?(commander|edh|modern|standard|pioneer|legacy|vintage|pauper|brawl|oathbreaker)/i) || [])[1];
  if (/<html/i.test(text)) throw new Oops("TappedOut didn't send the list. Is the deck public?", 422);
  return { site: "TappedOut", name, format: fmtWord(fmt), description: "", text };
}

/** MTGGoldfish keeps the whole deck in hidden form inputs on the deck page (name, list, maybeboard, format, commander). */
async function goldfish(u) {
  let id = u.pathname.match(/\/deck\/(?:download\/|arena_download\/|visual\/)?(\d+)/)?.[1];
  if (!id && /\/archetype\//.test(u.pathname)) id = ((await get(u.href)).match(/\/deck\/(\d+)/) || [])[1];   // archetype → its newest list
  if (!id) throw new Oops("That MTGGoldfish link doesn't point at a deck. Open a specific deck and copy that link.");
  const html = await get(`https://www.mtggoldfish.com/deck/${id}`);
  const input = k => decodeHtml((html.match(new RegExp(`name="deck_input\\[${k}\\]"[^>]*value="([^"]*)"`)) || [])[1] || "");
  const deck = input("deck"), fmt = fmtWord(input("format")), cmds = [input("commander"), input("commander_alt")].filter(Boolean);
  if (!deck.trim()) throw new Oops("Couldn't find the list on that MTGGoldfish page.", 422);
  const parts = deck.trim().split(/\r?\n\s*\r?\n/), main = parts[0].split(/\r?\n/), side = parts.slice(1).join("\n").split(/\r?\n/).filter(Boolean);
  const isCmd = n => cmds.some(c => n.replace(/^\d+x?\s+/, "").trim().toLowerCase() === c.toLowerCase());
  const boards = { commander: [...main, ...side].filter(isCmd), main: main.filter(l => l.trim() && !isCmd(l)), side: side.filter(l => !isCmd(l)),
    maybe: input("maybeboard").split(/\r?\n/).filter(l => l.trim()) };
  const name = input("name") || htmlTitle(html, /\s*Deck\b.*$/);
  return { site: "MTGGoldfish", name, format: fmt, description: "", text: listText(boards) };
}

async function deckstats(u) {
  if (!/\/decks\/\d+\/\d+/.test(u.pathname)) throw new Oops("That Deckstats link doesn't point at a deck.");
  const base = `https://deckstats.net${u.pathname}`;
  const [text, html] = await Promise.all([get(`${base}?include_comments=1&export_txt=1`), get(base).catch(() => "")]);
  let name = ""; const t = text.replace(/^\/\/\s*NAME\s*:\s*(.*)$/mi, (_, n) => { name = n.trim(); return ""; }).replace(/^\/\/\s*(SOURCE|FORMAT|COMMENTS?)\s*:.*$/gmi, "");
  const fmt = (text.match(/^\/\/\s*FORMAT\s*:\s*(.*)$/mi) || [])[1] || (html.match(/"format"\s*:\s*"([^"]+)"/) || [])[1];
  return { site: "Deckstats", name: name || htmlTitle(html, /\s*[-|–].*$/), format: fmtWord(fmt), description: "", text: t.replace(/\s+#\s*!Commander/gi, " *CMDR*") };
}

async function scryfall(u) {
  const id = u.pathname.match(/\/decks\/([0-9a-f-]{36})/)?.[1]; if (!id) throw new Oops("That Scryfall link doesn't point at a deck.");
  const j = await get(`https://api.scryfall.com/decks/${id}/export/json`, { json: true });
  const boards = { commander: [], main: [], side: [], maybe: [] };
  for (const [k, list] of Object.entries(j.entries || {})) {
    const b = /command/i.test(k) ? "commander" : /side/i.test(k) ? "side" : /maybe|consider/i.test(k) ? "maybe" : /main|deck|nonland|lands/i.test(k) ? "main" : "maybe";
    for (const e of list || []) { const n = e.card_digest?.name || e.raw_text?.replace(/^\d+x?\s+/, ""); if (n && e.count) boards[b].push(line(e.count, n, e.card_digest?.set, e.card_digest?.collector_number)); }
  }
  return { site: "Scryfall", name: j.name || "", format: fmtWord(j.format), description: j.description || "", text: listText(boards) };
}

async function edhrec(u) {
  const hash = u.pathname.match(/\/deckpreview\/([\w-]+)/)?.[1]; if (!hash) throw new Oops("EDHREC links need to be a deck preview (edhrec.com/deckpreview/...), not an average deck page.");
  const j = await get(`https://json.edhrec.com/pages/deckpreview/${hash}.json`, { json: true });
  const cmd = (j.commanders || []).filter(Boolean);
  const main = (j.cards || j.deck || []).filter(n => !cmd.includes(n)).map(n => /^\d+\s/.test(n) ? n : `1 ${n}`);
  return { site: "EDHREC", name: cmd.join(" & ") || j.header || "", format: "commander", description: "", text: listText({ commander: cmd.map(n => `1 ${n}`), main }) };
}

async function aetherhub(u) {
  const id = u.pathname.match(/\/(?:Deck\/Public|Metagame\/[\w-]+\/Deck|Deck\/[\w-]+)\/(\d+)/i)?.[1] || u.pathname.match(/(\d{4,})/)?.[1];
  if (!id) throw new Oops("That AetherHub link doesn't point at a deck.");
  const j = await get(`https://aetherhub.com/Deck/FetchMtgaDeckJson?deckId=${id}&langId=0&simple=false`, { json: true });
  const boards = { commander: [], main: [], side: [], maybe: [] };
  for (const c of j.convertedDeck || []) { if (!c.name || !c.quantity) continue; const b = c.isCommander ? "commander" : c.isSideboard ? "side" : c.isMaybeboard ? "maybe" : "main"; boards[b].push(line(c.quantity, c.name, c.set, c.number)); }
  return { site: "AetherHub", name: j.name || "", format: fmtWord(j.format), description: "", text: listText(boards) };
}

const SITES = [
  [/(^|\.)moxfield\.com$/, moxfield], [/(^|\.)archidekt\.com$/, archidekt], [/(^|\.)manabox\.app$/, manabox],
  [/(^|\.)tappedout\.net$/, tappedout], [/(^|\.)mtggoldfish\.com$/, goldfish], [/(^|\.)deckstats\.net$/, deckstats],
  [/(^|\.)scryfall\.com$/, scryfall], [/(^|\.)edhrec\.com$/, edhrec], [/(^|\.)aetherhub\.com$/, aetherhub],
];
const SITE_NAMES = "Moxfield, Archidekt, ManaBox, TappedOut, MTGGoldfish, Deckstats, Scryfall, EDHREC or AetherHub";

async function readDeck(raw) {
  let u; try { u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : "https://" + raw.trim()); } catch { throw new Oops("That doesn't look like a link."); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Oops("That doesn't look like a link.");
  u.protocol = "https:";
  const site = SITES.find(([re]) => re.test(u.hostname.toLowerCase()));
  if (!site) throw new Oops(`The app can read deck links from ${SITE_NAMES}. For other sites, export the list as text and paste it.`);
  const r = await site[1](u);
  if (!r.text || !/\d/.test(r.text)) throw new Oops("That deck looks empty.", 422);
  return { ...r, name: clean(r.name).slice(0, 120), url: u.href };
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  const url = (req.query && req.query.url) || new URL(req.url, "https://x").searchParams.get("url");
  try {
    if (!url) throw new Oops("Add ?url=<deck link>.");
    const out = await readDeck(String(url));
    res.statusCode = 200; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(out));
  } catch (e) {
    res.statusCode = e.status || 500; res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: e instanceof Oops ? e.message : "Something went wrong reading that deck." }));
    if (!(e instanceof Oops)) console.error(e);
  }
};
module.exports.readDeck = readDeck;
module.exports.SITE_NAMES = SITE_NAMES;

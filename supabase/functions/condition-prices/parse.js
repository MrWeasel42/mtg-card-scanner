// What JustTCG answers, made small: {scryfall id: {nonfoil: {LP: [price, unix time]}, foil: {…}}}. Plain JS so node can test it.
const COND = { "near mint": "NM", "lightly played": "LP", "moderately played": "MP", "heavily played": "HP", "damaged": "DMG" };
const finishOf = p => { const s = String(p || "Normal").toLowerCase(); return s === "normal" ? "nonfoil" : s.includes("etched") ? "etched" : s === "foil" ? "foil" : null; };

export function parseCards(data) {
  const out = {};
  for (const c of data || []) {
    const id = c?.scryfallId; if (!id) continue;
    const e = out[id] || (out[id] = {});
    for (const v of c.variants || []) {
      const cond = COND[String(v.condition || "").toLowerCase()], fin = finishOf(v.printing);
      if (!cond || !fin || (v.language && v.language !== "English")) continue;
      if (typeof v.price !== "number" || !(v.price > 0) || (v.priceStatus && v.priceStatus !== "current")) continue;   // an aged-out price isn't a price
      const f = e[fin] || (e[fin] = {});
      if (!f[cond] || (v.lastUpdated || 0) > f[cond][1]) f[cond] = [v.price, v.lastUpdated || 0];
    }
  }
  return out;
}

/** The cards to ask about, in groups of `size`. Nothing due: nothing asked. The last group is topped up with the cards
    checked longest ago, so a request is never spent on one card while others could use it. */
export function plan(ids, fill, checked, { days, now, size = 20, max = 8 }) {
  const at = id => checked.has(id) ? checked.get(id) : 0;
  const due = [...new Set(ids)].filter(id => now - at(id) > days * 864e5), take = due.slice(0, size * max), have = new Set(due);
  if (take.length % size) {
    const extra = [...new Set(fill)].filter(id => !have.has(id) && now - at(id) > 864e5).sort((a, b) => at(a) - at(b));
    take.push(...extra.slice(0, size - take.length % size));
  }
  const groups = []; for (let k = 0; k < take.length; k += size) groups.push(take.slice(k, k + size));
  return { groups, left: Math.max(0, due.length - size * max) };
}

// What the app may put in the log: known fields only, cut to size. Shared with the tests (tools/app-check/scan_log.test.js).
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const PIC_MAX = 200000;
const s = (v, n) => typeof v === "string" && v ? v.slice(0, n) : null, list = v => (Array.isArray(v) ? v : []).slice(0, 6).map(x => String(x).slice(0, 12));
export const card = c => c && typeof c === "object" && UUID.test(c.id) ? { id: c.id, name: s(c.name, 200), set: s(c.set, 10), number: s(c.number, 20), finish: s(c.finish, 12), sure: !!c.sure } : null;
export const readOf = r => r && typeof r === "object" ? { name: s(r.name, 200), alt: s(r.alt, 200), off: Number.isInteger(r.off) ? r.off : null, sets: list(r.sets), numbers: list(r.numbers), tries: Number.isInteger(r.tries) ? r.tries : null } : null;
export const OUTCOMES = ["added", "fixed", "removed", "undone", "cleared", "later"];
/** The picture's bytes, or null if it isn't a JPEG of a sensible size. */
export function picture(b64) {
  if (typeof b64 !== "string" || !b64 || b64.length > PIC_MAX * 1.4) return null;
  let bin; try { bin = atob(b64); } catch { return null; }
  if (bin.length > PIC_MAX || !bin.startsWith("\xff\xd8\xff")) return null;
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

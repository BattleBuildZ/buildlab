// Repeatable updates. A revision describes records it wants to exist; this decides, row by row, what to do with the rows that
// are already there. Pure: no database access. The rules, in order:
//   tracked row (has the import key)
//     the revision's values are what the last update wrote   -> same (nothing to do)
//     the row still holds exactly what the last update wrote -> update (you never touched it)
//     the row differs from what the last update wrote        -> keep (your edit stays, listed in the report)
//   untracked row that matches by name                       -> adopt (tag it; fill blanks only; nothing you typed is overwritten)
//   nothing matches                                          -> create
// "content" fields are the revision's to maintain. "initial" fields (prices, owned counts, status, measured values, results) are
// yours: they are set only when a row is created, or filled when blank on a row that is adopted.

export type Json = string | number | boolean | null;
export type Vals = Record<string, Json>;

export const norm = (v: unknown): Json => {
  if (v === undefined || v === null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") {
    const t = v.trim();
    if (t === "") return null;
    // numeric columns can come back as "1.50" strings; compare them as numbers
    return /^-?\d+(\.\d+)?$/.test(t) && t.length < 16 ? Math.round(Number(t) * 1e6) / 1e6 : t;
  }
  return String(v);
};

// 53-bit string hash (cyrb53). Not a security feature: it only tells "same values" from "different values".
function cyrb53(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}
export function fingerprint(vals: Record<string, unknown>, fields: string[]): string {
  return cyrb53(JSON.stringify(fields.map((f) => [f, norm(vals[f])])));
}

export const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export type Existing = { id: string; importKey: string | null; importHash: string | null; vals: Vals };
export type Spec = {
  key: string;
  content: Vals;                 // maintained by the revision
  initial?: Vals;                // set on create, filled when blank on adopt
  force?: string[];              // content fields that are overwritten even on an adopted row
  match?: (e: Existing) => boolean;
  label: string;                 // what the report calls it
};
export type Action =
  | { op: "create"; key: string; label: string; values: Vals; hash: string }
  | { op: "update"; key: string; label: string; id: string; patch: Vals; hash: string; fields: string[] }
  | { op: "adopt"; key: string; label: string; id: string; patch: Vals; hash: string; filled: string[]; kept: string[] }
  | { op: "keep"; key: string; label: string; id: string; edited: string[] }
  | { op: "same"; key: string; label: string; id: string };
export type Result = { actions: Action[]; unclaimed: Existing[] };

// A value counts as "not filled in" when it is empty or only the default.
const BLANK = new Set<Json>([null, 0, false, "planned", "unchecked"]);
export const isBlank = (v: unknown) => BLANK.has(norm(v));

export function reconcile(existing: Existing[], specs: Spec[], contentFields: string[]): Result {
  const keys = new Set<string>();
  for (const s of specs) { if (keys.has(s.key)) throw new Error(`Duplicate import key: ${s.key}`); keys.add(s.key); }
  const byKey = new Map(existing.filter((e) => e.importKey).map((e) => [e.importKey as string, e]));
  const claimed = new Set<string>();
  const actions: Action[] = [];
  // Tracked rows first, so a name match can never steal a row that already belongs to another spec.
  for (const s of specs) { const e = byKey.get(s.key); if (e) claimed.add(e.id); }
  for (const s of specs) {
    const hash = fingerprint(s.content, contentFields);
    const tracked = byKey.get(s.key);
    if (tracked) {
      if (tracked.importHash === hash) { actions.push({ op: "same", key: s.key, label: s.label, id: tracked.id }); continue; }
      if (tracked.importHash === fingerprint(tracked.vals, contentFields)) {
        const fields = contentFields.filter((f) => f in s.content && norm(tracked.vals[f]) !== norm(s.content[f]));
        const patch: Vals = {}; for (const f of fields) patch[f] = s.content[f] ?? null;
        actions.push({ op: "update", key: s.key, label: s.label, id: tracked.id, patch, hash, fields });
        continue;
      }
      const edited = contentFields.filter((f) => f in s.content && norm(tracked.vals[f]) !== norm(s.content[f]));
      actions.push({ op: "keep", key: s.key, label: s.label, id: tracked.id, edited });
      continue;
    }
    const m = s.match ? existing.find((e) => !e.importKey && !claimed.has(e.id) && s.match!(e)) : undefined;
    if (m) {
      claimed.add(m.id);
      const patch: Vals = {}, filled: string[] = [], kept: string[] = [];
      for (const [f, v] of Object.entries({ ...s.content, ...(s.initial ?? {}) })) {
        if (s.force?.includes(f)) { if (norm(m.vals[f]) !== norm(v)) { patch[f] = v; filled.push(f); } continue; }
        if (isBlank(m.vals[f])) { if (norm(v) !== null && norm(m.vals[f]) !== norm(v) && !(isBlank(v))) { patch[f] = v; filled.push(f); } }
        else if (norm(m.vals[f]) !== norm(v)) kept.push(f);
      }
      actions.push({ op: "adopt", key: s.key, label: s.label, id: m.id, patch, hash, filled, kept });
      continue;
    }
    actions.push({ op: "create", key: s.key, label: s.label, values: { ...s.content, ...(s.initial ?? {}) }, hash });
  }
  return { actions, unclaimed: existing.filter((e) => !claimed.has(e.id)) };
}

export type Tally = { create: number; update: number; adopt: number; keep: number; same: number };
export const tally = (a: Action[]): Tally => {
  const t: Tally = { create: 0, update: 0, adopt: 0, keep: 0, same: 0 };
  for (const x of a) t[x.op]++;
  return t;
};
export const changes = (t: Tally) => t.create + t.update + t.adopt;

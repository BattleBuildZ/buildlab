// Order keys for steps. A key is a string of base-62 digits read as a fraction, so a new key can always be made between two others.
// Moving one step changes one key; nothing else is renumbered, and ids never change.
const D = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const idx = (c: string | undefined) => (c === undefined ? 0 : D.indexOf(c));

function mid(a: string, b: string | null): string {
  if (b !== null) {
    let n = 0;
    while ((a[n] ?? "0") === b[n]) n++;
    if (n > 0) return b.slice(0, n) + mid(a.slice(n), b.slice(n));
  }
  const da = idx(a[0]);
  const db = b !== null ? idx(b[0]) : 62;
  if (db - da > 1) return D[Math.round((da + db) / 2)];
  // Shorten to b's first digit, unless what is left of b is only zeros: then nothing could ever fit between the two.
  if (b !== null && b.length > 1 && /[^0]/.test(b.slice(1))) return b.slice(0, 1);
  return D[da] + mid(a.slice(1), null);
}

export const validKey = (k: string) => /^[0-9A-Za-z]{1,80}$/.test(k);

// A key strictly between a and b (a before b). null means "no neighbour on that side".
export function between(a: string | null, b: string | null): string {
  if (a !== null && b !== null && !(a < b)) throw new Error(`Cannot place a key between "${a}" and "${b}".`);
  const r = mid(a ?? "", b);
  if ((a !== null && !(a < r)) || (b !== null && !(r < b)) || !validKey(r)) throw new Error(`Could not make a key between "${a}" and "${b}".`);
  return r;
}

// n keys in order, all between a and b.
export function spread(a: string | null, b: string | null, n: number): string[] {
  const out: string[] = [];
  let prev = a;
  for (let i = 0; i < n; i++) { const k = between(prev, b); out.push(k); prev = k; }
  return out;
}

// Where to put an item so it ends up at position `index` of `keys` (the other items' keys, in order, without the moved item).
export function keyAt(keys: string[], index: number): string {
  const i = Math.max(0, Math.min(index, keys.length));
  return between(i > 0 ? keys[i - 1] : null, i < keys.length ? keys[i] : null);
}

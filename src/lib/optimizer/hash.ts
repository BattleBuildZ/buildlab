import type { Problem } from "./types";

// A short fingerprint of everything a plan depends on. A saved plan whose fingerprint differs from today's is "outdated".
export function inputHash(p: Problem): string {
  const parts = [...p.parts].sort((a, b) => a.id.localeCompare(b.id)).map((x) => [x.id, x.material.trim().toLowerCase(), x.qty, x.lengthMm, x.widthMm, x.thicknessMm]);
  const stock = p.stock.filter((s) => s.active).sort((a, b) => a.id.localeCompare(b.id)).map((s) => [s.id, s.material.trim().toLowerCase(), s.kind, s.thicknessMm, s.widthMm, s.lengthMm, s.available, s.owned, s.pricing]);
  const str = JSON.stringify([parts, stock, p.settings]);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

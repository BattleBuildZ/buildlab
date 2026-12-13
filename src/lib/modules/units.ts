import { inToMm, mmToIn } from "@/lib/convert";

// A length is typed in mm or in inches and kept as typed. For reading, the other unit is worked out (exactly, 25.4 mm per inch)
// and shown after it, so everything appears in both units without changing what was entered.
const trim = (n: number, digits: number) => String(Number(n.toFixed(digits)));

export type Pair = { typed: string; other: string | null; both: string };

export function lengthPair(mm: number | string | null | undefined, inch: number | string | null | undefined): Pair | null {
  const m = mm === null || mm === undefined || mm === "" ? null : Number(mm);
  const i = inch === null || inch === undefined || inch === "" ? null : Number(inch);
  if (m !== null && Number.isFinite(m) && i !== null && Number.isFinite(i)) {
    const a = `${trim(m, 3)} mm`, b = `${trim(i, 4)} in`;
    return { typed: a, other: b, both: `${a} · ${b}` };
  }
  if (m !== null && Number.isFinite(m)) { const o = `${trim(mmToIn(m), 4)} in`; return { typed: `${trim(m, 3)} mm`, other: o, both: `${trim(m, 3)} mm · ${o}` }; }
  if (i !== null && Number.isFinite(i)) { const o = `${trim(inToMm(i), 3)} mm`; return { typed: `${trim(i, 4)} in`, other: o, both: `${trim(i, 4)} in · ${o}` }; }
  return null;
}

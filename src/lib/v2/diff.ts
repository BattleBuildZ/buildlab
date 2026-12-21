// A small line diff for comparing two versions of a file. Longest common subsequence, with a size cap so a huge file cannot hang the page.
export type DiffLine = { type: "same" | "add" | "del"; text: string; a: number | null; b: number | null };

export function diffLines(before: string, after: string, cap = 1500): DiffLine[] | null {
  const A = before.split("\n"), B = after.split("\n");
  if (A.length > cap || B.length > cap) return null;
  const n = A.length, m = B.length;
  const w = m + 1;
  const dp = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i * w + j] = A[i] === B[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push({ type: "same", text: A[i], a: i + 1, b: j + 1 }); i++; j++; }
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) { out.push({ type: "del", text: A[i], a: i + 1, b: null }); i++; }
    else { out.push({ type: "add", text: B[j], a: null, b: j + 1 }); j++; }
  }
  while (i < n) { out.push({ type: "del", text: A[i], a: i + 1, b: null }); i++; }
  while (j < m) { out.push({ type: "add", text: B[j], a: null, b: j + 1 }); j++; }
  return out;
}

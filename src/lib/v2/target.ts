// BuildLab 2.0 is opt-in. It is only reachable when BUILDLAB_V2=on, and it only writes when the database it points at is
// a local one or the one the owner named. A preview deployment that points at the live database is therefore read-only until
// the owner sets BUILDLAB_V2_WRITE_HOST on purpose.
export function v2Enabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.BUILDLAB_V2 === "on";
}

export type WriteTarget = { allowed: boolean; host: string; reason: string };

export function writeTarget(env: Record<string, string | undefined> = process.env): WriteTarget {
  const raw = env.NEXT_PUBLIC_SUPABASE_URL;
  let host = "";
  try { host = raw ? new URL(raw).hostname : ""; } catch { host = ""; }
  if (!host) return { allowed: false, host: "", reason: "No database is configured." };
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return { allowed: true, host, reason: "Local development database." };
  const named = (env.BUILDLAB_V2_WRITE_HOST ?? "").trim().toLowerCase();
  if (named && named === host.toLowerCase()) return { allowed: true, host, reason: "This database was named in BUILDLAB_V2_WRITE_HOST." };
  return { allowed: false, host, reason: `This preview points at ${host}. Saving is switched off until BUILDLAB_V2_WRITE_HOST is set to that host.` };
}

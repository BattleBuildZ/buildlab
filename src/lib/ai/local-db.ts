// The mock AI provider is a test aid. It may only run against a database on this machine.
export function isLocalDatabase(env: Record<string, string | undefined> = process.env): boolean {
  const raw = env.NEXT_PUBLIC_SUPABASE_URL;
  try { return ["localhost", "127.0.0.1", "::1"].includes(raw ? new URL(raw).hostname : ""); } catch { return false; }
}

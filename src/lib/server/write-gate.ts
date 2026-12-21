"use server";

import { writeBlockedReason } from "@/lib/v2/guard";

// The browser uploads files straight to storage, which the server cannot intercept. So the upload helpers ask here first.
// The answer comes from the same guard as every other write.
export async function writeGate(): Promise<{ ok: true } | { ok: false; error: string }> {
  const reason = await writeBlockedReason();
  return reason ? { ok: false, error: reason } : { ok: true };
}

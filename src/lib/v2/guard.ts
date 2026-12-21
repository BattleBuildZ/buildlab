import { headers } from "next/headers";
import { v2Enabled, writeTarget } from "./target";

// One write guard for everything reachable from a 2.0 page, including the Classic server actions that 2.0 reuses.
// It sits on the database client itself, so no action can forget it: while the guard is closed, any request that would
// change data (table writes, storage uploads, moves and deletes, write functions) is refused before it leaves the server.
// Reading, signing in and creating download links still work. The guard is closed when BUILDLAB_V2 is on, the database is not
// a local one or the one named in BUILDLAB_V2_WRITE_HOST, and the request comes from a /v2 page (or from a page we cannot identify).
// Classic's own pages are not affected.

export const READ_ONLY_CODE = "BUILDLAB_V2_READ_ONLY";

// Database functions that only read. Every other function is treated as a write.
const READ_FUNCTIONS = new Set(["ai_month_spend_micros", "v2_step_doc"]);

/** True when this request would change data and so must be refused while the guard is closed. Pure, so it can be tested. */
export function isWriteRequest(method: string, url: string): boolean {
  let path = url;
  try { path = new URL(url).pathname; } catch { /* a relative path is used as is */ }
  if (path.includes("/auth/v1/")) return false; // sign in and session refresh are not data changes
  const m = method.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return false;
  if (path.includes("/storage/v1/object/sign/") || path.includes("/storage/v1/object/list/") || path.includes("/storage/v1/object/info")) return false; // download links and listings
  const rpc = path.match(/\/rest\/v1\/rpc\/([\w]+)/);
  if (rpc && READ_FUNCTIONS.has(rpc[1])) return false;
  return true;
}

/** True when the page that made this request is a 2.0 page. A request with no referring page is treated as 2.0 (fail closed). */
export function isFromV2(referer: string | null): boolean {
  if (!referer) return true;
  try { return new URL(referer).pathname === "/v2" || new URL(referer).pathname.startsWith("/v2/"); } catch { return true; }
}

/** The reason writes are refused for the current request, or null when they are allowed. Server-side only. */
export async function writeBlockedReason(env: Record<string, string | undefined> = process.env): Promise<string | null> {
  if (!v2Enabled(env)) return null;
  const t = writeTarget(env);
  if (t.allowed) return null;
  let referer: string | null = null;
  try { referer = (await headers()).get("referer"); } catch { return null; } // not inside a request: nothing to guard
  return isFromV2(referer) ? t.reason : null;
}

/** A fetch for the Supabase client that refuses data changes while the guard is closed. */
export async function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (isWriteRequest(method, url)) {
    const reason = await writeBlockedReason();
    if (reason) {
      const body = JSON.stringify({ code: READ_ONLY_CODE, message: reason, error: reason, statusCode: "403" });
      return new Response(body, { status: 403, headers: { "content-type": "application/json" } });
    }
  }
  return fetch(input, init);
}

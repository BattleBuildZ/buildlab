import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { guardedFetch } from "@/lib/v2/guard";
import { supabaseEnv } from "./env";

export async function createClient() {
  const cookieStore = await cookies();
  const { url, key } = supabaseEnv();
  return createServerClient(url, key, {
    global: { fetch: guardedFetch }, // 2.0 write guard: also covers the Classic actions that 2.0 reuses
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component; the proxy refreshes the session instead.
        }
      },
    },
  });
}

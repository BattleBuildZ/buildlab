import { redirect } from "next/navigation";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { requireV2 } from "@/lib/server/v2-data";
import "./v2.css";

export const metadata = { title: { default: "BuildLab 2.0", template: "%s · BuildLab 2.0" }, robots: { index: false } };

// BuildLab 2.0 only exists while BUILDLAB_V2=on. Otherwise every /v2 address is a plain 404 and the classic app is untouched.
export default async function V2Layout({ children }: { children: React.ReactNode }) {
  requireV2();
  if (!supabaseConfigured()) return <main className="v2-main"><div className="notice">BuildLab is not connected to a database yet. See the README.</div></main>;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  return <>{children}</>;
}

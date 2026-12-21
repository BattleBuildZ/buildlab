import { Suspense } from "react";
import { redirect } from "next/navigation";
import AssistantPanel from "@/components/buildlab/AssistantPanel";
import { aiFlag } from "@/lib/ai/providers";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import "./buildlab.css";

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  if (!supabaseConfigured()) return <main className="bl-main"><div className="notice">BuildLab is not connected to a database yet. See the README.</div></main>;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  // The assistant is mounted once for every screen, and only when the server switch is on. With it off nothing about it is rendered.
  return <>{children}{aiFlag() && <Suspense fallback={null}><AssistantPanel /></Suspense>}</>;
}

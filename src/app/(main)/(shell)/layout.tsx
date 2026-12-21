import Link from "next/link";
import { GlobalNav } from "@/components/buildlab/Nav";
import { Logo } from "@/components/buildlab/icons";
import { createClient } from "@/lib/supabase/server";

export default async function Shell({ children }: { children: React.ReactNode }) {
  const { data } = await (await createClient()).auth.getUser();
  const meta = (data.user?.user_metadata ?? {}) as { full_name?: string; name?: string };
  const initial = (meta.full_name ?? meta.name ?? data.user?.email ?? "").trim().charAt(0).toUpperCase();
  return (
    <>
      <header className="bl-top">
        <div className="bl-top-in">
          <Link href="/" className="bl-brand"><Logo /><span>Build<span>Lab</span></span></Link>
          <GlobalNav />
          {initial ? <span className="bl-avatar" role="img" aria-label="Your account">{initial}</span> : null}
        </div>
      </header>
      <main id="main" className="bl-main">{children}</main>
    </>
  );
}

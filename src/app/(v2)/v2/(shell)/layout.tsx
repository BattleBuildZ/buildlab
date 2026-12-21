import Link from "next/link";
import { GlobalNav } from "@/components/v2/Nav";
import { writeState } from "@/lib/server/v2-data";

export default function Shell({ children }: { children: React.ReactNode }) {
  const w = writeState();
  return (
    <>
      <header className="v2-top">
        <div className="v2-top-in">
          <Link href="/v2" className="v2-brand">Build<span>Lab</span></Link>
          <span className="v2-pill">2.0 preview</span>
          <GlobalNav />
          <Link href="/" className="btn btn-sm btn-ghost">Classic BuildLab</Link>
        </div>
      </header>
      {!w.allowed && <div className="v2-readonly" role="status">Read-only preview: {w.reason}</div>}
      <main id="main" className="v2-main">{children}</main>
    </>
  );
}

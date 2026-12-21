import Link from "next/link";
import { GlobalNav } from "@/components/buildlab/Nav";

export default function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="bl-top">
        <div className="bl-top-in">
          <Link href="/" className="bl-brand">Build<span>Lab</span></Link>
          <GlobalNav />
        </div>
      </header>
      <main id="main" className="bl-main">{children}</main>
    </>
  );
}

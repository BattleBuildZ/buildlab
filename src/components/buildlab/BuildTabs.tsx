"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Secondary navigation inside Build. Testing only shows when the project has the Testing workspace on.
export default function BuildTabs({ projectId, testing }: { projectId: string; testing: boolean }) {
  const p = usePathname();
  const base = `/projects/${projectId}/build`;
  const items = [
    { href: base, label: "Instructions", cur: p === base || p.startsWith(`${base}/import`) },
    ...(testing || p.startsWith(`${base}/testing`) ? [{ href: `${base}/testing`, label: "Testing", cur: p.startsWith(`${base}/testing`) }] : []),
    { href: `${base}/troubleshooting`, label: "Troubleshooting", cur: p.startsWith(`${base}/troubleshooting`) },
  ];
  return (
    <nav className="bl-subtabs" aria-label="Build sections">
      {items.map((i) => <Link key={i.href} href={i.href} aria-current={i.cur ? "page" : undefined}>{i.label}</Link>)}
    </nav>
  );
}

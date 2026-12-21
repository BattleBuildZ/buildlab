"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TAB_LABEL, type Tab } from "@/lib/build/features";

const GLOBAL = [
  { href: "/", label: "Home", exact: true },
  { href: "/projects", label: "Projects" },
  { href: "/workshop", label: "Workshop" },
  { href: "/library", label: "Library" },
  { href: "/settings", label: "Settings" },
];
export function GlobalNav() {
  const p = usePathname();
  return (
    <nav className="bl-nav" aria-label="BuildLab">
      {GLOBAL.map((g) => <Link key={g.href} href={g.href} aria-current={(g.exact ? p === g.href : p === g.href || p.startsWith(g.href + "/")) ? "page" : undefined}>{g.label}</Link>)}
    </nav>
  );
}
export function ProjectTabs({ projectId, tabs }: { projectId: string; tabs: Tab[] }) {
  const p = usePathname();
  const base = `/projects/${projectId}`;
  return (
    <nav className="tabs" aria-label="Project">
      {tabs.map((t) => {
        const href = t === "overview" ? base : `${base}/${t}`;
        const cur = t === "overview" ? p === base : p === href || p.startsWith(href + "/");
        return <Link key={t} href={href} aria-current={cur ? "page" : undefined}>{TAB_LABEL[t]}</Link>;
      })}
    </nav>
  );
}

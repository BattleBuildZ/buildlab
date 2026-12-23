"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TAB_LABEL, type Tab } from "@/lib/build/features";
import { Icon, NAV_ICON, TAB_ICON } from "./icons";

const GLOBAL = [
  { href: "/", label: "Home", exact: true },
  { href: "/projects", label: "Projects" },
  { href: "/boards", label: "Boards" },
  { href: "/workshop", label: "Workshop" },
  { href: "/inventory", label: "Inventory" },
  { href: "/library", label: "Library" },
  { href: "/settings", label: "Settings" },
];
export function GlobalNav() {
  const p = usePathname();
  return (
    <nav className="bl-nav" aria-label="BuildLab">
      {GLOBAL.map((g) => <Link key={g.href} href={g.href} aria-current={(g.exact ? p === g.href : p === g.href || p.startsWith(g.href + "/")) ? "page" : undefined}><Icon name={NAV_ICON[g.label]} /><span>{g.label}</span></Link>)}
    </nav>
  );
}
export function ProjectTabs({ projectId, tabs }: { projectId: string; tabs: Tab[] }) {
  const p = usePathname();
  const base = `/projects/${projectId}`;
  return (
    <nav className="tabs bl-tabs" aria-label="Project">
      {tabs.map((t) => {
        const href = t === "overview" ? base : `${base}/${t}`;
        const cur = t === "overview" ? p === base : p === href || p.startsWith(href + "/");
        return <Link key={t} href={href} aria-current={cur ? "page" : undefined}><Icon name={TAB_ICON[t]} /><span>{TAB_LABEL[t]}</span></Link>;
      })}
    </nav>
  );
}

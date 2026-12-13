import Link from "next/link";

// The four screens of a modular project. Server component: links only.
export default function ModulesNav({ projectId, current, openReview }: { projectId: string; current: "modules" | "hardware" | "sequence" | "review"; openReview?: number }) {
  const items = [
    ["modules", "Modules", `/projects/${projectId}/modules`],
    ["hardware", "Master hardware list", `/projects/${projectId}/hardware`],
    ["sequence", "Build sequence", `/projects/${projectId}/sequence`],
    ["review", openReview ? `Review (${openReview} open)` : "Review", `/projects/${projectId}/review`],
  ] as const;
  return <nav className="tabs" aria-label="Project screens">{items.map(([k, label, href]) => <Link key={k} href={href} aria-current={current === k ? "page" : undefined}>{label}</Link>)}</nav>;
}

export function SetupNotice({ message }: { message: string }) {
  return <div className="notice" role="status">{message}</div>;
}

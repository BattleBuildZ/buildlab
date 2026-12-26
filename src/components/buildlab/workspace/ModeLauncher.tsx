"use client";

import Link from "next/link";

// A workspace mode whose editor has not moved into the Assistant yet. It says so plainly and opens the existing editor,
// which is unchanged and still has all of its data. Nothing here saves or changes anything.
export default function ModeLauncher({ title, what, href, label }: { title: string; what: string; href: string; label: string }) {
  return (
    <div className="aw-empty" data-testid="aw-mode-launcher">
      <h2>{title}</h2>
      <p>{what}</p>
      <p className="hint">This editor opens inside the Assistant in a later step. Until then it opens in the project, and the conversation on the left is kept.</p>
      <p><Link className="btn btn-primary" href={href}>{label}</Link></p>
    </div>
  );
}

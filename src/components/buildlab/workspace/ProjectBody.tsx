"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import { savedScroll, setWorkspaceOpen, setWorkspaceSlot, useWorkspaceOpen } from "@/lib/workspace-store";

// The page area of a project. While the AI workspace is open the page is hidden (not removed), so every open form, typed
// text and scroll position is still there when the workspace closes. The workspace itself is drawn into the slot below.
export default function ProjectBody({ children }: { children: React.ReactNode }) {
  const open = useWorkspaceOpen();
  const path = usePathname();
  const slot = useRef<HTMLDivElement | null>(null);
  const was = useRef(false);
  const lastPath = useRef(path);

  // Picking another project tab leaves the workspace (the tab bar stays visible above it).
  useLayoutEffect(() => {
    if (lastPath.current !== path) { lastPath.current = path; setWorkspaceOpen(false); }
  }, [path]);
  // Going from the workspace back to the page puts the scroll exactly where it was; opening brings the workspace into view.
  useLayoutEffect(() => {
    if (!open && was.current) window.scrollTo(0, savedScroll());
    was.current = open;
    const el = slot.current;
    if (!open || !el) return;
    // Show the page's own header and tabs above the workspace, and give the workspace the rest of the screen.
    window.scrollTo(0, 0);
    const fit = () => el.style.setProperty("--aw-h", `${Math.max(440, window.innerHeight - el.getBoundingClientRect().top - 12)}px`);
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open]);

  return (
    <>
      <div className={`stack${open ? " aw-page-hidden" : ""}`} aria-hidden={open || undefined}>{children}</div>
      <div ref={(el) => { slot.current = el; setWorkspaceSlot(el); }} className="aw-slot" />
    </>
  );
}

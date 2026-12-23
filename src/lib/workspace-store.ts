// Whether the AI workspace is open, and where in the page it should appear.
// A tiny shared store so the Assistant (mounted once for the whole app) and the project page (which hides itself
// while the workspace is open) agree without passing props through every layout.
import { useSyncExternalStore } from "react";

let open = false;
let slot: HTMLElement | null = null;
let savedY = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export const getWorkspaceOpen = () => open;
export function setWorkspaceOpen(next: boolean) {
  if (next === open) return;
  // Remember where the page was scrolled so closing puts it back exactly there.
  if (next && typeof window !== "undefined") savedY = window.scrollY;
  open = next;
  emit();
}
export const savedScroll = () => savedY;
export function setWorkspaceSlot(el: HTMLElement | null) { if (el !== slot) { slot = el; emit(); } }

export const useWorkspaceOpen = () => useSyncExternalStore(subscribe, () => open, () => false);
export const useWorkspaceSlot = () => useSyncExternalStore(subscribe, () => slot, () => null);

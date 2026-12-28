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

// A message another screen wants in the Assistant's box (for example an issue from Troubleshooting). It waits to be read once by the Assistant. Nothing is sent: the person reads it and presses Send.
let prefill: string | null = null;
export function askAssistant(text: string) { prefill = text; emit(); }
export const takePrefill = () => { const t = prefill; prefill = null; return t; };
// A first message to SEND on arrival (from "What are we building today?"). It is addressed to ONE project and waits until the
// Assistant for that project picks it up, because the Assistant is rebuilt when the project changes (the message must survive
// that). It is sent once, in Suggest mode, so anything the Assistant proposes still waits for the person's review.
export type AutoSend = { text: string; mode: "ask" | "suggest" | "apply"; projectId: string };
let auto: AutoSend | null = null;
export function sendToAssistant(a: AutoSend) { auto = a; emit(); }
/** Takes the waiting message only if it is for this project; otherwise leaves it where it is. */
export const takeAutoSend = (projectId: string | null) => { if (!auto || !projectId || auto.projectId !== projectId) return null; const a = auto; auto = null; return a; };
export function onAutoSend(projectId: string | null, cb: (a: AutoSend) => void) { return subscribe(() => { const a = takeAutoSend(projectId); if (a) cb(a); }); }
// Hear about a message that arrives while the Assistant is already open.
export function onPrefill(cb: (text: string) => void) { return subscribe(() => { const t = takePrefill(); if (t) cb(t); }); }
export function setWorkspaceSlot(el: HTMLElement | null) { if (el !== slot) { slot = el; emit(); } }

export const useWorkspaceOpen = () => useSyncExternalStore(subscribe, () => open, () => false);
export const useWorkspaceSlot = () => useSyncExternalStore(subscribe, () => slot, () => null);

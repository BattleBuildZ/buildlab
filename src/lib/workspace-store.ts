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
// Assistant for that project picks it up. Two things make that safe: it is only ever TAKEN from an effect (a screen that is
// drawn and then thrown away while the page loads must not use it up), and a copy is kept for the browser tab so even a full
// page load into the new project still delivers it. It is sent once, in Suggest mode, so anything proposed waits for review.
export type AutoSend = { text: string; mode: "ask" | "suggest" | "apply"; projectId: string };
const KEY = "buildlab:first-message";
let auto: AutoSend | null = null;
const save = (a: AutoSend | null) => { try { if (typeof sessionStorage !== "undefined") { if (a) sessionStorage.setItem(KEY, JSON.stringify(a)); else sessionStorage.removeItem(KEY); } } catch { /* private mode: the in-memory copy still works */ } };
const saved = (): AutoSend | null => { try { const raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(KEY) : null; const v = raw ? JSON.parse(raw) : null; return v && typeof v.text === "string" && typeof v.projectId === "string" && ["ask", "suggest", "apply"].includes(v.mode) ? (v as AutoSend) : null; } catch { return null; } };
export function sendToAssistant(a: AutoSend) { auto = a; save(a); emit(); }
/** Looks at the waiting message without using it up (safe while drawing). Only if it is for this project. */
export const peekAutoSend = (projectId: string | null): AutoSend | null => { const a = auto ?? saved(); return a && projectId && a.projectId === projectId ? a : null; };
/** Takes the waiting message (call from an effect, not while drawing). Only if it is for this project; otherwise leaves it. */
export const takeAutoSend = (projectId: string | null): AutoSend | null => { const a = peekAutoSend(projectId); if (!a) return null; auto = null; save(null); return a; };
export function onAutoSend(projectId: string | null, cb: (a: AutoSend) => void) { return subscribe(() => { const a = takeAutoSend(projectId); if (a) cb(a); }); }
// Hear about a message that arrives while the Assistant is already open.
export function onPrefill(cb: (text: string) => void) { return subscribe(() => { const t = takePrefill(); if (t) cb(t); }); }
export function setWorkspaceSlot(el: HTMLElement | null) { if (el !== slot) { slot = el; emit(); } }

export const useWorkspaceOpen = () => useSyncExternalStore(subscribe, () => open, () => false);
export const useWorkspaceSlot = () => useSyncExternalStore(subscribe, () => slot, () => null);

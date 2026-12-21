import type { Tally } from "./reconcile";

// What the update page shows before anything is written. Plain data, safe to send to the browser.
export type PlanEntity = { id: string; label: string; tally: Tally; kept: { label: string; fields: string[] }[]; filled: { label: string; fields: string[]; kept: string[] }[] };
export type Fuzzy = { id: string; kind: "adopt" | "module" | "archive" | "inactive" | "link"; text: string };
export type PlanView = {
  projectId: string; projectName: string; revision: string; title: string;
  setup: string | null;                 // set when a migration is missing
  entities: PlanEntity[]; fuzzy: Fuzzy[]; notes: string[];
  modules: { scope: string; name: string; op: "create" | "match" | "exists"; found: string | null }[];
  previous: { at: string; summary: Record<string, unknown> }[];
  willChange: number;
};
export type ApplyReport = { created: number; updated: number; adopted: number; kept: number; archived: number; setAside: number; lines: string[] };

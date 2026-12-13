import type { Fn } from "@/lib/gpio/functions";
import type { CompatStatus, FirmwareKind, MeasureKind, MeasureStatus, ReviewKind, Sharing, SpecStatus } from "./types";

// What a project template can hold. Smart Workbench is the first; the shape is not specific to it.
export type TplModule = { key: string; name: string; purpose: string; overview: string };
export type TplMeasure = { module: string; kind: MeasureKind; label: string; mm?: number; inch?: number; text?: string; unit?: string; status: MeasureStatus; note?: string };
export type TplItem = { module: string; kind: "test" | "troubleshooting" | "note" | "reference"; title: string; detail?: string; extra?: string; url?: string };
export type TplPart = {
  name: string; manufacturer?: string; model?: string; productUrl?: string; datasheetUrl?: string; sharing: Sharing; use: Record<string, number>; unitNote?: string;
  supplyVolts?: number; logicVolts?: number; currentA?: number; peakA?: number; spec: SpecStatus; specSource?: string; compat?: CompatStatus; compatNote?: string; notes?: string;
};
export type TplStep = { module?: string; title: string; instructions?: string };
export type TplPhase = { key: string; name: string; criteria: string; dependsOn: string[]; steps: TplStep[] };
export type TplPin = { board: "main" | "bench"; module: string; gpio: number | null; signal: string; fn: Fn | null; pull?: "none" | "up" | "down"; inverted?: boolean; activeLow?: boolean; logicVoltage?: number; bootState?: "unknown" | "low" | "high" | "hi_z"; notes?: string };
export type TplReview = { module?: string; part?: string; kind: ReviewKind; subject: string; detail?: string; source?: string };
export type TplFirmware = { module?: string; name: string; kind: FirmwareKind; filename: string; notes?: string; content: string; versionNote: string };
export type TplPrint = { module: string; name: string; quantity: number; material?: string; notes?: string };
export type TplBoard = { id: "main" | "bench"; name: string; boardKey: string; esphomeBoard: string; referenceUrl?: string };
export type WorkshopTemplate = {
  id: string; name: string; description: string; objective: string; modules: TplModule[]; parts: TplPart[]; phases: TplPhase[]; boards: TplBoard[]; pins: TplPin[];
  measures: TplMeasure[]; items: TplItem[]; reviews: TplReview[]; firmware: TplFirmware[]; prints: TplPrint[];
};

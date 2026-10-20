import { StatusIcon } from "./StatusIcon";

// A note about safety, trust or limits. Severity is stated in words as well as shown by the edge colour and icon.
export type Severity = "info" | "warning" | "blocker";
const WORD: Record<Severity, string> = { info: "Note", warning: "Warning", blocker: "Blocker" };
const ICON = { info: "info", warning: "warn", blocker: "blocked" } as const;

export default function SafetyCallout({ severity = "info", title, children }: { severity?: Severity; title?: string; children: React.ReactNode }) {
  return (
    <div className={`ws-callout ws-callout-${severity}`} role={severity === "info" ? "note" : "alert"}>
      <StatusIcon kind={ICON[severity]} size={16} />
      <div>
        <b>{title ? `${WORD[severity]} · ${title}` : WORD[severity]}</b>
        <p>{children}</p>
      </div>
    </div>
  );
}

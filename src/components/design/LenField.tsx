"use client";

import { useId, useState } from "react";
import { lenText, parseLen, type Units } from "@/lib/design/units";

// A length box that shows and takes the editor's display unit while the design stays in millimetres. Applied on Enter or when
// you leave the box; Escape puts the old value back; a value outside the allowed range is refused with a reason.
export default function LenField({ label, mm, units, min, max, onCommit, hint }: { label: string; mm: number; units: Units; min: number; max: number; onCommit: (mm: number) => void; hint?: string }) {
  const id = useId();
  const [text, setText] = useState(lenText(mm, units));
  const [err, setErr] = useState<string | null>(null);
  // When the value or the unit changes from outside (undo, a drag, the unit switch) show it, adjusting state during render.
  const [seen, setSeen] = useState(`${mm}|${units}`);
  if (seen !== `${mm}|${units}`) { setSeen(`${mm}|${units}`); setText(lenText(mm, units)); setErr(null); }
  function commit() {
    const n = parseLen(text, units);
    if (n === null) { setErr(units === "in" ? "Enter a number or a fraction like 3/4." : "Enter a number."); return; }
    if (n < min || n > max) { setErr(`Use ${lenText(min, units)} to ${lenText(max, units)} ${units}.`); return; }
    setErr(null);
    if (Math.abs(n - mm) > 0.0005) onCommit(n);
  }
  const other = units === "mm" ? `= ${lenText(mm, "in")} in` : `= ${lenText(mm, "mm")} mm`;
  return (
    <div className="ws-num-field">
      <label htmlFor={id}>{label} <span className="ws-unit">{units}</span></label>
      <input
        id={id}
        className="input ws-num-input"
        inputMode="decimal"
        value={text}
        aria-invalid={err ? true : undefined}
        aria-describedby={err ? `${id}-e` : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          if (e.key === "Escape") { setText(lenText(mm, units)); setErr(null); }
        }}
      />
      <span className="ws-in" aria-label={`${label} in the other unit`}>{other}</span>
      {hint && !err ? <span className="ws-in">{hint}</span> : null}
      {err ? <span id={`${id}-e`} className="error-inline" role="alert">{err}</span> : null}
    </div>
  );
}

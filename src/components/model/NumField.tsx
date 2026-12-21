"use client";

import { useId, useState } from "react";
import { mmToInDisplay } from "@/lib/design/units";

// A number box that takes an exact typed value. The value is applied when you press Enter or leave the box; Escape puts the
// old value back. A value outside the allowed range is refused with a reason instead of being silently changed.
export default function NumField({ label, value, unit, min, max, step, showInches, onCommit, hint }: { label: string; value: number; unit: "mm" | "°" | "×" | ""; min: number; max: number; step?: number; showInches?: boolean; onCommit: (n: number) => void; hint?: string }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  const [err, setErr] = useState<string | null>(null);
  // When the value changes from outside (undo, a drag in the view) show it, adjusting state during render rather than in an effect.
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setText(String(value)); setErr(null); }
  function commit() {
    const s = text.trim();
    if (s === "" || !/^-?\d+(\.\d+)?$/.test(s)) { setErr("Enter a number."); return; }
    const n = Number(s);
    if (n < min || n > max) { setErr(`Use ${min} to ${max}${unit ? ` ${unit}` : ""}.`); return; }
    setErr(null);
    if (n !== value) onCommit(Math.round(n * 1000) / 1000);
  }
  return (
    <div className="ws-num-field">
      <label htmlFor={id}>{label}{unit ? <> <span className="ws-unit">{unit}</span></> : null}</label>
      <input
        id={id}
        className="input ws-num-input"
        inputMode="decimal"
        value={text}
        step={step}
        aria-invalid={err ? true : undefined}
        aria-describedby={err ? `${id}-e` : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          if (e.key === "Escape") { setText(String(value)); setErr(null); }
        }}
      />
      {showInches ? <span className="ws-in" aria-label={`${label} in inches`}>= {mmToInDisplay(value)} in</span> : null}
      {hint && !err ? <span className="ws-in">{hint}</span> : null}
      {err ? <span id={`${id}-e`} className="error-inline" role="alert">{err}</span> : null}
    </div>
  );
}

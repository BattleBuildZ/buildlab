import type { Hunk } from "@/lib/ai/code";

// The changed lines of a file, with a little around each. Plain text only: code is never run or rendered as a page.
export default function HunkList({ hunks, label = "Changes" }: { hunks: Hunk[]; label?: string }) {
  return (
    <div className="stack" aria-label={label} role="group">
      {hunks.map((h, i) => (
        <div key={i}>
          {h.gapBefore > 0 && <p className="hint aw-gap">… {h.gapBefore} unchanged {h.gapBefore === 1 ? "line" : "lines"}</p>}
          <ul className="bl-lines">
            {h.lines.map((l, k) => (
              <li key={k} className={l.type === "add" ? "add" : l.type === "del" ? "del" : ""}>
                <span>{l.type === "add" ? "+" : l.type === "del" ? "−" : ""}</span>{l.text || " "}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

import type { Bin } from "@/lib/optimizer/types";
import { both } from "@/lib/optimizer/units";

const hueOf = (id: string) => { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; return h % 360; };

// A board drawn to scale. Colour only separates parts; the labels, lengths and the list under it carry the meaning.
export default function BoardBar({ bin }: { bin: Bin }) {
  const L = bin.lengthMm;
  const label = `${bin.id}: ` + bin.segs.map((s) => `${s.kind}${s.name ? " " + s.name : ""} ${both(s.endMm - s.startMm)}`).join(", ");
  return (
    <div className="ob-bar" role="img" aria-label={label}>
      {bin.segs.map((s, i) => {
        const w = s.endMm - s.startMm;
        const wide = w / L > 0.07;
        return (
          <span key={i} className={`ob-seg ob-${s.kind}`} data-kind={s.kind} style={{ flexGrow: w, ...(s.kind === "part" ? { ["--h" as string]: hueOf(s.partId ?? "") } : {}) }} title={`${s.kind === "part" ? s.name : s.kind}: ${both(w)}`}>
            {wide && s.kind === "part" ? <span>{s.name}</span> : null}
            {wide && (s.kind === "offcut" || s.kind === "waste" || s.kind === "leftover") ? <span>{s.kind}</span> : null}
          </span>
        );
      })}
    </div>
  );
}

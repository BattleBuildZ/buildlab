import type { Plan } from "@/lib/optimizer/types";
import { METHOD_LABEL } from "@/lib/optimizer/types";
import { both } from "@/lib/optimizer/units";
import BoardBar from "./BoardBar";
import { money, pct } from "./fmt";

export default function PlanView({ plan }: { plan: Plan }) {
  const m = plan.metrics;
  const offcutTotal = plan.bins.reduce((t, b) => t + b.segs.filter((s) => s.kind === "offcut").length, 0);
  return (
    <div className="stack">
      <div className="row">
        {plan.proof === "board_count_minimum" ? (
          <span className="ob-chip" data-tone="ok">✓ Fewest boards possible: proven</span>
        ) : (
          <span className="ob-chip" data-tone="info">Best plan found · not proven the best possible</span>
        )}
        {m.provisional && <span className="ob-chip" data-tone="warn">Some prices missing: cost is partial</span>}
      </div>

      <div className="ob-grid">
        <div className="ob-tile"><b>{m.boards}</b><span>Boards used</span></div>
        <div className="ob-tile"><b>{m.partCount}</b><span>Parts placed</span></div>
        <div className="ob-tile"><b>{pct(m.utilization)}</b><span>Length used by parts</span></div>
        <div className="ob-tile"><b>{money(m.cash)}</b><span>Cash to spend{m.provisional ? " (so far)" : ""}</span></div>
        {m.owned > 0 && <div className="ob-tile"><b>{m.owned}</b><span>Owned boards used (worth {money(m.ownedValue)})</span></div>}
        <div className="ob-tile"><b>~{m.cuts}</b><span>Cuts (estimate)</span></div>
      </div>

      <dl className="kv">
        <dt>Parts length</dt><dd>{both(m.partLengthMm)}</dd>
        <dt>Stock length</dt><dd>{both(m.stockLengthMm)}</dd>
        <dt>Lost to saw kerf</dt><dd>{both(m.kerfMm)}</dd>
        {m.trimMm > 0 && (<><dt>Lost to end trim</dt><dd>{both(m.trimMm)}</dd></>)}
        {m.classified ? (
          <>
            <dt>Reusable offcuts</dt><dd>{both(m.reusableMm)} in {offcutTotal} {offcutTotal === 1 ? "piece" : "pieces"}</dd>
            <dt>Waste</dt><dd>{both(m.wasteMm)}</dd>
          </>
        ) : (
          <>
            <dt>Left over</dt><dd>{both(m.leftoverMm)} <span className="hint">· set a minimum offcut length to split this into reusable and waste</span></dd>
          </>
        )}
      </dl>

      {plan.unassigned.length > 0 && (
        <div className="error" role="alert">
          <b>Not placed on any stock ({plan.unassigned.reduce((t, u) => t + u.qty, 0)} pieces):</b>
          <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
            {plan.unassigned.map((u) => <li key={u.partId}><b>{u.name}</b> × {u.qty}: {u.reason}</li>)}
          </ul>
        </div>
      )}

      <h3>What to buy</h3>
      <div className="table-wrap">
        <table className="inv-table">
          <thead><tr><th>Material</th><th>Size</th><th>Boards used</th><th>Buy</th><th>Cash</th></tr></thead>
          <tbody>
            {plan.lines.map((l) => (
              <tr key={l.stockId}>
                <td data-label="Material"><b>{l.material}</b>{l.supplier ? <span className="hint block">{l.supplier}</span> : null}</td>
                <td data-label="Size">{l.label}<span className="hint block">{METHOD_LABEL[l.method]}</span></td>
                <td data-label="Boards used">{l.used}</td>
                <td data-label="Buy">{l.owned ? <span className="ob-chip" data-tone="ok">Owned</span> : <>{l.purchase}{l.spare > 0 ? <span className="hint block">{l.spare} spare (package or minimum)</span> : null}</>}</td>
                <td data-label="Cash">
                  {l.owned ? <>{money(0)}<span className="hint block">worth {money(l.value$)}</span></> : l.total$ === null ? <span className="warn-text">price or size missing</span> : (
                    <>{money(l.total$)}<span className="hint block">
                      {money(l.material$)}{(l.discount$ ?? 0) > 0 ? ` − ${money(l.discount$)} discount` : ""}{(l.shipping$ ?? 0) > 0 ? ` + ${money(l.shipping$)} shipping` : ""}{(l.tax$ ?? 0) > 0 ? ` + ${money(l.tax$)} tax` : ""}
                    </span></>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Board layouts</h3>
      <p className="hint">Each board is drawn to scale. Dark bars are saw cuts; striped ends are end trim.</p>
      <div>
        {plan.bins.map((b) => (
          <div key={b.id} className="ob-board">
            <div className="row between">
              <b>{b.id} · {b.material}</b>
              <span className="hint">{both(b.lengthMm)}{b.owned ? " · owned" : ""}</span>
            </div>
            <BoardBar bin={b} />
            <ol className="ob-cuts">
              {b.items.map((i, k) => <li key={k}><b>{i.name}</b> {both(i.lengthMm)} <span className="hint">from {both(i.startMm)}</span></li>)}
            </ol>
          </div>
        ))}
      </div>
    </div>
  );
}

import Link from "next/link";
import "../gpio/gpio.css";
import type { Wire } from "@/lib/gpio/parts";
import { FN_INFO, type Fn } from "@/lib/gpio/functions";
import WiringDiagram from "../gpio/WiringDiagram";

export type PinRow = { id: string; board: string; boardId: string; gpio: number | null; headerPin: string | null; signal: string; fn: string | null; logicVoltage: number | null; pull: string; bootState: string; wireColor: string | null; status: string; draft: boolean; notes: string | null };

const STATUS: Record<string, string> = { not_assigned: "No pin yet", assigned: "Assigned", wired: "Wired", ready_for_testing: "Ready to test", passed: "Passed", failed: "Failed", retest_required: "Retest needed" };
const BOOT: Record<string, string> = { unknown: "not defined", low: "low", high: "high", hi_z: "floating" };
const fnLabel = (f: string | null) => (f && f in FN_INFO ? FN_INFO[f as Fn].label : f ?? "not set");

// Pins used twice on one board, anywhere in the project. A hint only: the GPIO tab does the full checking.
export function sharedPins(all: { board_id: string; gpio: number | null; id: string }[]): Set<string> {
  const seen = new Map<string, string[]>();
  for (const r of all) if (r.gpio !== null) seen.set(`${r.board_id}:${r.gpio}`, [...(seen.get(`${r.board_id}:${r.gpio}`) ?? []), r.id]);
  return new Set([...seen.values()].filter((v) => v.length > 1).flat());
}

export function PinTable({ projectId, rows, clashes }: { projectId: string; rows: PinRow[]; clashes: Set<string> }) {
  if (rows.length === 0) return <p className="empty-inline">No connections for this module yet. Add them on the GPIO tab.</p>;
  return (
    <div className="table-wrap table-scroll">
      <table className="table">
        <thead><tr><th>Connection</th><th>Board</th><th>GPIO</th><th>Function</th><th>Logic</th><th>Pull</th><th>Boot</th><th>Wire</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><b>{r.signal}</b>{r.draft ? <span className="badge badge-warn" style={{ marginLeft: 6 }}>Draft</span> : null}{r.notes ? <div className="hint prewrap">{r.notes}</div> : null}</td>
              <td>{r.board}</td>
              <td>{r.gpio === null ? <span className="hint">not chosen</span> : <b>GPIO{r.gpio}</b>}{clashes.has(r.id) ? <div className="warn-text">Same pin is used by another connection on this board.</div> : null}</td>
              <td>{fnLabel(r.fn)}</td>
              <td>{r.logicVoltage === null ? <span className="hint">not set</span> : `${r.logicVoltage} V`}</td>
              <td>{r.pull === "none" ? "none (external)" : r.pull}</td>
              <td>{BOOT[r.bootState] ?? r.bootState}</td>
              <td>{r.wireColor ?? <span className="hint">not chosen</span>}</td>
              <td>{STATUS[r.status] ?? r.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint"><Link href={`/electronics/projects/${projectId}?tab=gpio`}>Open the GPIO tab</Link> to change pins, check them against the board and record pin tests.</p>
    </div>
  );
}

// The diagram is drawn from the connection list: one wire per connection that has a pin. Nothing is drawn that is not in the list.
export function ModuleWiring({ projectId, moduleName, rows }: { projectId: string; moduleName: string; rows: PinRow[] }) {
  const placed = rows.filter((r) => r.gpio !== null);
  const boards = [...new Set(placed.map((r) => r.board))];
  const open = rows.filter((r) => r.gpio === null);
  return (
    <div className="stack">
      <p className="hint">Drawn from this module&apos;s connection list. Pins that are still draft are shown as they stand. Power and ground wiring is not part of the list yet.</p>
      {placed.length === 0 ? <p className="empty-inline">No connection has a pin yet, so there is nothing to draw.</p> : boards.map((b) => {
        const wires: Wire[] = placed.filter((r) => r.board === b).map((r) => ({
          id: r.id, from: { kind: "gpio", label: `GPIO${r.gpio}${r.headerPin ? ` (pin ${r.headerPin})` : ""}`, gpio: r.gpio ?? undefined }, to: { kind: "part", label: r.signal },
          color: r.wireColor ?? "not chosen", via: r.pull === "up" ? "pull-up" : r.pull === "down" ? "pull-down" : undefined, note: [r.logicVoltage !== null ? `${r.logicVoltage} V logic` : null, fnLabel(r.fn), r.notes].filter(Boolean).join(" · "),
        }));
        return <WiringDiagram key={b} boardName={b} partName={moduleName} wires={wires} />;
      })}
      {open.length ? <><h4>Connections without a pin yet</h4><ul className="todo">{open.map((r) => <li key={r.id}>{r.signal}{r.notes ? <span className="hint"> — {r.notes}</span> : null}</li>)}</ul></> : null}
      <p className="hint"><Link href={`/electronics/projects/${projectId}?tab=gpio`}>Set wire colors and pins on the GPIO tab.</Link></p>
    </div>
  );
}

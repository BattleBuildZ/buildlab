import { Status, type StatusKind } from "./StatusIcon";

// A selectable part tile. aria-pressed marks the selection; the status is words plus an icon.
export default function ComponentTile({ title, sub, status, statusLabel, selected, done, onSelect }: { title: string; sub?: string; status: StatusKind; statusLabel?: string; selected: boolean; done?: boolean; onSelect: () => void }) {
  return (
    <li className="ws-tile-wrap">
      <button type="button" className="ws-tile" aria-pressed={selected} data-done={done ? "true" : "false"} onClick={onSelect}>
        <b>{title}</b>
        {sub ? <span className="ws-tile-sub">{sub}</span> : null}
        <Status kind={status} label={statusLabel} />
      </button>
    </li>
  );
}

import { Status, type StatusKind } from "./StatusIcon";

// One labelled value: monospaced and tabular so columns of numbers line up. `state` adds words and an icon, not just colour.
export default function MeasurementRow({ label, value, unit, note, state, stateLabel }: { label: string; value: React.ReactNode; unit?: string | null; note?: string | null; state?: StatusKind; stateLabel?: string }) {
  return (
    <div className="ws-meas">
      <dt>{label}</dt>
      <dd>{value}{unit ? <span style={{ fontWeight: 400 }}> {unit}</span> : null}</dd>
      {(note || state) && (
        <span className="ws-meas-note">
          {state ? <Status kind={state} label={stateLabel} /> : null}{state && note ? " · " : ""}{note}
        </span>
      )}
    </div>
  );
}

export function MeasurementList({ children, label }: { children: React.ReactNode; label: string }) {
  return <dl className="ws-meas-list" aria-label={label}>{children}</dl>;
}

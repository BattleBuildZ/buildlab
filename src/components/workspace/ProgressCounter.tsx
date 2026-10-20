// "7/8" plus a small bar. An empty list never shows as complete: with nothing to track it says so.
export default function ProgressCounter({ done, total, label, emptyText = "Nothing to track yet" }: { done: number; total: number; label: string; emptyText?: string }) {
  const p = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div className="ws-count">
      <span className="ws-count-num" aria-hidden="true">{done}/{total}</span>
      {total === 0 ? (
        <span className="ws-count-empty">{emptyText}</span>
      ) : (
        <div className="ws-count-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} aria-valuetext={`${done} of ${total} done`}>
          <span style={{ width: `${p}%` }} />
        </div>
      )}
      <span className="ws-sr">{total === 0 ? `${label}: ${emptyText}` : `${label}: ${done} of ${total} done`}</span>
    </div>
  );
}

// The large left-hand work surface: a board, drawing, model or photo, with a label strip above and a hint row below.
export default function VisualWorkbench({ eyebrow, caption, toolbar, footer, children, label }: { eyebrow: string; caption?: string; toolbar?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode; label: string }) {
  return (
    <section className="ws-panel" aria-label={label}>
      <div className="ws-panel-head">
        <span className="ws-label">{eyebrow}</span>
        {caption ? <span className="ws-label">{caption}</span> : null}
      </div>
      {toolbar ? <div className="ws-panel-head" style={{ borderBottom: "1px solid var(--ws-line)" }}>{toolbar}</div> : null}
      {children}
      {footer ? <div className="ws-panel-foot">{footer}</div> : null}
    </section>
  );
}

// The right-hand panel. Its content follows whatever is selected. It is a labelled region that announces changes politely.
export default function ContextInspector({ eyebrow, title, kicker, children, footer }: { eyebrow: string; title?: string; kicker?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <aside id="ws-inspector" className="ws-panel ws-inspector" aria-label="Details of the selected item" tabIndex={-1}>
      <div className="ws-panel-head"><span className="ws-label">{eyebrow}</span></div>
      <div className="ws-panel-body" aria-live="polite">
        {title ? (
          <div className="ws-body">
            {kicker ? <p className="ws-label">{kicker}</p> : null}
            <h2>{title}</h2>
            {children}
          </div>
        ) : (
          <div className="ws-body ws-empty">{children}</div>
        )}
      </div>
      {footer ? <div className="ws-panel-foot">{footer}</div> : null}
    </aside>
  );
}

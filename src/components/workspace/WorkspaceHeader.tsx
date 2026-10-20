import { Status } from "./StatusIcon";

export type SaveState = "idle" | "saving" | "saved" | "error";

// Title, breadcrumb, tags, connection and save state. Secondary actions collapse into a "More" menu so the
// header stays compact on a phone.
export default function WorkspaceHeader({
  crumbs,
  title,
  tags,
  connection,
  save,
  actions,
  overflow,
}: {
  crumbs: React.ReactNode;
  title: string;
  tags?: React.ReactNode;
  connection: React.ReactNode;
  save: SaveState;
  actions?: React.ReactNode;
  overflow?: React.ReactNode;
}) {
  return (
    <header className="ws-header">
      <nav className="ws-crumbs" aria-label="Breadcrumb">{crumbs}</nav>
      <div className="ws-header-top">
        <div style={{ minWidth: 0 }}>
          <h1 className="ws-title">{title}</h1>
          {tags ? <div className="ws-tags">{tags}</div> : null}
        </div>
        <div className="ws-header-actions">
          {actions}
          {overflow ? (
            <details className="ws-more">
              <summary className="ws-btn" aria-label="More actions">More</summary>
              <div className="ws-more-panel">{overflow}</div>
            </details>
          ) : null}
        </div>
      </div>
      <div className="ws-statusbar">
        {connection}
        <span role="status" aria-live="polite">
          {save === "saving" ? <Status kind="info" label="Saving…" /> : save === "saved" ? <Status kind="done" label="Saved on the server" /> : save === "error" ? <Status kind="blocked" label="Not saved" /> : <Status kind="todo" label="No changes yet" />}
        </span>
      </div>
    </header>
  );
}

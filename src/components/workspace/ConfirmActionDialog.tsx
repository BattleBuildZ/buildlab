"use client";

import { useState } from "react";
import Modal from "../Modal";
import { ErrorLine } from "../project/ui";

// A confirmation for anything that removes or overrides something. Optionally asks the person to type a name first.
// It reports success only after `onConfirm` resolves with ok; a failure stays on screen with its reason.
export default function ConfirmActionDialog({
  open,
  onClose,
  title,
  body,
  confirmLabel,
  danger,
  requireTyped,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  requireTyped?: string;
  onConfirm: () => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = !requireTyped || typed.trim() === requireTyped.trim();
  return (
    <Modal open={open} onClose={() => { setTyped(""); setError(null); onClose(); }} title={title}>
      <div className="stack ws">
        <div>{body}</div>
        {requireTyped ? (
          <div className="field">
            <label htmlFor="ws-confirm-typed">Type <b>{requireTyped}</b> to confirm</label>
            <input id="ws-confirm-typed" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
        ) : null}
        <ErrorLine error={error} />
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="ws-btn" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className={danger ? "ws-btn ws-btn-danger" : "ws-btn ws-btn-primary"}
            disabled={!ready || pending}
            onClick={async () => {
              setPending(true); setError(null);
              const r = await onConfirm();
              setPending(false);
              if (r.ok) { setTyped(""); onClose(); } else setError(r.error);
            }}
          >
            {pending ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

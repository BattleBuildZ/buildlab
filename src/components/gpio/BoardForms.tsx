"use client";

import { useState } from "react";
import { addProjectBoard, removeProjectBoard, updateProjectBoard } from "@/app/(app)/electronics/projects/gpio-actions";
import { BOARDS } from "@/lib/gpio/boards";
import { CHIPS } from "@/lib/gpio/chips";
import type { BoardRow, CompOpt } from "@/lib/gpio/rows";
import Modal from "../Modal";
import { ErrorLine, useRun } from "../project/ui";

export function AddBoard({ projectId, inventory, label = "Add a board", onAdded }: { projectId: string; inventory: CompOpt[]; label?: string; onAdded?: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Add a board"><AddForm projectId={projectId} inventory={inventory} onDone={(id) => { setOpen(false); if (id) onAdded?.(id); }} /></Modal>
    </>
  );
}

function AddForm({ projectId, inventory, onDone }: { projectId: string; inventory: CompOpt[]; onDone: (id?: string) => void }) {
  const { pending, error, run } = useRun();
  const [key, setKey] = useState(BOARDS[0].key);
  const [name, setName] = useState(BOARDS[0].name);
  const [esphome, setEsphome] = useState("");
  const [url, setUrl] = useState("");
  const [inv, setInv] = useState("");
  const [mcu, setMcu] = useState("esp32");
  const [pins, setPins] = useState("");
  const board = BOARDS.find((b) => b.key === key);
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); run(() => addProjectBoard(projectId, { boardKey: key, name, esphomeBoard: esphome, referenceUrl: url, inventoryComponentId: inv || null, custom: key === "custom" ? { name, mcu, pins } : undefined }), (d) => onDone(d?.id)); }}>
      <div className="field">
        <label htmlFor="ab-board">Which board do you have?</label>
        <select id="ab-board" className="select" value={key} onChange={(e) => { setKey(e.target.value); const b = BOARDS.find((x) => x.key === e.target.value); setName(b ? b.name : "My board"); }}>
          {BOARDS.map((b) => <option key={b.key} value={b.key}>{b.name}{b.verified ? "" : " (unverified layout)"}</option>)}
          <option value="custom">A different board (describe it)</option>
        </select>
        {board ? <span className="hint">{board.verified ? "Pin table read from the manufacturer's document." : "The pin layout of this board is not fully verified. You will see exactly what is and is not confirmed."}</span> : null}
      </div>
      <div className="field"><label htmlFor="ab-name">Name in this project</label><input id="ab-name" className="input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></div>
      {key === "custom" ? (
        <>
          <div className="field"><label htmlFor="ab-mcu">Chip family</label>
            <select id="ab-mcu" className="select" value={mcu} onChange={(e) => setMcu(e.target.value)}>{Object.values(CHIPS).map((c) => <option key={c.mcu} value={c.mcu}>{c.label}</option>)}</select></div>
          <div className="field"><label htmlFor="ab-pins">Header pins, one per line, in order</label>
            <textarea id="ab-pins" className="textarea" rows={8} value={pins} onChange={(e) => setPins(e.target.value)} placeholder={"3V3\nGND\nIO4=4\nIO5=5"} />
            <span className="hint">Write a label, then =GPIO number for signal pins (IO4=4). Power and ground pins are just GND, 3V3, 5V, VIN or EN. Custom boards are always marked unverified.</span></div>
        </>
      ) : null}
      <div className="field"><label htmlFor="ab-inv">Link to an item in your inventory (optional)</label>
        <select id="ab-inv" className="select" value={inv} onChange={(e) => setInv(e.target.value)}><option value="">None</option>{inventory.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <details className="gp-adv"><summary>Advanced settings</summary>
        <div className="stack" style={{ marginTop: 10 }}>
          <div className="field"><label htmlFor="ab-esp">ESPHome board identifier</label><input id="ab-esp" className="input" maxLength={80} value={esphome} onChange={(e) => setEsphome(e.target.value)} /><span className="hint">Copy it from the ESPHome documentation for your board. It is not guessed here.</span></div>
          <div className="field"><label htmlFor="ab-url">Manufacturer pinout link</label><input id="ab-url" className="input" maxLength={500} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></div>
        </div>
      </details>
      <ErrorLine error={error} />
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn" onClick={() => onDone()}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={pending || !name.trim()}>{pending ? "Adding…" : "Add board"}</button>
      </div>
    </form>
  );
}

export function BoardSettings({ projectId, board, connectionCount, onRemoved }: { projectId: string; board: BoardRow; connectionCount: number; onRemoved: () => void }) {
  const [open, setOpen] = useState(false);
  const save = useRun();
  const del = useRun();
  const [name, setName] = useState(board.name);
  const [esphome, setEsphome] = useState(board.esphome_board ?? "");
  const [url, setUrl] = useState(board.reference_url ?? "");
  return (
    <>
      <button type="button" className="btn btn-sm" onClick={() => setOpen(true)}>Board settings</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Board settings">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); save.run(() => updateProjectBoard(projectId, board.id, { name, esphomeBoard: esphome, referenceUrl: url }), () => setOpen(false)); }}>
          <div className="field"><label htmlFor="bs-name">Name</label><input id="bs-name" className="input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label htmlFor="bs-esp">ESPHome board identifier</label><input id="bs-esp" className="input" maxLength={80} value={esphome} onChange={(e) => setEsphome(e.target.value)} /></div>
          <div className="field"><label htmlFor="bs-url">Manufacturer pinout link</label><input id="bs-url" className="input" maxLength={500} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></div>
          <ErrorLine error={save.error} />
          <div className="row between">
            <button type="button" className="btn btn-sm btn-danger" disabled={del.pending} onClick={() => {
              const msg = connectionCount ? `Remove "${board.name}" and its ${connectionCount} pin connection${connectionCount === 1 ? "" : "s"}? This cannot be undone.` : `Remove "${board.name}"?`;
              if (window.confirm(msg)) del.run(() => removeProjectBoard(projectId, board.id, true), () => { setOpen(false); onRemoved(); });
            }}>Remove board</button>
            <div className="row"><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={save.pending}>{save.pending ? "Saving…" : "Save"}</button></div>
          </div>
          <ErrorLine error={del.error} />
        </form>
      </Modal>
    </>
  );
}

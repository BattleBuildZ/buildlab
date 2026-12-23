"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorLine, useRun } from "@/components/project/ui";
import { removeStepItem, setStepItem } from "@/lib/actions/inventory";
import { CATEGORIES, fmtQty, type InvLink, type InvStepData } from "@/lib/inventory";

// "Uses from inventory" on a step: what finishing the step takes out of stock. Changes save as you make them.
export default function StepInventoryPanel({ projectId, stepId, inventory }: { projectId: string; stepId: string; inventory: InvStepData | null | undefined }) {
  const router = useRouter();
  const run = useRun();
  const [pick, setPick] = useState("");
  const [amount, setAmount] = useState("1");
  if (inventory === undefined) return null;
  if (inventory === null) return <p className="hint">Uses from inventory: run the inventory SQL (supabase/pending/0017_shop_inventory.sql) once to turn this on.</p>;
  const links = inventory.links[stepId] ?? [];
  const taken = new Set(links.map((l) => l.key));
  const options = inventory.choices.filter((c) => !taken.has(c.key));
  const done = () => router.refresh();
  return (
    <section className="stack" aria-label="Uses from inventory">
      <h3>Uses from inventory</h3>
      <p className="hint">Taken from stock when you finish this step in Workshop Mode, and put back if you reopen it. Skipping the step takes nothing.</p>
      {links.length > 0 && (
        <ul className="stack" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {links.map((l) => <LinkRow key={`${l.id}:${l.quantity}`} link={l} onSave={(v) => run.run(() => setStepItem(projectId, stepId, l.key, v), done)} onRemove={() => run.run(() => removeStepItem(projectId, l.id), done)} pending={run.pending} />)}
        </ul>
      )}
      {options.length > 0 ? (
        <div className="row" style={{ gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div className="field" style={{ flex: 2, minWidth: 220 }}>
            <label htmlFor="si-pick">Item</label>
            <select id="si-pick" className="select" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose an item…</option>
              {CATEGORIES.map((c) => { const list = options.filter((o) => o.category === c.key); return list.length ? <optgroup key={c.key} label={c.label}>{list.map((o) => <option key={o.key} value={o.key}>{o.name} ({fmtQty(o.onHand)} {o.unit} on hand)</option>)}</optgroup> : null; })}
            </select>
          </div>
          <div className="field" style={{ width: 110 }}><label htmlFor="si-qty">How many</label><input id="si-qty" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <button type="button" className="btn btn-sm" disabled={!pick || run.pending} onClick={() => run.run(() => setStepItem(projectId, stepId, pick, amount), () => { setPick(""); setAmount("1"); done(); })}>Add to this step</button>
        </div>
      ) : links.length === 0 ? <p className="hint">Nothing in your inventory yet. Add items on the Inventory page, then list them here.</p> : null}
      <ErrorLine error={run.error} />
    </section>
  );
}

function LinkRow({ link, onSave, onRemove, pending }: { link: InvLink; onSave: (v: string) => void; onRemove: () => void; pending: boolean }) {
  const [v, setV] = useState(fmtQty(link.quantity));
  const short = link.onHand !== null && link.quantity > link.onHand;
  return (
    <li className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap" }}>
      <span style={{ flex: 1, minWidth: 180 }}><strong>{link.name}</strong><span className="hint block">{fmtQty(link.onHand)} {link.unit} on hand{short ? " · not enough for this step" : ""}</span></span>
      <label className="row" style={{ gap: 6 }}><span className="sr-only">Quantity of {link.name}</span>
        <input className="input" style={{ width: 90 }} inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v.trim() !== fmtQty(link.quantity)) onSave(v); }} aria-label={`Quantity of ${link.name}`} /> <span>{link.unit}</span>
      </label>
      <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={onRemove} aria-label={`Remove ${link.name} from this step`}>Remove</button>
    </li>
  );
}

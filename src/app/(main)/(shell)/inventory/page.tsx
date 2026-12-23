import InventoryView from "@/components/buildlab/InventoryView";
import { INVENTORY_SETUP } from "@/lib/inventory";
import { loadInventory } from "@/lib/server/inventory-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Inventory" };

export default async function Inventory() {
  const data = await loadInventory(await createClient());
  if (data.missing) {
    return (
      <div className="stack">
        <div className="bl-head"><div><h1>Inventory</h1></div></div>
        <div className="card stack" role="status"><strong>One database update is needed first</strong><p className="hint">{INVENTORY_SETUP}</p></div>
      </div>
    );
  }
  return <InventoryView rows={data.rows} optimizerProject={data.optimizerProject} />;
}

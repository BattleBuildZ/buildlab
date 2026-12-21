import { notFound } from "next/navigation";
import GpioTab from "@/components/gpio/GpioTab";
import { isVacuumTemplate, loadElecLookups, loadGpioBase } from "@/lib/server/elec-data";
import { UUID } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Wiring" };

// Wiring is the one pin editor. It is the same GPIO Manager, reading and writing the same rows, as classic BuildLab.
export default async function Wiring({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const [look, gpio, vacuum] = await Promise.all([loadElecLookups(supabase, id), loadGpioBase(supabase, id, true), isVacuumTemplate(supabase, id)]);
  if (look.error !== null) return <div className="error" role="alert">Could not load this project: {look.error}</div>;
  if (gpio.missing) return <div className="notice" role="status">The GPIO Manager is not set up yet. Run migration 0008 in the Supabase SQL editor, then reload this page.</div>;
  return (
    <GpioTab
      projectId={id}
      boards={gpio.boards}
      configName={gpio.configName}
      rows={gpio.rows}
      tests={gpio.tests}
      components={look.need.map((n) => ({ id: n.id, name: n.name }))}
      experiments={look.experiments.map((e) => ({ id: e.id, number: e.number, name: e.name }))}
      inventory={look.options.map((o) => ({ id: o.id, name: o.name }))}
      isVacuum={vacuum}
    />
  );
}

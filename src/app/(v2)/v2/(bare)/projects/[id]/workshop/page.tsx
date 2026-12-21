import { notFound } from "next/navigation";
import SetupNotice from "@/components/v2/SetupNotice";
import Workshop from "@/components/v2/Workshop";
import { UUID, isSetup, loadBuild, resumeStep, writeState } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Workshop Mode" };

// Opens on the last unfinished step. Reading this page never creates anything: the build is started by a button.
export default async function WorkshopPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!UUID.test(id)) notFound();
  const b = await loadBuild(await createClient(), id);
  if (!b) notFound();
  if (isSetup(b)) return <SetupNotice />;
  const wanted = sp.step && b.steps.some((s) => s.id === sp.step) ? sp.step : null;
  return <Workshop build={b} initialId={wanted ?? resumeStep(b)?.id ?? b.steps[b.steps.length - 1]?.id ?? null} canWrite={writeState().allowed} />;
}

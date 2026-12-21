import { notFound } from "next/navigation";
import InstructionsView from "@/components/project/InstructionsView";
import { UUID, isSetup, loadBuild } from "@/lib/server/build-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Print instructions" };

// The combined printable sheet (steps, hardware, cut list, print list), opened from the Build tab's Print instructions button.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const b = await loadBuild(supabase, id);
  if (!b || isSetup(b)) notFound();
  return <InstructionsView id={id} backHref={`/projects/${id}/build`} backLabel="← Back to Build" build={b} />;
}

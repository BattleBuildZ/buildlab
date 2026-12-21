import { notFound } from "next/navigation";
import CutListSection from "@/components/project/CutListSection";
import DesignsSection from "@/components/project/DesignsSection";
import PrintSection from "@/components/project/PrintSection";
import { loadDesignTab } from "@/lib/server/design-data";
import { UUID } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Design" };

// The Design tab shows the project's existing 3D designs, cut list and print parts: the same components and readers as classic
// BuildLab, with 2.0 addresses. Nothing is copied or summarized above them.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const d = await loadDesignTab(await createClient(), id);
  if (d.error !== null) return <div className="error" role="alert">Could not load the design: {d.error}</div>;
  const base = `/v2/projects/${id}/design`;
  return (
    <div className="stack">
      {d.designs ? <DesignsSection designs={d.designs} listHref={`${base}/designs`} openBase={`${base}/editor`} /> : null}
      <CutListSection projectId={id} assemblies={d.assemblies} items={d.cutItems} modelItemIds={d.modelItemIds} optimizerHref={`${base}/optimizer`} printHref={`${base}/cut-sheet`} />
      {d.hasPrinting && <PrintSection projectId={id} parts={d.printParts} cutItems={d.cutItems} modelInfo={d.modelInfo} />}
    </div>
  );
}

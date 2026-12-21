import { notFound } from "next/navigation";
import ProcedureView from "@/components/testing/views/ProcedureView";
import { UUID } from "@/lib/server/v2-data";
import { v2TestLinks } from "@/lib/testing-links";

export const metadata = { title: "Procedure" };

export default async function Procedure({ params }: { params: Promise<{ id: string; procId: string }> }) {
  const { id, procId } = await params;
  if (!UUID.test(id) || !UUID.test(procId)) notFound();
  return <ProcedureView id={procId} links={v2TestLinks(id)} />;
}

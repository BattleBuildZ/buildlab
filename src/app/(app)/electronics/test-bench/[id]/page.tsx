import { notFound } from "next/navigation";
import ProcedureView from "@/components/testing/views/ProcedureView";
import { CLASSIC_TEST_LINKS } from "@/lib/testing-links";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: PageProps<"/electronics/test-bench/[id]">) {
  const { id } = await params;
  if (!uuid.test(id)) return { title: "Procedure" };
  const supabase = await createClient();
  const { data } = await supabase.from("test_procedures").select("name").eq("id", id).maybeSingle();
  return { title: data?.name ?? "Procedure" };
}

export default async function ProcedurePage({ params }: PageProps<"/electronics/test-bench/[id]">) {
  const { id } = await params;
  if (!uuid.test(id)) notFound();
  return <ProcedureView id={id} links={CLASSIC_TEST_LINKS} />;
}

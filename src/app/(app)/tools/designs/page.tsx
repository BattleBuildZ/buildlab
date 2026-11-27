import type { Metadata } from "next";
import Link from "next/link";
import DesignList, { type DesignListItem } from "@/components/design/DesignList";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "3D Designs" };
const SETUP = "3D designs are not set up yet. Run migration 0005 in the Supabase SQL editor (supabase/migrations/0005_designs.sql), then reload.";

export default async function DesignsPage() {
  const supabase = await createClient();
  const [d, p] = await Promise.all([
    supabase.from("designs").select("id,name,project_id,updated_at").order("updated_at", { ascending: false }),
    supabase.from("projects").select("id,name").is("deleted_at", null),
  ]);
  const missing = d.error && (d.error.code === "42P01" || d.error.code === "PGRST205" || /Could not find the table|does not exist/i.test(d.error.message));
  const names = new Map((p.data ?? []).map((x) => [x.id as string, x.name as string]));
  const items: DesignListItem[] = (d.data ?? []).map((r) => ({ id: r.id as string, name: r.name as string, project: r.project_id ? (names.get(r.project_id as string) ?? null) : null, projectId: (r.project_id as string | null) ?? null, updated: r.updated_at as string }));
  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Tools</p>
          <h1>3D Designs</h1>
          <p className="lede">Sketch outlines, extrude them into solids, scale, rotate, union and subtract. Saved to your account, so they open on any device. Everything is in millimetres, with inches shown beside it.</p>
        </div>
      </div>
      {missing ? <p className="notice">{SETUP}</p> : d.error ? <p className="error" role="alert">{d.error.message}</p> : <DesignList items={items} />}
      <p className="dl-meta" style={{ marginTop: 14 }}>Attached designs also appear on their project page. <Link href="/projects">Go to projects</Link></p>
    </>
  );
}

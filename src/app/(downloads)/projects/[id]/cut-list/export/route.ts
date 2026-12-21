import { cutListCsv } from "@/lib/design/cutcsv";
import { loadCutSheet, loadProjectName, safeFile } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One row per cut list row, with separate labelled millimetre and inch columns. Values are exactly what is stored.
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!uuid.test(id)) return new Response("Not found.", { status: 404 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) return new Response("Sign in first.", { status: 401 });
  const project = await loadProjectName(supabase, id);
  if (!project) return new Response("That project was not found.", { status: 404 });
  const sheet = await loadCutSheet(supabase, id);
  if (!sheet.ok) return new Response(sheet.error, { status: 500 });
  return new Response("﻿" + cutListCsv(sheet.rows) + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${safeFile(project.name)}-cut-list.csv"`,
      "cache-control": "no-store",
    },
  });
}

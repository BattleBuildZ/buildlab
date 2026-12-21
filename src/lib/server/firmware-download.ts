import { safeFile } from "@/lib/server/print-data";
import { createClient } from "@/lib/supabase/server";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Downloads one saved version of a firmware file as plain text. ?v=3 picks a version; without it, the latest.
// One handler for the Classic address (/projects/[id]/firmware/[configId]) and the 2.0 Code tab address, so both keep working.
export async function firmwareResponse(req: Request, id: string, configId: string): Promise<Response> {
  if (!uuid.test(id) || !uuid.test(configId)) return new Response("Not found", { status: 404 });
  const supabase = await createClient();
  const cfg = await supabase.from("firmware_configs").select("id,filename").eq("id", configId).eq("project_id", id).maybeSingle();
  if (cfg.error || !cfg.data) return new Response("Not found", { status: 404 });
  const asked = Number(new URL(req.url).searchParams.get("v"));
  let q = supabase.from("firmware_versions").select("version,content").eq("config_id", configId).order("version", { ascending: false }).limit(1);
  if (Number.isInteger(asked) && asked >= 1) q = supabase.from("firmware_versions").select("version,content").eq("config_id", configId).eq("version", asked).limit(1);
  const v = await q;
  if (v.error || !v.data?.length) return new Response("Not found", { status: 404 });
  const file = String(cfg.data.filename);
  const dot = file.lastIndexOf(".");
  const name = `${safeFile(dot > 0 ? file.slice(0, dot) : file)}-v${v.data[0].version}${dot > 0 ? file.slice(dot) : ""}`;
  return new Response(String(v.data[0].content), { headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

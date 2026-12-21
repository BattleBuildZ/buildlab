import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

type Tab = "design" | "components" | "wiring" | "testing";
async function count(table: string, projectId: string, extra?: (q: any) => any) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const supabase = await createClient();
  let q = supabase.from(table).select("id", { count: "exact", head: true }).eq("project_id", projectId);
  if (extra) q = extra(q);
  const { count: n, error } = await q;
  return error ? null : n ?? 0;
}

// Design, Components, Wiring and Testing keep working in classic BuildLab in Milestone 1. These pages show the real numbers and open the real tools, so nothing is empty or pretend.
export default async function Bridge({ tab, projectId }: { tab: Tab; projectId: string }) {
  const classic = `/projects/${projectId}`;
  const elec = `/electronics/projects/${projectId}`;
  const parts: { title: string; value: number | null; unit: string; href: string; cta: string }[] = [];
  let intro = "";
  if (tab === "design") {
    intro = "3D models, cut lists and cut optimization.";
    parts.push(
      { title: "3D designs", value: await count("designs", projectId), unit: "designs", href: "/tools/designs", cta: "Open 3D designs" },
      { title: "Cut list pieces", value: await count("cut_list_items", projectId), unit: "pieces", href: `${classic}/cut-list`, cta: "Open cut list" },
      { title: "Cut optimizer", value: null, unit: "", href: `${classic}/optimizer`, cta: "Open cut optimizer" },
      { title: "3D print parts", value: await count("print_parts", projectId), unit: "parts", href: classic, cta: "Open project" },
    );
  } else if (tab === "components") {
    intro = "Parts, hardware and electronics components.";
    parts.push(
      { title: "Hardware and supplies", value: await count("hardware_items", projectId), unit: "items", href: `${classic}/hardware`, cta: "Open hardware list" },
      { title: "Component inventory", value: null, unit: "", href: "/electronics/inventory", cta: "Open inventory" },
    );
  } else if (tab === "wiring") {
    intro = "Pins, wiring and GPIO assignments.";
    parts.push({ title: "GPIO Manager", value: null, unit: "", href: elec, cta: "Open electronics project" });
  } else {
    intro = "Tests, calibration and test history.";
    parts.push(
      { title: "Test bench", value: null, unit: "", href: "/electronics/test-bench", cta: "Open test bench" },
      { title: "Test history", value: null, unit: "", href: "/electronics/history", cta: "Open test history" },
    );
  }
  return (
    <div className="stack">
      <p className="lede">{intro}</p>
      <div className="notice" role="note">In this preview this workspace still lives in classic BuildLab. Everything below is your real data. Opening these links takes you out of 2.0 and nothing changes.</div>
      <div className="grid">
        {parts.map((p) => (
          <div key={p.title} className="card stack">
            <strong>{p.title}</strong>
            {p.value !== null && <div className="hint">{p.value} {p.unit}</div>}
            <Link className="btn" href={p.href}>{p.cta}</Link>
          </div>
        ))}
      </div>
    </div>
  );
}

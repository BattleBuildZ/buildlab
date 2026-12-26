import Link from "next/link";
import { notFound } from "next/navigation";
import AskAboutIssue from "@/components/buildlab/AskAboutIssue";
import { UUID, isSetup, loadBuild } from "@/lib/server/build-data";
import { aiFlag } from "@/lib/ai/providers";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Troubleshooting" };

// Issues reported while building, and the troubleshooting tips written into steps. Nothing here is new data: the issues come from the
// notes people reported in Workshop Mode and the tips from each step's Troubleshooting blocks.
export default async function Troubleshooting({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const supabase = await createClient();
  const b = await loadBuild(supabase, id);
  if (!b || isSetup(b)) return null;
  const { data } = await supabase.from("step_notes").select("id,step_id,body,created_at").eq("project_id", id).eq("kind", "issue").order("created_at", { ascending: false });
  const title = new Map(b.steps.map((s) => [s.id, s.title]));
  const issues = (data ?? []).filter((n) => title.has(n.step_id));
  const tips = b.steps.flatMap((s) => s.blocks.filter((x) => x.type === "troubleshooting" && x.text.trim()).map((x) => ({ id: x.id, stepId: s.id, step: s.title, text: x.text })));
  const ai = aiFlag();
  const blocked = Object.entries(b.results).filter(([, r]) => r.status === "blocked").length;
  return (
    <div className="stack">
      <div className="bl-head"><div><h1>Troubleshooting</h1><p className="hint">{issues.length} issue{issues.length === 1 ? "" : "s"} reported{blocked ? ` · ${blocked} step${blocked === 1 ? "" : "s"} blocked` : ""}. Report one from Workshop Mode with Report issue.</p></div></div>
      <section className="stack" aria-label="Reported issues"><h2>Reported issues</h2>
        {issues.length === 0 ? <p className="empty-inline">No issues reported so far.</p> : (
          <ul className="file-list">
            {issues.map((n) => (
              <li key={n.id} className="file-item">
                <div>
                  <Link href={`/projects/${id}/build?step=${n.step_id}`}><strong>{title.get(n.step_id)}</strong></Link>
                  <div className="prewrap">{n.body}</div>
                  <div className="hint">{new Date(n.created_at).toLocaleDateString()}</div>
                </div>
                {ai && <AskAboutIssue projectId={id} step={title.get(n.step_id) ?? ""} issue={n.body} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="stack" aria-label="Troubleshooting tips"><h2>Troubleshooting tips</h2>
        {tips.length === 0 ? <p className="empty-inline">No troubleshooting tips yet. Add a Troubleshooting block to a step in Build.</p> : (
          <ul className="file-list">
            {tips.map((t) => (
              <li key={t.id} className="file-item"><div><Link href={`/projects/${id}/build?step=${t.stepId}`}><strong>{t.step}</strong></Link><div className="prewrap">{t.text}</div></div></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

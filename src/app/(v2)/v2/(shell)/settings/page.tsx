import Link from "next/link";
import AiSettings from "@/components/v2/AiSettings";
import { aiFlag } from "@/lib/ai/providers";
import { loadStatus } from "@/lib/server/ai-data";
import { writeState } from "@/lib/server/v2-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Settings" };

export default async function V2Settings() {
  const w = writeState();
  const ai = aiFlag() ? await loadStatus(await createClient(), null).catch((e: Error) => ({ state: "setup" as const, reason: e.message })) : null;
  return (
    <div className="stack">
      <div className="v2-head"><div><h1>Settings</h1></div></div>
      <section className="card stack" aria-labelledby="st">
        <h2 id="st">Where BuildLab 2.0 can save</h2>
        <p><span className={`badge ${w.allowed ? "badge-ok" : "badge-warn"}`}>{w.allowed ? "Saving allowed" : "Read-only"}</span> Database host: <code>{w.host || "not set"}</code></p>
        <p className="hint">{w.reason}</p>
        <p className="hint">2.0 only saves to a local database, or to the one host named in <code>BUILDLAB_V2_WRITE_HOST</code>. A preview that points at your live database stays read-only until you decide otherwise.</p>
      </section>
      <section className="card stack" aria-labelledby="ai">
        <h2 id="ai">Build Assistant</h2>
        {!ai && <p className="hint">The assistant is switched off on this server. Set <code>BUILDLAB_AI=on</code> and add a provider key to the server environment to use it. Everything else in BuildLab works without it.</p>}
        {ai && ai.state !== "ready" && <p className="hint" role="status">{ai.reason}</p>}
        {ai && ai.state === "ready" && (
          <>
            <p className="hint">Your project details (steps, parts, cut list, code, GPIO and stock lists) are sent to the provider you choose whenever you ask a question. Reference document contents and photos are not sent. The assistant can only propose changes. You review and apply them, and every apply can be undone.</p>
            <AiSettings enabled={ai.settings.enabled} provider={ai.settings.provider} model={ai.settings.model} level={ai.settings.level} limitCents={ai.settings.limitCents} providers={ai.providers} spentMicros={ai.spentMicros} canWrite={w.allowed} />
          </>
        )}
      </section>
      <section className="card stack" aria-labelledby="fl">
        <h2 id="fl">Turning 2.0 off</h2>
        <p className="hint">Remove <code>BUILDLAB_V2</code> (or set it to anything but <code>on</code>) and redeploy. Every /v2 address then disappears and classic BuildLab is unchanged. Your 2.0 steps, files and history stay in the database for when you turn it back on.</p>
        <Link className="btn" href="/">Open classic BuildLab</Link>
      </section>
    </div>
  );
}

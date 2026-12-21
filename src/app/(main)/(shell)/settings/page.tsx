import AiSettings from "@/components/buildlab/AiSettings";
import { aiFlag } from "@/lib/ai/providers";
import { loadStatus } from "@/lib/server/ai-data";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Settings" };

export default async function Settings() {
  const ai = aiFlag() ? await loadStatus(await createClient(), null).catch((e: Error) => ({ state: "setup" as const, reason: e.message })) : null;
  return (
    <div className="stack">
      <div className="bl-head"><div><h1>Settings</h1></div></div>
      <section className="card stack" aria-labelledby="ai">
        <h2 id="ai">Build Assistant</h2>
        {!ai && <p className="hint">The assistant is switched off on this server. Set <code>BUILDLAB_AI=on</code> and add a provider key to the server environment to use it. Everything else in BuildLab works without it.</p>}
        {ai && ai.state !== "ready" && <p className="hint" role="status">{ai.reason}</p>}
        {ai && ai.state === "ready" && (
          <>
            <p className="hint">Your project details (steps, parts, cut list, code, GPIO and stock lists) are sent to the provider you choose whenever you ask a question. Reference document contents and photos are not sent. The assistant can only propose changes. You review and apply them, and every apply can be undone.</p>
            <AiSettings enabled={ai.settings.enabled} provider={ai.settings.provider} model={ai.settings.model} level={ai.settings.level} limitCents={ai.settings.limitCents} providers={ai.providers} spentMicros={ai.spentMicros} />
          </>
        )}
      </section>
    </div>
  );
}

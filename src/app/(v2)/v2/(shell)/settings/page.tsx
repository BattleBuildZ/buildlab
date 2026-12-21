import Link from "next/link";
import { writeState } from "@/lib/server/v2-data";

export const metadata = { title: "Settings" };

export default function V2Settings() {
  const w = writeState();
  return (
    <div className="stack">
      <div className="v2-head"><div><h1>Settings</h1></div></div>
      <section className="card stack" aria-labelledby="st">
        <h2 id="st">Where BuildLab 2.0 can save</h2>
        <p><span className={`badge ${w.allowed ? "badge-ok" : "badge-warn"}`}>{w.allowed ? "Saving allowed" : "Read-only"}</span> Database host: <code>{w.host || "not set"}</code></p>
        <p className="hint">{w.reason}</p>
        <p className="hint">2.0 only saves to a local database, or to the one host named in <code>BUILDLAB_V2_WRITE_HOST</code>. A preview that points at your live database stays read-only until you decide otherwise.</p>
      </section>
      <section className="card stack" aria-labelledby="fl">
        <h2 id="fl">Turning 2.0 off</h2>
        <p className="hint">Remove <code>BUILDLAB_V2</code> (or set it to anything but <code>on</code>) and redeploy. Every /v2 address then disappears and classic BuildLab is unchanged. Your 2.0 steps, files and history stay in the database for when you turn it back on.</p>
        <Link className="btn" href="/">Open classic BuildLab</Link>
      </section>
    </div>
  );
}

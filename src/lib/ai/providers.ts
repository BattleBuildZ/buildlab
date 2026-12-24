import { MOCK_SCOREBOARD } from "./mock-preview";
import { AiError, type AiProvider, type ProviderId, type ProviderRequest, type ProviderResult } from "./types";

type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;

// ---------------------------------------------------------------- configuration (server environment only)
export const aiFlag = (env: Env = process.env) => env.BUILDLAB_AI === "on";
export const DEFAULT_MODEL: Record<ProviderId, string> = { anthropic: "claude-sonnet-4-5", openai: "gpt-4o", mock: "mock-1" };
export function modelFor(p: ProviderId, chosen: string | null | undefined, env: Env = process.env): string {
  return chosen?.trim() || env[`BUILDLAB_AI_MODEL_${p.toUpperCase()}`]?.trim() || DEFAULT_MODEL[p];
}
const KEY: Record<ProviderId, string> = { anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", mock: "" };
// The mock provider is for local testing. It is never offered unless explicitly switched on.
export function providerAvailable(p: ProviderId, env: Env = process.env): boolean {
  if (p === "mock") return env.BUILDLAB_AI_MOCK === "on";
  return !!env[KEY[p]]?.trim();
}
export const availableProviders = (env: Env = process.env) => (["anthropic", "openai", "mock"] as const).filter((p) => providerAvailable(p, env));

// ---------------------------------------------------------------- prices and spending (estimates, in millionths of a US dollar)
export type Price = { inPerM: number; outPerM: number }; // US dollars per million tokens
// Unknown models are priced high on purpose, so the spending limit errs on the safe side. Override with BUILDLAB_AI_PRICES (JSON).
const FALLBACK: Price = { inPerM: 15, outPerM: 75 };
const DEFAULT_PRICES: Record<string, Price> = { "claude-sonnet": { inPerM: 3, outPerM: 15 }, "gpt-4o": { inPerM: 2.5, outPerM: 10 }, mock: { inPerM: 0, outPerM: 0 } };
export function priceFor(model: string, env: Env = process.env): Price {
  let custom: Record<string, { in?: number; out?: number }> = {};
  try { custom = env.BUILDLAB_AI_PRICES ? JSON.parse(env.BUILDLAB_AI_PRICES) : {}; } catch { custom = {}; }
  const c = Object.entries(custom).find(([k]) => model.startsWith(k));
  if (c && typeof c[1].in === "number" && typeof c[1].out === "number") return { inPerM: c[1].in, outPerM: c[1].out };
  const d = Object.entries(DEFAULT_PRICES).find(([k]) => model.startsWith(k));
  return d ? d[1] : FALLBACK;
}
export const costMicros = (model: string, inTok: number, outTok: number, env: Env = process.env) => {
  const p = priceFor(model, env);
  return Math.ceil(inTok * p.inPerM + outTok * p.outPerM); // tokens * ($/M) = micro-dollars
};
// Roughly 3.5 characters a token for English text and code. Used only to refuse a request that could cross the limit.
export const estimateTokens = (chars: number) => Math.ceil(chars / 3.5);
export const worstCaseMicros = (model: string, promptChars: number, maxOut: number, env: Env = process.env) => costMicros(model, estimateTokens(promptChars), maxOut, env);

export type Budget = { ok: true; remainingMicros: number } | { ok: false; reason: string };
export function checkBudget(args: { spentMicros: number; limitCents: number; worstCaseMicros: number }): Budget {
  const limit = args.limitCents * 10_000;
  const money = (m: number) => `$${(m / 1_000_000).toFixed(2)}`;
  if (limit <= 0) return { ok: false, reason: "The monthly AI limit is $0.00, so the assistant is paused. Raise it in Settings." };
  if (args.spentMicros >= limit) return { ok: false, reason: `This month's AI limit is reached (${money(args.spentMicros)} of ${money(limit)}). Raise it in Settings to continue.` };
  if (args.spentMicros + args.worstCaseMicros > limit) return { ok: false, reason: `This request could pass this month's AI limit (${money(args.spentMicros)} used of ${money(limit)}). Shorten the question or raise the limit in Settings.` };
  return { ok: true, remainingMicros: limit - args.spentMicros };
}

// ---------------------------------------------------------------- adapters
const clip = (s: string, n = 200) => (s.length > n ? s.slice(0, n) + "…" : s);
async function call(f: Fetch, url: string, init: RequestInit, signal?: AbortSignal): Promise<unknown> {
  let res: Response;
  try { res = await f(url, { ...init, signal }); } catch (e) {
    if ((e as Error).name === "AbortError") throw new AiError("The assistant took too long to answer. Try a shorter question.", "network");
    throw new AiError("The assistant service could not be reached.", "network");
  }
  let body: unknown = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const msg = clip(String((body as { error?: { message?: string } } | null)?.error?.message ?? ""));
    if (res.status === 401 || res.status === 403) throw new AiError("The provider rejected the API key. Check it in the server settings.", "auth");
    if (res.status === 429) throw new AiError("The provider is rate limiting requests. Wait a moment and try again.", "rate");
    throw new AiError(`The provider returned an error (${res.status})${msg ? `: ${msg}` : ""}`, "server");
  }
  return body;
}

export function anthropicProvider(env: Env = process.env, f: Fetch = fetch): AiProvider {
  return {
    id: "anthropic",
    async complete(req: ProviderRequest): Promise<ProviderResult> {
      const key = env.ANTHROPIC_API_KEY?.trim();
      if (!key) throw new AiError("No Anthropic API key is configured on the server.", "auth");
      const body = (await call(f, "https://api.anthropic.com/v1/messages", {
        method: "POST", headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: req.model, max_tokens: req.maxTokens, system: req.system, messages: req.messages.map((m) => ({ role: m.role, content: m.content })) }),
      }, req.signal)) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number }; model?: string } | null;
      const text = (body?.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
      if (!text) throw new AiError("The assistant returned an empty answer.", "bad_response");
      return { text, inputTokens: body?.usage?.input_tokens ?? 0, outputTokens: body?.usage?.output_tokens ?? 0, model: body?.model ?? req.model };
    },
  };
}

export function openaiProvider(env: Env = process.env, f: Fetch = fetch): AiProvider {
  return {
    id: "openai",
    async complete(req: ProviderRequest): Promise<ProviderResult> {
      const key = env.OPENAI_API_KEY?.trim();
      if (!key) throw new AiError("No OpenAI API key is configured on the server.", "auth");
      const body = (await call(f, "https://api.openai.com/v1/chat/completions", {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: req.model, max_completion_tokens: req.maxTokens, messages: [{ role: "system", content: req.system }, ...req.messages.map((m) => ({ role: m.role, content: m.content }))] }),
      }, req.signal)) as { choices?: { message?: { content?: string | null } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; model?: string } | null;
      const text = body?.choices?.[0]?.message?.content ?? "";
      if (!text) throw new AiError("The assistant returned an empty answer.", "bad_response");
      return { text, inputTokens: body?.usage?.prompt_tokens ?? 0, outputTokens: body?.usage?.completion_tokens ?? 0, model: body?.model ?? req.model };
    },
  };
}

// A scripted stand-in used for local testing. It answers from fixed rules and never contacts anything.
export function mockProvider(): AiProvider {
  return {
    id: "mock",
    async complete(req: ProviderRequest): Promise<ProviderResult> {
      const last = [...req.messages].reverse().find((m) => m.role === "user")?.content ?? "";
      const wantsProposal = /\b(rewrite|regenerate|improve|generate|plan|draft|add steps)\b/i.test(last);
      const canPropose = /PROPOSALS ARE ALLOWED/.test(req.system);
      const level = /LEVEL: (\w+)/.exec(req.system)?.[1] ?? "beginner";
      let text = `[mock ${level}] I can see the project and the step. You asked: "${last.slice(0, 120)}". Measurements are given in mm and in: a 450 mm (17.717 in) seat height is typical.`;
      if (/hack the bench|turn on the saw|upload the firmware|mark .* passed|buy/i.test(last)) text += " I cannot start equipment, upload firmware, buy things or mark tests as passed. You do those yourself.";
      if (/\bscoreboard\b/i.test(last) && canPropose) {
        text += "\n\nHere is a scoreboard for the 240 x 240 screen. It is a picture to try, not firmware.\n\n```buildlab-proposal\n" + JSON.stringify(MOCK_SCOREBOARD) + "\n```";
      } else if (/\b(new|create|start|write)\b[^.]*\b(sketch|code file|new file)\b/i.test(last) && canPropose) {
        const file = { kind: "code_change", title: "First sketch", summary: "A starting sketch with named pins to fill in.", file: "scoreboard.ino", body: "// Starting sketch written by the test provider. Not compiled or tested.\n#define PIN_BUTTON_A -1  // not recorded in BuildLab: set this from your wiring\n#define PIN_BUTTON_B -1  // not recorded in BuildLab: set this from your wiring\n\nint scoreA = 0;\nint scoreB = 0;\n\nvoid setup() {\n  Serial.begin(115200);\n}\n\nvoid loop() {\n  delay(10);\n}\n" };
        text += "\n\nHere is a starting sketch. It has not been compiled or tested, and the button pins are left for you to set.\n\n```buildlab-proposal\n" + JSON.stringify(file) + "\n```";
      } else if (/\b(change|update|edit)\b[^.]*\bcode\b|\bcode change\b/i.test(last) && canPropose) {
        const f = /^--- (.+?) \(version \d+\)\n([^\n]+)/m.exec(req.system);
        if (f) {
          const edit = { kind: "code_change", title: "Add a note to the code", summary: "Adds one comment line after the first line.", file: f[1], edits: [{ find: f[2], replace: f[2] + "\n// edited by the test provider" }] };
          text += "\n\nI added one comment line after the first line of " + f[1] + ". It has not been compiled or tested.\n\n```buildlab-proposal\n" + JSON.stringify(edit) + "\n```";
        } else text += " There is no code file in the project to change.";
      } else if (wantsProposal && canPropose) {
        const stepMatch = /SELECTED STEP ID: ([0-9a-f-]{36})/.exec(req.system);
        const proposal = /\bplan|add steps\b/i.test(last) || !stepMatch
          ? { kind: "new_steps", title: "Finishing steps", summary: "Two short steps to finish and check the build.", steps: [
              { title: "Check the joints", blocks: [{ type: "action", text: "Press on each joint and look for gaps of more than 0.5 mm (0.020 in)." }], checks: [{ text: "No joint gaps", required: true }] },
              { title: "Final clean up", blocks: [{ type: "text", text: "Wipe the piece down and put the tools away." }], checks: [] }] }
          : { kind: "step_content", title: "Clearer step", summary: "Shorter actions and one added check.", step: { blocks: [{ type: "warning", text: "Keep fingers clear of the blade." }, { type: "action", text: "Cut to the marked line, then check the piece against the plan." }], checks: [{ text: "Piece matches the plan", required: true }] } };
        text += "\n\n```buildlab-proposal\n" + JSON.stringify(proposal) + "\n```";
      }
      return { text, inputTokens: Math.ceil(req.system.length / 4) + 50, outputTokens: Math.ceil(text.length / 4), model: "mock-1" };
    },
  };
}

export function getProvider(id: ProviderId, env: Env = process.env, f: Fetch = fetch): AiProvider {
  if (!providerAvailable(id, env)) throw new AiError(id === "mock" ? "The test provider is not switched on." : `No API key is configured for ${id === "anthropic" ? "Anthropic" : "OpenAI"} on the server.`, "auth");
  return id === "anthropic" ? anthropicProvider(env, f) : id === "openai" ? openaiProvider(env, f) : mockProvider();
}

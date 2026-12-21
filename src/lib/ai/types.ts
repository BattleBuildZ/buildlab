// The assistant's shared vocabulary. Nothing here talks to a provider or the database.
export const LEVELS = ["beginner", "intermediate", "advanced"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_LABEL: Record<Level, string> = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" };

export const MODES = ["ask", "suggest", "apply"] as const;
export type Mode = (typeof MODES)[number];
export const MODE_LABEL: Record<Mode, string> = { ask: "Ask", suggest: "Suggest", apply: "Apply" };
export const MODE_HELP: Record<Mode, string> = {
  ask: "Answers questions. Cannot propose or change anything.",
  suggest: "Can write proposed changes for you to review. Nothing is changed.",
  apply: "Proposals can be applied, but only when you press Apply after reviewing them. Every apply can be undone.",
};

export const PROVIDERS = ["anthropic", "openai", "mock"] as const;
export type ProviderId = (typeof PROVIDERS)[number];
export const PROVIDER_LABEL: Record<ProviderId, string> = { anthropic: "Anthropic Claude", openai: "OpenAI", mock: "Built-in test provider (no AI)" };

export type ChatMessage = { role: "user" | "assistant"; content: string };
export type ProviderRequest = { model: string; system: string; messages: ChatMessage[]; maxTokens: number; signal?: AbortSignal };
export type ProviderResult = { text: string; inputTokens: number; outputTokens: number; model: string };

// One interface for every provider. A provider turns a request into text and token counts, and nothing else:
// it has no tools, so the assistant cannot act on its own. Keys are read from the server environment only.
export interface AiProvider {
  id: ProviderId;
  complete(req: ProviderRequest): Promise<ProviderResult>;
}

export class AiError extends Error {
  constructor(message: string, readonly kind: "auth" | "rate" | "server" | "network" | "bad_response" | "limit" = "server") { super(message); }
}

// What the assistant is allowed to do in each mode. The server checks this before every action, and the database repeats the Apply rule.
export const canPropose = (m: Mode) => m === "suggest" || m === "apply";
export const canApplyIn = (m: Mode) => m === "apply";

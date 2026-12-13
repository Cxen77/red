import type { Diagnosis, LlmProvider } from "@hotfix/shared";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface DiagnoseRequest {
  system: string;
  messages: ChatTurn[];
}

export interface DiagnoseResult {
  diagnosis: Diagnosis;
  /** JSON text of the diagnosis, for replaying in a repair turn. */
  rawText: string;
  usage: { inputTokens: number; outputTokens: number };
  model: string;
}

export interface ChatResult {
  text: string;
  usage: { inputTokens: number; outputTokens: number };
  model: string;
}

export interface LlmClient {
  readonly provider: LlmProvider;
  readonly model: string;
  diagnose(request: DiagnoseRequest): Promise<DiagnoseResult>;
  /** Free-form answer (incident Q&A). */
  chat(request: DiagnoseRequest): Promise<ChatResult>;
  /** Cheap call to verify credentials. */
  ping(): Promise<void>;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "LlmError";
  }
}

/**
 * Output budget per diagnosis. A diagnosis is usually under 2k tokens; reasoning models need
 * headroom. Kept moderate because providers like OpenRouter reserve credit for the full budget.
 */
export const MAX_OUTPUT_TOKENS = 8192;
/** Below this, a diagnosis with a patch won't fit, so we don't bother retrying smaller. */
export const MIN_OUTPUT_TOKENS = 2048;
/** One retry budget when a (reasoning) model runs out of tokens. */
export const LARGE_OUTPUT_TOKENS = 16384;
/** Chat answers are short. */
export const CHAT_OUTPUT_TOKENS = 2048;

/** "…can only afford 2000" style messages from providers that pre-authorize max_tokens. */
export function affordableTokens(message: string): number | null {
  const m = /can only afford (\d+)/i.exec(message);
  return m ? Number(m[1]) : null;
}

export function creditError(provider: string): LlmError {
  return new LlmError(
    `${provider} says there isn't enough credit for this model. Add credit, or switch to a cheaper or free model in Settings → AI provider.`,
  );
}

import {
  type Diagnosis,
  diagnosisSchema,
  LLM_PROVIDER_LABELS,
  type LlmProvider,
} from "@hotfix/shared";
import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import { z } from "zod";
import { appUrl } from "../../config/env";
import {
  affordableTokens,
  CHAT_OUTPUT_TOKENS,
  type ChatResult,
  creditError,
  type DiagnoseRequest,
  type DiagnoseResult,
  LARGE_OUTPUT_TOKENS,
  type LlmClient,
  LlmError,
  MAX_OUTPUT_TOKENS,
  MIN_OUTPUT_TOKENS,
} from "./types";

const OPENROUTER_URL = "https://openrouter.ai/api/v1";

/** Pull a JSON object out of a model reply that may include prose or ``` fences. */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) throw new LlmError("The model did not return JSON", true);
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new LlmError("The model returned malformed JSON", true);
  }
}

/** OpenAI, OpenRouter and any OpenAI-compatible server (Ollama, LM Studio, vLLM, Groq, Together…). */
export class OpenAiCompatibleLlm implements LlmClient {
  private readonly client: OpenAI;

  constructor(
    readonly provider: Exclude<LlmProvider, "anthropic">,
    readonly model: string,
    apiKey: string | null,
    baseUrl?: string | null,
    fetchImpl?: typeof fetch,
  ) {
    const baseURL = provider === "openrouter" ? baseUrl || OPENROUTER_URL : baseUrl || undefined;
    this.client = new OpenAI({
      apiKey: apiKey || "not-needed",
      baseURL,
      fetch: fetchImpl,
      maxRetries: 2,
      timeout: 10 * 60 * 1000,
      defaultHeaders:
        provider === "openrouter" ? { "HTTP-Referer": appUrl, "X-Title": "Hotfix" } : undefined,
    });
  }

  private maxTokens = MAX_OUTPUT_TOKENS;

  /** "OpenRouter" rather than "openrouter" in messages people read. */
  private get label() {
    return this.provider === "openai_compatible"
      ? "Your model server"
      : LLM_PROVIDER_LABELS[this.provider];
  }

  private async complete(req: DiagnoseRequest, mode: "schema" | "json" | "text") {
    try {
      return await this.request(req, mode);
    } catch (err) {
      if (!(err instanceof OpenAI.APIError) || err.status !== 402) throw err;
      // Out of credit for the full budget: retry once with what the account can afford.
      const affordable = affordableTokens(err.message);
      if (affordable && affordable >= MIN_OUTPUT_TOKENS && affordable < this.maxTokens) {
        this.maxTokens = affordable;
        try {
          return await this.request(req, mode);
        } catch (retryErr) {
          if (retryErr instanceof OpenAI.APIError && retryErr.status === 402)
            throw creditError(this.label);
          throw retryErr;
        }
      }
      throw creditError(this.label);
    }
  }

  private async request(req: DiagnoseRequest, mode: "schema" | "json" | "text") {
    const system =
      mode === "schema"
        ? req.system
        : `${req.system}\n\nRespond with ONLY a JSON object (no prose, no code fences) matching this JSON Schema:\n${JSON.stringify(
            z.toJSONSchema(diagnosisSchema),
          )}`;
    return this.client.chat.completions.create({
      model: this.model,
      messages: [{ role: "system", content: system }, ...req.messages],
      ...(this.provider === "openai"
        ? { max_completion_tokens: this.maxTokens }
        : { max_tokens: this.maxTokens }),
      ...(mode === "schema"
        ? { response_format: zodResponseFormat(diagnosisSchema, "diagnosis") }
        : mode === "json"
          ? { response_format: { type: "json_object" as const } }
          : {}),
    });
  }

  async diagnose(req: DiagnoseRequest): Promise<DiagnoseResult> {
    // Not every OpenAI-compatible server supports strict JSON schema, so degrade gracefully.
    const modes: ("schema" | "json" | "text")[] = ["schema", "json", "text"];
    let lastError: unknown;
    for (const mode of modes) {
      let completion: OpenAI.Chat.Completions.ChatCompletion;
      try {
        completion = await this.complete(req, mode);
      } catch (err) {
        if (err instanceof OpenAI.AuthenticationError)
          throw new LlmError(`${this.label} rejected the API key`);
        if (err instanceof OpenAI.NotFoundError)
          throw new LlmError(`Unknown model "${this.model}"`);
        if (err instanceof OpenAI.RateLimitError)
          throw new LlmError("Provider rate limit hit", true);
        if (err instanceof OpenAI.APIConnectionError)
          throw new LlmError(`Provider unreachable: ${err.message}`, true);
        // An outage on their side: the job tries again later instead of failing for good.
        if (err instanceof OpenAI.InternalServerError)
          throw new LlmError(`${this.label} had a server error (${err.status}).`, true);
        if (
          err instanceof OpenAI.BadRequestError ||
          err instanceof OpenAI.UnprocessableEntityError
        ) {
          lastError = err;
          continue; // response_format probably unsupported; try the next mode
        }
        throw err;
      }
      const choice = completion.choices[0];
      if (choice?.message.refusal)
        throw new LlmError("The model declined to analyze this incident");
      if (choice?.finish_reason === "length") {
        // Reasoning models can spend the budget thinking; give them one bigger try.
        if (this.maxTokens < LARGE_OUTPUT_TOKENS) {
          this.maxTokens = LARGE_OUTPUT_TOKENS;
          // Retry the same response mode first (for-of picks up the inserted entry next).
          modes.splice(modes.indexOf(mode) + 1, 0, mode);
          lastError = new LlmError("The model ran out of output tokens", true);
          continue;
        }
        throw new LlmError("The model ran out of output tokens", true);
      }
      const text = choice?.message.content ?? "";
      const parsed = diagnosisSchema.safeParse(
        withOptionalDefaults(mode === "schema" ? safeJson(text) : extractJson(text)),
      );
      if (!parsed.success) {
        lastError = new LlmError(
          `Diagnosis did not match the schema: ${parsed.error.issues[0]?.message}`,
          true,
        );
        continue;
      }
      const diagnosis: Diagnosis = parsed.data;
      return {
        diagnosis,
        rawText: JSON.stringify(diagnosis),
        usage: {
          inputTokens: completion.usage?.prompt_tokens ?? 0,
          outputTokens: completion.usage?.completion_tokens ?? 0,
        },
        model: completion.model || this.model,
      };
    }
    if (lastError instanceof LlmError) throw lastError;
    throw new LlmError(
      `Provider rejected the request: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
  }

  async chat(req: DiagnoseRequest): Promise<ChatResult> {
    let completion: OpenAI.Chat.Completions.ChatCompletion;
    try {
      completion = await this.client.chat.completions.create({
        model: this.model,
        messages: [{ role: "system", content: req.system }, ...req.messages],
        ...(this.provider === "openai"
          ? { max_completion_tokens: CHAT_OUTPUT_TOKENS }
          : { max_tokens: CHAT_OUTPUT_TOKENS }),
      });
    } catch (err) {
      if (err instanceof OpenAI.APIError && err.status === 402) throw creditError(this.label);
      if (err instanceof OpenAI.AuthenticationError)
        throw new LlmError(`${this.label} rejected the API key`);
      if (err instanceof OpenAI.RateLimitError) throw new LlmError("Provider rate limit hit", true);
      throw new LlmError(`Provider error: ${(err as Error).message}`);
    }
    return {
      text: completion.choices[0]?.message.content?.trim() || "(no answer)",
      usage: {
        inputTokens: completion.usage?.prompt_tokens ?? 0,
        outputTokens: completion.usage?.completion_tokens ?? 0,
      },
      model: completion.model || this.model,
    };
  }

  async ping(): Promise<void> {
    // OpenRouter lists models without a key, so a wrong key would pass. /key needs a valid one.
    if (this.provider === "openrouter") await this.client.get("/key");
    else await this.client.models.list();
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return extractJson(text);
  }
}

/**
 * Smaller models in JSON/text mode sometimes leave out list fields. Missing evidence or
 * manual steps shouldn't throw the whole diagnosis away (unverified evidence is handled later).
 */
export function withOptionalDefaults(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const v = value as Record<string, unknown>;
  return {
    ...v,
    evidence: Array.isArray(v.evidence) ? v.evidence : [],
    manualSteps: Array.isArray(v.manualSteps) ? v.manualSteps : [],
    regressionTest: v.regressionTest ?? null,
  };
}

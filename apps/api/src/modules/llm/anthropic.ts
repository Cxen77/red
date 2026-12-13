import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { diagnosisSchema } from "@hotfix/shared";
import {
  CHAT_OUTPUT_TOKENS,
  type ChatResult,
  creditError,
  type DiagnoseRequest,
  type DiagnoseResult,
  type LlmClient,
  LlmError,
  MAX_OUTPUT_TOKENS,
} from "./types";

// Models that accept `output_config.effort`.
const EFFORT_MODELS = /^claude-(opus-(4-[5-9]|5)|sonnet-(4-6|5)|haiku-5|fable|mythos)/;
// Models that support server-side refusal fallbacks (beta).
const FALLBACK_MODELS = /^claude-(fable-5-[12]|mythos-5-[12]|opus-5|sonnet-5-5)/;

export class AnthropicLlm implements LlmClient {
  readonly provider = "anthropic" as const;
  private readonly client: Anthropic;

  constructor(
    readonly model: string,
    apiKey: string,
    baseUrl?: string | null,
    fetchImpl?: typeof fetch,
  ) {
    this.client = new Anthropic({
      apiKey,
      baseURL: baseUrl || undefined,
      fetch: fetchImpl,
      maxRetries: 2,
      timeout: 10 * 60 * 1000,
    });
  }

  async diagnose(req: DiagnoseRequest): Promise<DiagnoseResult> {
    const useFallbacks = FALLBACK_MODELS.test(this.model);
    let response: Awaited<ReturnType<typeof this.client.beta.messages.parse>>;
    try {
      response = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: req.system,
        messages: req.messages,
        output_config: {
          format: betaZodOutputFormat(diagnosisSchema),
          ...(EFFORT_MODELS.test(this.model) ? { effort: "high" as const } : {}),
        },
        // If a safety classifier declines, let the API re-run on a fallback model in the same call.
        ...(useFallbacks
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError)
        throw new LlmError("Anthropic rejected the API key");
      if (err instanceof Anthropic.NotFoundError)
        throw new LlmError(`Unknown Anthropic model "${this.model}"`);
      if (err instanceof Anthropic.RateLimitError)
        throw new LlmError("Anthropic rate limit hit", true);
      if (err instanceof Anthropic.BadRequestError && /credit balance/i.test(err.message))
        throw creditError("Anthropic");
      if (err instanceof Anthropic.BadRequestError)
        throw new LlmError(`Anthropic rejected the request: ${err.message}`);
      if (
        err instanceof Anthropic.APIConnectionError ||
        err instanceof Anthropic.InternalServerError
      ) {
        throw new LlmError(`Anthropic is unreachable: ${err.message}`, true);
      }
      throw err;
    }

    if (response.stop_reason === "refusal") {
      throw new LlmError("The model declined to analyze this incident");
    }
    if (response.stop_reason === "max_tokens") {
      throw new LlmError("The model ran out of output tokens before finishing", true);
    }
    const diagnosis = response.parsed_output;
    if (!diagnosis) throw new LlmError("The model returned an unparseable diagnosis", true);

    return {
      diagnosis,
      rawText: JSON.stringify(diagnosis),
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      },
      model: response.model,
    };
  }

  async chat(req: DiagnoseRequest): Promise<ChatResult> {
    let response: Anthropic.Message;
    try {
      response = await this.client.messages.create({
        model: this.model,
        max_tokens: CHAT_OUTPUT_TOKENS,
        system: req.system,
        messages: req.messages,
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError)
        throw new LlmError("Anthropic rejected the API key");
      if (err instanceof Anthropic.BadRequestError && /credit balance/i.test(err.message))
        throw creditError("Anthropic");
      if (err instanceof Anthropic.RateLimitError)
        throw new LlmError("Anthropic rate limit hit", true);
      throw new LlmError(`Anthropic error: ${(err as Error).message}`);
    }
    const text = response.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .trim();
    return {
      text: text || "(no answer)",
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      },
      model: response.model,
    };
  }

  async ping(): Promise<void> {
    await this.client.models.retrieve(this.model);
  }
}

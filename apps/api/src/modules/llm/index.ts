import { type Diagnosis, plainDashes } from "@hotfix/shared";
import { isHosted } from "../../config/env";
import { assertPublicUrl, BlockedUrlError, publicOnlyFetch } from "../../lib/public-url";
import type { ResolvedLlmConfig } from "../settings/settings.service";
import { AnthropicLlm } from "./anthropic";
import { OpenAiCompatibleLlm } from "./openai";
import type { DiagnoseRequest, LlmClient } from "./types";
import { LlmError } from "./types";

export * from "./types";

/** Appended to every system prompt, so all model text matches the product's voice. */
export const STYLE_RULE =
  "Writing style for all prose you return: plain, direct sentences. Never use em dashes or en dashes; use a comma, a colon, parentheses or a new sentence instead.";

function withStyle(req: DiagnoseRequest): DiagnoseRequest {
  return { ...req, system: `${req.system}\n\n${STYLE_RULE}` };
}

/**
 * Clean the prose a diagnosis carries. Code is left alone: patch edits must apply byte for
 * byte, and evidence excerpts are checked verbatim against the repository.
 */
export function cleanDiagnosis(d: Diagnosis): Diagnosis {
  return {
    ...d,
    title: plainDashes(d.title),
    summary: plainDashes(d.summary),
    rootCause: plainDashes(d.rootCause),
    manualSteps: d.manualSteps.map(plainDashes),
    evidence: d.evidence.map((e) => ({ ...e, claim: plainDashes(e.claim) })),
    fix: d.fix ? { ...d.fix, explanation: plainDashes(d.fix.explanation) } : null,
  };
}

/** Prose answers may contain fenced code; only the text outside the fences is cleaned. */
export function cleanAnswer(text: string): string {
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part, i) => (i % 2 === 1 ? part : plainDashes(part)))
    .join("");
}

/**
 * On the hosted instance a custom base URL must stay public. It's checked before each call, and
 * every request the SDK makes (retries too) goes through publicOnlyFetch. The SDKs report a
 * refused request as a connection error, which would be retried, so `blocked` remembers it and
 * the call fails for good instead.
 */
interface UrlGuard {
  baseUrl: string;
  blocked: BlockedUrlError | null;
}

async function checked<T>(guard: UrlGuard | null, call: () => Promise<T>): Promise<T> {
  if (!guard) return call();
  guard.blocked = null;
  const fail = (err: BlockedUrlError) => new LlmError(`Model base URL: ${err.message}`);
  try {
    await assertPublicUrl(guard.baseUrl);
  } catch (err) {
    if (err instanceof BlockedUrlError) throw fail(err);
    throw err;
  }
  try {
    return await call();
  } catch (err) {
    if (guard.blocked) throw fail(guard.blocked);
    throw err;
  }
}

function styled(inner: LlmClient, guard: UrlGuard | null): LlmClient {
  return {
    provider: inner.provider,
    model: inner.model,
    ping: () => checked(guard, () => inner.ping()),
    diagnose: (req) =>
      checked(guard, async () => {
        const res = await inner.diagnose(withStyle(req));
        return { ...res, diagnosis: cleanDiagnosis(res.diagnosis) };
      }),
    chat: (req) =>
      checked(guard, async () => {
        const res = await inner.chat(withStyle(req));
        return { ...res, text: cleanAnswer(res.text) };
      }),
  };
}

export function createLlmClient(config: ResolvedLlmConfig): LlmClient {
  const guard: UrlGuard | null =
    config.baseUrl && isHosted() ? { baseUrl: config.baseUrl, blocked: null } : null;
  const fetchImpl = guard
    ? publicOnlyFetch(undefined, (err) => {
        guard.blocked = err;
      })
    : undefined;
  if (config.provider === "anthropic") {
    if (!config.apiKey) throw new LlmError("Missing Anthropic API key");
    return styled(new AnthropicLlm(config.model, config.apiKey, config.baseUrl, fetchImpl), guard);
  }
  return styled(
    new OpenAiCompatibleLlm(
      config.provider,
      config.model,
      config.apiKey,
      config.baseUrl,
      fetchImpl,
    ),
    guard,
  );
}

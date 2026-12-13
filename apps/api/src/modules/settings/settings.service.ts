import { prisma, type WorkspaceSettings } from "@hotfix/db";
import {
  type GithubSettingsDTO,
  type LlmProvider,
  type LlmSettingsDTO,
  type LlmSettingsInput,
  maskSecret,
  type SandboxSettingsDTO,
} from "@hotfix/shared";
import { env, isHosted } from "../../config/env";
import { decrypt, encrypt } from "../../lib/crypto";
import { badRequest } from "../../lib/errors";
import { checkPublicUrl } from "../../lib/public-url";
import { getGithubApp, installUrl } from "../github/github.app";
import { createLlmClient } from "../llm";

async function getRow(workspaceId: string): Promise<WorkspaceSettings> {
  return prisma.workspaceSettings.upsert({
    where: { workspaceId },
    create: { workspaceId },
    update: {},
  });
}

export function toLlmDTO(s: WorkspaceSettings): LlmSettingsDTO {
  return {
    provider: s.llmProvider,
    model: s.llmModel,
    baseUrl: s.llmBaseUrl,
    hasApiKey: !!s.llmApiKeyEnc,
    apiKeyPreview: s.llmApiKeyHint,
  };
}

export async function getSettings(workspaceId: string) {
  const row = await getRow(workspaceId);
  const app = await getGithubApp();
  const github: GithubSettingsDTO = {
    app: app
      ? { slug: app.slug, name: app.name, htmlUrl: app.htmlUrl, installUrl: installUrl(app) }
      : null,
  };
  return { llm: toLlmDTO(row), github, sandbox: toSandboxDTO(row) };
}

export function toSandboxDTO(s: WorkspaceSettings): SandboxSettingsDTO {
  return {
    provider: env.SANDBOX_RUNNER,
    hasApiKey: !!s.e2bApiKeyEnc,
    apiKeyPreview: s.e2bApiKeyHint,
  };
}

/** Save (or with "" remove) the workspace's E2B key. Checked against E2B before saving. */
export async function updateSandboxSettings(
  workspaceId: string,
  e2bApiKey: string,
): Promise<SandboxSettingsDTO> {
  await getRow(workspaceId);
  if (e2bApiKey) {
    const res = await fetch("https://api.e2b.app/sandboxes", {
      headers: { "X-API-Key": e2bApiKey },
    }).catch(() => null);
    if (res && (res.status === 401 || res.status === 403))
      throw badRequest("E2B rejected this API key");
  }
  const row = await prisma.workspaceSettings.update({
    where: { workspaceId },
    data: e2bApiKey
      ? { e2bApiKeyEnc: encrypt(e2bApiKey), e2bApiKeyHint: maskSecret(e2bApiKey) }
      : { e2bApiKeyEnc: null, e2bApiKeyHint: null },
  });
  return toSandboxDTO(row);
}

export async function updateLlmSettings(
  workspaceId: string,
  input: LlmSettingsInput,
): Promise<LlmSettingsDTO> {
  const current = await getRow(workspaceId);
  const providerChanged = current.llmProvider && current.llmProvider !== input.provider;
  const apiKey = input.apiKey?.trim();
  const keepKey = !apiKey && !providerChanged;

  if (!apiKey && !keepKey && input.provider !== "openai_compatible") {
    throw badRequest("Add an API key for this provider");
  }
  if (input.provider === "openai_compatible" && !input.baseUrl) {
    throw badRequest(
      "Base URL is required for OpenAI-compatible providers (e.g. http://localhost:11434/v1)",
    );
  }

  // The hosted instance only calls public endpoints; a local model needs a self-hosted Hotfix.
  if (input.baseUrl && isHosted()) await checkPublicUrl(input.baseUrl);

  const row = await prisma.workspaceSettings.update({
    where: { workspaceId },
    data: {
      llmProvider: input.provider,
      llmModel: input.model,
      llmBaseUrl: input.baseUrl || null,
      ...(apiKey
        ? { llmApiKeyEnc: encrypt(apiKey), llmApiKeyHint: maskSecret(apiKey) }
        : keepKey
          ? {}
          : { llmApiKeyEnc: null, llmApiKeyHint: null }),
    },
  });
  return toLlmDTO(row);
}

export async function clearLlmSettings(workspaceId: string): Promise<LlmSettingsDTO> {
  await getRow(workspaceId);
  const row = await prisma.workspaceSettings.update({
    where: { workspaceId },
    data: {
      llmProvider: null,
      llmModel: null,
      llmBaseUrl: null,
      llmApiKeyEnc: null,
      llmApiKeyHint: null,
    },
  });
  return toLlmDTO(row);
}

export interface ResolvedLlmConfig {
  provider: LlmProvider;
  model: string;
  apiKey: string | null;
  baseUrl: string | null;
}

/** Decrypted credentials for internal use by the pipeline. Never return these over HTTP. */
export async function getSecrets(workspaceId: string): Promise<{ llm: ResolvedLlmConfig | null }> {
  const row = await getRow(workspaceId);
  const llm =
    row.llmProvider && row.llmModel && (row.llmApiKeyEnc || row.llmProvider === "openai_compatible")
      ? {
          provider: row.llmProvider,
          model: row.llmModel,
          apiKey: row.llmApiKeyEnc ? decrypt(row.llmApiKeyEnc) : null,
          baseUrl: row.llmBaseUrl,
        }
      : null;
  return { llm };
}

export async function testLlm(
  workspaceId: string,
): Promise<{ ok: true; model: string; latencyMs: number }> {
  const { llm } = await getSecrets(workspaceId);
  if (!llm) throw badRequest("Configure an AI provider first");
  const started = Date.now();
  try {
    await createLlmClient(llm).ping();
  } catch (err) {
    throw badRequest(`Provider check failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { ok: true, model: llm.model, latencyMs: Date.now() - started };
}

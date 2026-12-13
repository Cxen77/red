import { llmSettingsSchema, sandboxSettingsSchema } from "@hotfix/shared";
import { Router } from "express";
import { captureForWorkspace } from "../../lib/analytics";
import { parseBody, workspaceId } from "../../lib/http";
import { requireAuth } from "../../middleware/auth";
import { openRouterModels } from "./openrouter-models";
import * as settings from "./settings.service";

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

settingsRouter.get("/", async (req, res) => {
  res.json(await settings.getSettings(workspaceId(req)));
});

settingsRouter.get("/openrouter/models", async (_req, res) => {
  res.json(await openRouterModels());
});

settingsRouter.put("/llm", async (req, res) => {
  const input = parseBody(llmSettingsSchema, req);
  const llm = await settings.updateLlmSettings(workspaceId(req), input);
  captureForWorkspace(workspaceId(req), "llm_configured", { provider: llm.provider ?? "none" });
  res.json({ llm });
});

settingsRouter.delete("/llm", async (req, res) => {
  res.json({ llm: await settings.clearLlmSettings(workspaceId(req)) });
});

settingsRouter.put("/sandbox", async (req, res) => {
  const { e2bApiKey } = parseBody(sandboxSettingsSchema, req);
  const sandbox = await settings.updateSandboxSettings(workspaceId(req), e2bApiKey);
  if (sandbox.hasApiKey) captureForWorkspace(workspaceId(req), "sandbox_configured");
  res.json({ sandbox });
});

settingsRouter.post("/llm/test", async (req, res) => {
  res.json(await settings.testLlm(workspaceId(req)));
});

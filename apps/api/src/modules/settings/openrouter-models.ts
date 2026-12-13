import { OPENROUTER_SUGGESTIONS, type OpenRouterModel } from "@hotfix/shared";
import { z } from "zod";

const catalog = z.object({
  data: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string(),
        context_length: z.number().nullish(),
        pricing: z
          .object({ prompt: z.string().optional(), completion: z.string().optional() })
          .optional(),
      }),
    )
    .min(1),
});

export function createModelCatalog(
  fetchModels = (url: string) => fetch(url, { signal: AbortSignal.timeout(5000) }),
) {
  let expires = 0;
  let result: Promise<OpenRouterModel[]>;

  async function refresh() {
    try {
      const response = await fetchModels("https://openrouter.ai/api/v1/models");
      if (!response.ok) throw new Error("Catalog unavailable");
      const { data } = catalog.parse(await response.json());
      return data.map(({ id, name, context_length, pricing }) => ({
        id,
        name,
        contextLength: context_length ?? null,
        free: id.endsWith(":free") || (pricing?.prompt === "0" && pricing.completion === "0"),
      }));
    } catch {
      expires = Date.now() + 60_000;
      return OPENROUTER_SUGGESTIONS.map(({ id }) => ({
        id,
        name: id,
        contextLength: null,
        free: false,
      }));
    }
  }

  return () => {
    if (Date.now() >= expires) {
      expires = Date.now() + 3_600_000;
      result = refresh();
    }
    return result;
  };
}

export const openRouterModels = createModelCatalog();

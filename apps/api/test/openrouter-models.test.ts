import { expect, test } from "bun:test";
import { OPENROUTER_SUGGESTIONS } from "@hotfix/shared";
import { createModelCatalog } from "../src/modules/settings/openrouter-models";

test("model catalog shares requests and recognizes both kinds of free model", async () => {
  let calls = 0;
  const get = createModelCatalog(async () => {
    calls++;
    return Response.json({
      data: [
        { id: "a", name: "Alpha", context_length: 1024, pricing: { prompt: "0", completion: "0" } },
        { id: "a:free", name: "Beta" },
        { id: "b", name: "Gamma", pricing: { prompt: "0", completion: "1" } },
      ],
    });
  });
  const [models] = await Promise.all([get(), get()]);
  expect(await get()).toEqual(models);
  expect(calls).toBe(1);
  expect(models[0]).toEqual({ id: "a", name: "Alpha", contextLength: 1024, free: true });
  expect(models.map((m) => m.free)).toEqual([true, true, false]);
});

test("invalid catalog responses fall back to suggestions", async () => {
  const get = createModelCatalog(async () => Response.json({ data: null }));
  expect((await get()).map((m) => m.id)).toEqual(OPENROUTER_SUGGESTIONS.map((m) => m.id));
});

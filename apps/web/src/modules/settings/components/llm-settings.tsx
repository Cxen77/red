"use client";

import {
  DEFAULT_MODELS,
  LLM_PROVIDERS,
  type LlmProvider,
  OPENROUTER_SUGGESTIONS,
} from "@hotfix/shared";
import { CaretRightIcon, CheckCircleIcon, CheckIcon, LightningIcon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { HOSTED } from "@/lib/hosted";
import { cn } from "@/lib/utils";
import { BrandLogo, type BrandName } from "@/modules/marketing/components/brand-logo";
import {
  useClearLlm,
  useOpenRouterModels,
  useSettings,
  useTestLlm,
  useUpdateLlm,
} from "../hooks/use-settings";
import { ModelCombobox, type ModelOption } from "./model-combobox";
import { SettingsCard } from "./settings-card";

const MODELS: Record<LlmProvider, ModelOption[]> = {
  anthropic: [
    { id: "claude-opus-5-5", hint: "Most thorough" },
    { id: "claude-sonnet-5-5", hint: "Balanced" },
    { id: "claude-haiku-5-5", hint: "Fastest, cheapest" },
    { id: "claude-fable-5-2" },
  ],
  openai: [
    { id: "gpt-5.1", hint: "Most thorough" },
    { id: "gpt-5" },
    { id: "gpt-5-mini", hint: "Fastest, cheapest" },
  ],
  openrouter: OPENROUTER_SUGGESTIONS,
  openai_compatible: [
    { id: "qwen3-coder" },
    { id: "qwen2.5-coder:32b" },
    { id: "deepseek-r1" },
    { id: "llama3.3" },
  ],
};

/** What each provider gives you, in a few words. The model itself is picked below. */
const PROVIDERS: Record<LlmProvider, { name: string; blurb: string; logo: BrandName }> = {
  anthropic: { name: "Anthropic", blurb: "Claude models", logo: "claude" },
  openai: { name: "OpenAI", blurb: "GPT models", logo: "openai" },
  openrouter: { name: "OpenRouter", blurb: "Any model", logo: "openrouter" },
  openai_compatible: HOSTED
    ? { name: "OpenAI-compatible", blurb: "Groq, Together and more", logo: "openai" }
    : { name: "Self-hosted", blurb: "Local models", logo: "ollama" },
};

function KeyLink({ href, label }: { href: string; label: string }) {
  return (
    <>
      Create one at{" "}
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="text-foreground underline decoration-white/25 underline-offset-2 transition-colors duration-150 hover:decoration-white/60"
      >
        {label}
      </a>
      .
    </>
  );
}

const KEY_HINT: Record<LlmProvider, React.ReactNode> = {
  anthropic: (
    <KeyLink href="https://console.anthropic.com/settings/keys" label="console.anthropic.com" />
  ),
  openai: <KeyLink href="https://platform.openai.com/api-keys" label="platform.openai.com" />,
  openrouter: <KeyLink href="https://openrouter.ai/settings/keys" label="openrouter.ai" />,
  openai_compatible: "Only needed if your server asks for one.",
};

export function LlmSettings() {
  const { data } = useSettings();
  const update = useUpdateLlm();
  const test = useTestLlm();
  const clear = useClearLlm();
  const [provider, setProvider] = useState<LlmProvider>("anthropic");
  const [model, setModel] = useState(DEFAULT_MODELS.anthropic);
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [advanced, setAdvanced] = useState(false);

  useEffect(() => {
    if (!data?.llm.provider) return;
    setProvider(data.llm.provider);
    setModel(data.llm.model ?? DEFAULT_MODELS[data.llm.provider]);
    setBaseUrl(data.llm.baseUrl ?? "");
    if (data.llm.baseUrl && data.llm.provider !== "openai_compatible") setAdvanced(true);
  }, [data?.llm.provider, data?.llm.model, data?.llm.baseUrl]);

  const catalog = useOpenRouterModels(provider === "openrouter");
  const saved = data?.llm;
  const sameProvider = saved?.provider === provider;
  const hasSavedKey = sameProvider && !!saved?.apiKeyPreview;
  const selfHosted = provider === "openai_compatible";
  const dirty =
    !saved?.provider ||
    !sameProvider ||
    model !== (saved.model ?? "") ||
    baseUrl !== (saved.baseUrl ?? "") ||
    apiKey.length > 0;
  const needsKey = !selfHosted && !hasSavedKey && !apiKey;

  function pick(p: LlmProvider) {
    setProvider(p);
    setModel(saved?.provider === p && saved.model ? saved.model : DEFAULT_MODELS[p]);
    setBaseUrl(saved?.provider === p ? (saved.baseUrl ?? "") : "");
    if (p === "openai_compatible" && !(saved?.provider === p && saved.baseUrl))
      setBaseUrl(HOSTED ? "" : "http://localhost:11434/v1");
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    update.mutate(
      { provider, model, apiKey: apiKey || undefined, baseUrl: baseUrl || "" },
      {
        onSuccess: () => {
          setApiKey("");
          // Check the saved key right away, so a typo shows now and not on the first incident.
          test.mutate();
        },
      },
    );
  }

  return (
    <SettingsCard
      title="AI provider"
      description="Bring your own key. It's encrypted at rest and only used on your incidents: diagnoses, fixes and their tests, and incident chat."
      badge={saved?.provider ? `Connected · ${saved.model}` : "Not connected"}
      ok={!!saved?.provider}
    >
      <form onSubmit={save} className="grid gap-6">
        <fieldset className="grid gap-2">
          <legend className="t-13 mb-2 font-medium text-foreground">Provider</legend>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {LLM_PROVIDERS.map((p) => {
              const meta = PROVIDERS[p];
              const on = provider === p;
              return (
                <label
                  key={p}
                  className={cn(
                    "press relative flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left has-focus-visible:ring-2 has-focus-visible:ring-ring/45",
                    on
                      ? "bg-white/[0.06] shadow-[0_0_0_1px_rgb(255_255_255/0.22)]"
                      : "bg-white/[0.02] shadow-[0_0_0_1px_rgb(255_255_255/0.06)] hover:bg-white/[0.04]",
                  )}
                >
                  <input
                    type="radio"
                    name="llm-provider"
                    value={p}
                    checked={on}
                    onChange={() => pick(p)}
                    className="sr-only"
                  />
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-white/[0.05]">
                    <BrandLogo
                      name={meta.logo}
                      className={cn(
                        "size-4",
                        // These two marks ship without a fill and would render black.
                        (meta.logo === "openai" || meta.logo === "ollama") && "fill-foreground",
                      )}
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="t-13 block font-medium text-foreground">{meta.name}</span>
                    <span className="t-12 block truncate text-faint">{meta.blurb}</span>
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      "absolute top-2 right-2 flex size-4 items-center justify-center rounded-full transition-opacity duration-150",
                      on ? "bg-foreground text-background opacity-100" : "opacity-0",
                    )}
                  >
                    <CheckIcon weight="bold" className="size-2.5" />
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-5 md:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="llm-model">Model</FieldLabel>
            <ModelCombobox
              id="llm-model"
              value={model}
              onChange={setModel}
              catalog={provider === "openrouter" ? catalog.data : undefined}
              saved={sameProvider ? saved?.model : null}
              options={MODELS[provider]}
            />
            <FieldDescription>
              Bigger models find subtler bugs. Smaller ones cost less per incident.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="llm-key">
              API key {selfHosted && <span className="font-normal text-faint">(optional)</span>}
            </FieldLabel>
            <Input
              id="llm-key"
              type="password"
              autoComplete="off"
              className="font-mono"
              placeholder={hasSavedKey ? "Paste a new key to replace it" : "Paste your key"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
            <FieldDescription>
              {hasSavedKey ? (
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircleIcon weight="fill" className="size-3.5 text-mint" />
                  Saved key{" "}
                  <span className="font-mono text-muted-foreground">{saved?.apiKeyPreview}</span>
                </span>
              ) : (
                KEY_HINT[provider]
              )}
            </FieldDescription>
          </Field>
        </div>

        {selfHosted ? (
          <Field>
            <FieldLabel htmlFor="llm-base">Server URL</FieldLabel>
            <Input
              id="llm-base"
              className="font-mono"
              placeholder={HOSTED ? "https://api.groq.com/openai/v1" : "http://localhost:11434/v1"}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
            {HOSTED ? (
              <FieldDescription>
                A public https address. For a model on your own machine, self-host IncidentLens.
              </FieldDescription>
            ) : (
              <FieldDescription>
                If IncidentLens runs in Docker, use{" "}
                <code className="font-mono text-muted-foreground">
                  http://host.docker.internal:11434/v1
                </code>{" "}
                to reach Ollama on your machine.
              </FieldDescription>
            )}
          </Field>
        ) : (
          <div>
            <button
              type="button"
              onClick={() => setAdvanced((v) => !v)}
              aria-expanded={advanced}
              className="t-13 inline-flex items-center gap-1.5 text-muted-foreground transition-colors duration-150 hover:text-foreground"
            >
              <CaretRightIcon
                className={cn(
                  "size-3 transition-transform duration-200 ease-(--ease-out)",
                  advanced && "rotate-90",
                )}
              />
              Advanced
            </button>
            {advanced && (
              <Field className="mt-3">
                <FieldLabel htmlFor="llm-base">Base URL</FieldLabel>
                <Input
                  id="llm-base"
                  className="font-mono"
                  placeholder="Leave empty to use the provider's default"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
                <FieldDescription>
                  For a proxy or gateway in front of the provider's API.
                </FieldDescription>
              </Field>
            )}
          </div>
        )}

        <div className="-mx-5 -mb-5 flex flex-wrap items-center gap-2 border-t border-border/70 px-5 py-3">
          {saved?.provider && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="hover:text-destructive"
              onClick={() => clear.mutate()}
              disabled={clear.isPending}
            >
              Disconnect
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {saved?.provider && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => test.mutate()}
                disabled={!saved?.provider || dirty || test.isPending}
                title={dirty ? "Save first, then test the saved settings" : undefined}
              >
                {test.isPending ? <Spinner /> : <LightningIcon />} Test connection
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              disabled={update.isPending || !model || !dirty || needsKey}
            >
              {update.isPending && <Spinner />} {saved?.provider ? "Save changes" : "Connect"}
            </Button>
          </div>
        </div>
      </form>
    </SettingsCard>
  );
}

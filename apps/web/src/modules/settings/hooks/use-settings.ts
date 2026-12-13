"use client";

import type {
  ChannelDTO,
  CreateChannelInput,
  GithubInstallationDTO,
  GithubSettingsDTO,
  LlmSettingsDTO,
  LlmSettingsInput,
  OpenRouterModel,
  SandboxSettingsDTO,
  UpdateChannelInput,
} from "@hotfix/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
import { qk } from "@/lib/query-keys";

type Settings = { llm: LlmSettingsDTO; github: GithubSettingsDTO; sandbox: SandboxSettingsDTO };

export function useSettings() {
  return useQuery({ queryKey: qk.settings, queryFn: () => api.get<Settings>("/settings") });
}

export function useOpenRouterModels(enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: ["openrouter-models"],
    queryFn: () => api.get<OpenRouterModel[]>("/settings/openrouter/models"),
    staleTime: 3_600_000,
  });
}

export function useUpdateLlm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LlmSettingsInput) =>
      api.put<{ llm: LlmSettingsDTO }>("/settings/llm", input),
    onSuccess: ({ llm }) => {
      qc.setQueryData<Settings>(qk.settings, (s) => (s ? { ...s, llm } : s));
      toast.success("AI provider saved");
    },
  });
}

export function useUpdateSandbox() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (e2bApiKey: string) =>
      api.put<{ sandbox: SandboxSettingsDTO }>("/settings/sandbox", { e2bApiKey }),
    onSuccess: ({ sandbox }) => {
      qc.setQueryData<Settings>(qk.settings, (s) => (s ? { ...s, sandbox } : s));
      toast.success(sandbox.hasApiKey ? "E2B key saved" : "E2B key removed");
    },
  });
}

export function useClearLlm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<{ llm: LlmSettingsDTO }>("/settings/llm"),
    onSuccess: ({ llm }) => qc.setQueryData<Settings>(qk.settings, (s) => (s ? { ...s, llm } : s)),
  });
}

export function useTestLlm() {
  return useMutation({
    mutationFn: () =>
      api.post<{ ok: true; model: string; latencyMs: number }>("/settings/llm/test"),
    onSuccess: (r) => toast.success(`${r.model} responded in ${r.latencyMs}ms`),
  });
}

/** Repos the signed-in user can connect, through installations of the instance's GitHub App. */
export function useGithubInstallations() {
  return useQuery({
    queryKey: qk.githubInstallations,
    queryFn: () =>
      api.get<{ installations: GithubInstallationDTO[]; installUrl: string | null }>(
        "/github/installations",
      ),
    staleTime: 30_000,
    // A failed lookup (expired GitHub sign-in) must not refetch every time a component that
    // reads it mounts: the overview shows its skeleton while this loads, so remounts would loop.
    retryOnMount: false,
  });
}

// ── Notification channels ─────────────────────────────────────────────────
export function useChannels() {
  return useQuery({
    queryKey: qk.channels,
    queryFn: () => api.get<{ channels: ChannelDTO[] }>("/channels").then((r) => r.channels),
  });
}

export interface DetectedTelegramChat {
  id: string;
  type: "private" | "group";
  name: string;
  members: { id: string; name: string }[];
}

export function useDetectTelegramChats() {
  return useMutation({
    mutationFn: (botToken: string) =>
      api.post<{ botUsername: string | null; chats: DetectedTelegramChat[] }>(
        "/channels/telegram/detect",
        { botToken },
      ),
    meta: { silent: true },
  });
}

export function useCreateChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateChannelInput) =>
      api.post<{ channel: ChannelDTO }>("/channels", input).then((r) => r.channel),
    meta: { silent: true },
    onSuccess: (channel) => {
      qc.invalidateQueries({ queryKey: qk.channels });
      toast.success(`${channel.name} connected`);
    },
  });
}

export function useUpdateChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: UpdateChannelInput & { id: string }) =>
      api.patch(`/channels/${id}`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.channels }),
  });
}

export function useDeleteChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/channels/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.channels });
      toast.success("Channel removed");
    },
  });
}

export function useTestChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<{ ok: true }>(`/channels/${id}/test`),
    onSuccess: () => toast.success("Test message sent"),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.channels }),
  });
}

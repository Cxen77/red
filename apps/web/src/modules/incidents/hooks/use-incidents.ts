"use client";

import type {
  EventDTO,
  IncidentDetailDTO,
  IncidentMessageDTO,
  IncidentStage,
  IncidentStatus,
  IncidentSummaryDTO,
  Paginated,
  RouteMetricPointDTO,
} from "@hotfix/shared";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { api, qs } from "@/lib/api-client";
import { qk } from "@/lib/query-keys";

export interface IncidentQuery {
  status?: IncidentStatus;
  severity?: string;
  projectId?: string;
  q?: string;
}

const WORKING_STAGES: IncidentStage[] = ["queued", "analyzing", "fixing"];
export const isWorking = (stage: IncidentStage) => WORKING_STAGES.includes(stage);

export function useIncidents(filters: IncidentQuery, opts: { limit?: number } = {}) {
  return useInfiniteQuery({
    queryKey: qk.incidents({ ...filters, limit: opts.limit }),
    // Changing a filter keeps the current rows on screen until the new ones arrive,
    // instead of flashing a skeleton or "nothing matches" in between.
    placeholderData: keepPreviousData,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<Paginated<IncidentSummaryDTO>>(
        `/incidents${qs({ ...filters, cursor: pageParam, limit: opts.limit ?? 25 })}`,
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Keep the list live while IncidentLens is working on something.
    refetchInterval: (query) =>
      query.state.data?.pages.some((p) => p.items.some((i) => isWorking(i.stage))) ? 3000 : 20_000,
  });
}

export function useIncident(id: string) {
  return useQuery({
    queryKey: qk.incident(id),
    queryFn: () =>
      api.get<{ incident: IncidentDetailDTO }>(`/incidents/${id}`).then((r) => r.incident),
    refetchInterval: (query) =>
      query.state.data && isWorking(query.state.data.stage) ? 2000 : 15_000,
  });
}

export function useIncidentEvents(id: string, enabled = true) {
  return useQuery({
    queryKey: qk.incidentEvents(id),
    queryFn: () =>
      api.get<{ events: EventDTO[] }>(`/incidents/${id}/events?limit=25`).then((r) => r.events),
    enabled,
  });
}

function useIncidentMutation<TVars>(
  id: string,
  fn: (vars: TVars) => Promise<{ incident: IncidentDetailDTO }>,
  success?: string,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: ({ incident }) => {
      qc.setQueryData(qk.incident(id), incident);
      qc.invalidateQueries({ queryKey: ["incidents", "list"] });
      qc.invalidateQueries({ queryKey: ["overview"] });
      if (success) toast.success(success);
    },
  });
}

export function useSetIncidentStatus(id: string) {
  return useIncidentMutation(
    id,
    (status: IncidentStatus) => api.patch(`/incidents/${id}`, { status }),
    undefined,
  );
}

export function useReanalyze(id: string) {
  return useIncidentMutation(id, () => api.post(`/incidents/${id}/analyze`), "Re-analysis queued");
}

export function useOpenPullRequest(id: string) {
  return useIncidentMutation(
    id,
    () => api.post(`/incidents/${id}/fix/open-pr`),
    "Opening a pull request…",
  );
}

export function useMergeFix(id: string) {
  return useIncidentMutation(id, () => api.post(`/incidents/${id}/fix/merge`), "Merged 🎉");
}

export function useSyncPullRequest(id: string) {
  return useIncidentMutation(id, () => api.post(`/incidents/${id}/fix/merge`, { syncOnly: true }));
}

export function useDismissFix(id: string) {
  return useIncidentMutation(id, () => api.post(`/incidents/${id}/fix/dismiss`), "Patch dismissed");
}

export function useDeleteIncident() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/incidents/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.incidents() });
      toast.success("Incident deleted");
    },
  });
}

// ── Ask about this incident ─────────────────────────────────────────────────
export function useIncidentMessages(id: string) {
  return useQuery({
    queryKey: qk.incidentMessages(id),
    queryFn: () =>
      api
        .get<{ messages: IncidentMessageDTO[] }>(`/incidents/${id}/messages`)
        .then((r) => r.messages),
  });
}

export function useAskIncident(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (content: string) =>
      api.post<{ messages: IncidentMessageDTO[] }>(`/incidents/${id}/messages`, { content }),
    meta: { silent: true },
    onSuccess: ({ messages }) =>
      qc.setQueryData<IncidentMessageDTO[]>(qk.incidentMessages(id), (old) => [
        ...(old ?? []),
        ...messages,
      ]),
  });
}

/** The brief for the user's own coding agent. */
export function useAgentPrompt(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ["incidents", "agent-prompt", id],
    queryFn: () =>
      api.get<{ prompt: string }>(`/incidents/${id}/agent-prompt`).then((r) => r.prompt),
    enabled,
    staleTime: 30_000,
  });
}

/** Per-5-minute traffic on a spike/slow incident's route. */
export function useIncidentMetrics(id: string, enabled: boolean) {
  return useQuery({
    queryKey: [...qk.incident(id), "metrics"],
    queryFn: () =>
      api.get<{ route: string | null; points: RouteMetricPointDTO[] }>(`/incidents/${id}/metrics`),
    enabled,
    refetchInterval: 60_000,
  });
}

export function useMuteRoute(id: string) {
  const qc = useQueryClient();
  const m = useIncidentMutation(
    id,
    () => api.post(`/incidents/${id}/mute-route`),
    "Route muted. No more spike or slowdown alerts for it.",
  );
  return {
    ...m,
    mutate: () =>
      m.mutate(undefined, { onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }) }),
  };
}

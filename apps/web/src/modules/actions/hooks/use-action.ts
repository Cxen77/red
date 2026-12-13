"use client";

import type { ActionLinkDTO } from "@hotfix/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { qk } from "@/lib/query-keys";

export function useActionLink(token: string) {
  return useQuery({
    queryKey: qk.action(token),
    queryFn: () => api.get<{ action: ActionLinkDTO }>(`/actions/${token}`).then((r) => r.action),
    retry: false,
  });
}

export function useExecuteAction(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api.post<{ action: ActionLinkDTO }>(`/actions/${token}`).then((r) => r.action),
    onError: () => qc.invalidateQueries({ queryKey: qk.action(token) }),
    meta: { silent: true },
    onSuccess: (action) => qc.setQueryData(qk.action(token), action),
  });
}

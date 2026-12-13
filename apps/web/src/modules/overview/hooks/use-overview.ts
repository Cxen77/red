"use client";

import type { OverviewStatsDTO } from "@hotfix/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { qk } from "@/lib/query-keys";

export function useOverview(days = 14) {
  return useQuery({
    queryKey: qk.overview(days),
    queryFn: () =>
      api.get<{ stats: OverviewStatsDTO }>(`/stats/overview?days=${days}`).then((r) => r.stats),
    refetchInterval: 20_000,
  });
}

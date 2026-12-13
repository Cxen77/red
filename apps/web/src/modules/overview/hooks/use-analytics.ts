"use client";

import type { AnalyticsDTO, AnalyticsRange } from "@hotfix/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

export function useAnalytics(range: AnalyticsRange) {
  return useQuery({
    queryKey: ["analytics", range],
    queryFn: () =>
      api
        .get<{ analytics: AnalyticsDTO }>(`/stats/analytics?range=${range}`)
        .then((r) => r.analytics),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

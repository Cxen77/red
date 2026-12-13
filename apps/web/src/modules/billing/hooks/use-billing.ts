"use client";

import type { BillingDTO } from "@hotfix/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { qk } from "@/lib/query-keys";

/** `waiting`: just back from checkout, so poll until the webhook activates the plan. */
export function useBilling(waiting = false) {
  return useQuery({
    queryKey: qk.billing,
    queryFn: () => api.get<{ billing: BillingDTO }>("/billing").then((r) => r.billing),
    refetchInterval: (q) => (waiting && !q.state.data?.hasAccess ? 3_000 : false),
  });
}

const go = ({ url }: { url: string }) => {
  window.location.href = url;
};

/** Opens Polar's checkout in this tab. */
export function useCheckout() {
  return useMutation({
    mutationFn: () => api.post<{ url: string }>("/billing/checkout"),
    onSuccess: go,
    meta: { silent: true },
  });
}

/** Opens Polar's customer portal: card, invoices, cancelling. */
export function usePortal() {
  return useMutation({
    mutationFn: () => api.post<{ url: string }>("/billing/portal"),
    onSuccess: go,
  });
}

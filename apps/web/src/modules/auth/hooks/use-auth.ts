"use client";

import type { AuthConfigDTO, UserDTO } from "@hotfix/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { analyticsOptedOut, resetAnalytics } from "@/lib/analytics";
import { api } from "@/lib/api-client";
import { withAttribution } from "@/lib/attribution";
import { authClient } from "@/lib/auth-client";
import { HOSTED } from "@/lib/hosted";
import { qk } from "@/lib/query-keys";

export function useMe() {
  return useQuery({
    queryKey: qk.me,
    queryFn: () => api.get<{ user: UserDTO }>("/auth/me").then((r) => r.user),
    staleTime: 5 * 60_000,
  });
}

export function useAuthConfig() {
  return useQuery({
    queryKey: qk.authConfig,
    queryFn: () => api.get<AuthConfigDTO>("/auth/config"),
  });
}

export function safeNext(next: string | null): string {
  return next?.startsWith("/") && !next.startsWith("//") ? next : "/overview";
}

/**
 * Where a new account lands. The hosted instance wants a subscription before anything else (the
 * rest of the app answers 402), so it starts at billing; a self-hosted one goes to onboarding.
 */
const NEW_ACCOUNT_PAGE = HOSTED ? "/billing" : "/onboarding";

/** Redirects to GitHub; Better Auth brings the user back to `next` (or NEW_ACCOUNT_PAGE if new). */
export function useGithubSignIn(next: string | null) {
  return useMutation({
    mutationFn: async () => {
      const { error } = await authClient.signIn.social({
        provider: "github",
        callbackURL: safeNext(next),
        // An opted-out browser carries nothing about where it came from.
        newUserCallbackURL:
          (await analyticsOptedOut()) === true
            ? NEW_ACCOUNT_PAGE
            : withAttribution(NEW_ACCOUNT_PAGE),
        errorCallbackURL: "/login",
      });
      if (error) throw new Error(error.message ?? "Couldn't start GitHub sign-in");
    },
    meta: { silent: true },
  });
}

/** First run: posts the GitHub App manifest to GitHub, which creates the app in one click. */
export function useCreateGithubApp() {
  return useMutation({
    mutationFn: async (org: string) => {
      const { action, manifest } = await api.get<{ action: string; manifest: object }>(
        `/github/manifest${org ? `?org=${encodeURIComponent(org)}` : ""}`,
      );
      const form = document.createElement("form");
      form.method = "post";
      form.action = action;
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "manifest";
      input.value = JSON.stringify(manifest);
      form.appendChild(input);
      document.body.appendChild(form);
      form.submit();
    },
    meta: { silent: true },
  });
}

/** Deletes the account and everything only it can reach, then leaves the app. */
export function useDeleteAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<void>("/auth/me", { confirm: "delete" }),
    onSuccess: () => {
      qc.clear();
      resetAnalytics();
      window.location.href = "/";
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => authClient.signOut(),
    onSettled: () => {
      qc.clear();
      resetAnalytics();
      window.location.href = "/login";
    },
  });
}

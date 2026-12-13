/** Central query-key factory so invalidations stay consistent across modules. */
export const qk = {
  me: ["me"] as const,
  authConfig: ["auth-config"] as const,
  projects: ["projects"] as const,
  project: (id: string) => ["projects", id] as const,
  incidents: (filters?: object) =>
    filters ? (["incidents", "list", filters] as const) : (["incidents"] as const),
  incident: (id: string) => ["incidents", "detail", id] as const,
  incidentEvents: (id: string) => ["incidents", "events", id] as const,
  incidentMessages: (id: string) => ["incidents", "messages", id] as const,
  settings: ["settings"] as const,
  githubInstallations: ["github", "installations"] as const,
  channels: ["channels"] as const,
  billing: ["billing"] as const,
  overview: (days: number) => ["overview", days] as const,
  action: (token: string) => ["action", token] as const,
};

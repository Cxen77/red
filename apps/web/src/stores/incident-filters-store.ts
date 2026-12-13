import type { IncidentStatus, Severity } from "@hotfix/shared";
import { create } from "zustand";

interface IncidentFilters {
  status: IncidentStatus | "all";
  severity: Severity | "all";
  projectId: string | "all";
  q: string;
  setStatus: (status: IncidentFilters["status"]) => void;
  setSeverity: (severity: IncidentFilters["severity"]) => void;
  setProjectId: (projectId: string) => void;
  setQuery: (q: string) => void;
  reset: () => void;
}

const initial = { status: "open" as const, severity: "all" as const, projectId: "all", q: "" };

export const useIncidentFilters = create<IncidentFilters>()((set) => ({
  ...initial,
  setStatus: (status) => set({ status }),
  setSeverity: (severity) => set({ severity }),
  setProjectId: (projectId) => set({ projectId }),
  setQuery: (q) => set({ q }),
  reset: () => set(initial),
}));

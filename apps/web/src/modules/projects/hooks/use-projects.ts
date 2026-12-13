"use client";

import type { CreateProjectInput, ProjectDTO, UpdateProjectInput } from "@hotfix/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api-client";
import { qk } from "@/lib/query-keys";

export function useProjects() {
  return useQuery({
    queryKey: qk.projects,
    queryFn: () => api.get<{ projects: ProjectDTO[] }>("/projects").then((r) => r.projects),
  });
}

export function useProject(id: string) {
  return useQuery({
    queryKey: qk.project(id),
    queryFn: () => api.get<{ project: ProjectDTO }>(`/projects/${id}`).then((r) => r.project),
    enabled: !!id,
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProjectInput) =>
      api.post<{ project: ProjectDTO }>("/projects", input).then((r) => r.project),
    meta: { silent: true },
    onSuccess: (project) => {
      qc.setQueryData(qk.project(project.id), project);
      qc.invalidateQueries({ queryKey: qk.projects });
    },
  });
}

export function useUpdateProject(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProjectInput) =>
      api.patch<{ project: ProjectDTO }>(`/projects/${id}`, input).then((r) => r.project),
    onSuccess: (project) => {
      qc.setQueryData(qk.project(id), project);
      qc.invalidateQueries({ queryKey: qk.projects });
      toast.success("Project saved");
    },
  });
}

export function useRotateIngestKey(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api.post<{ project: ProjectDTO }>(`/projects/${id}/rotate-key`).then((r) => r.project),
    onSuccess: (project) => {
      qc.setQueryData(qk.project(id), project);
      toast.success("Ingest key rotated. Update your log drains.");
    },
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/projects/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.projects });
      qc.invalidateQueries({ queryKey: qk.incidents() });
      toast.success("Project deleted");
    },
  });
}

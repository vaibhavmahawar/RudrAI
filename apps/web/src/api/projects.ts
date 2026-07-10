import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type ApiError } from "./client.js";
import type { Project } from "./types.js";

const projectsKey = (orgId: string) => ["orgs", orgId, "projects"] as const;
const projectKey = (projectId: string) => ["projects", projectId] as const;

export function useProjects(orgId: string | null) {
  return useQuery<Project[]>({
    queryKey: orgId ? projectsKey(orgId) : ["orgs", "none", "projects"],
    queryFn: async () => {
      const res = await apiFetch<{ projects: Project[] }>(`/orgs/${orgId!}/projects`);
      return res.projects;
    },
    enabled: !!orgId,
  });
}

export function useProject(projectId: string | null) {
  return useQuery<Project>({
    queryKey: projectId ? projectKey(projectId) : ["projects", "none"],
    queryFn: () => apiFetch<Project>(`/projects/${projectId!}`),
    enabled: !!projectId,
  });
}

export function useCreateProject(orgId: string) {
  const qc = useQueryClient();
  return useMutation<Project, ApiError, { name: string; description?: string }>({
    mutationFn: (body) =>
      apiFetch<Project>(`/orgs/${orgId}/projects`, { method: "POST", body, csrf: true }),
    onSuccess: () => qc.invalidateQueries({ queryKey: projectsKey(orgId) }),
  });
}

export function useUpdateProject(project: Pick<Project, "id" | "orgId">) {
  const qc = useQueryClient();
  return useMutation<Project, ApiError, { name?: string; description?: string | null }>({
    mutationFn: (body) =>
      apiFetch<Project>(`/projects/${project.id}`, { method: "PATCH", body, csrf: true }),
    onSuccess: (updated) => {
      qc.setQueryData(projectKey(project.id), updated);
      qc.invalidateQueries({ queryKey: projectsKey(project.orgId) });
    },
  });
}

export function useDeleteProject(project: Pick<Project, "id" | "orgId">) {
  const qc = useQueryClient();
  return useMutation<void, ApiError, void>({
    mutationFn: () => apiFetch<void>(`/projects/${project.id}`, { method: "DELETE", csrf: true }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: projectsKey(project.orgId) });
      qc.removeQueries({ queryKey: projectKey(project.id) });
    },
  });
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type ApiError } from "./client.js";
import type { Integration, RepoProvider } from "./types.js";

const integrationsKey = (projectId: string) => ["projects", projectId, "integrations"] as const;

export function useIntegrations(projectId: string | null) {
  return useQuery<Integration[]>({
    queryKey: projectId ? integrationsKey(projectId) : ["projects", "none", "integrations"],
    queryFn: async () => {
      const res = await apiFetch<{ integrations: Integration[] }>(
        `/projects/${projectId!}/integrations`,
      );
      return res.integrations;
    },
    enabled: !!projectId,
  });
}

export function useSetIntegration(projectId: string, provider: RepoProvider = "GITHUB") {
  const qc = useQueryClient();
  return useMutation<Integration, ApiError, { token: string }>({
    mutationFn: (body) =>
      apiFetch<Integration>(`/projects/${projectId}/integrations/${provider}`, {
        method: "PUT",
        body,
        csrf: true,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: integrationsKey(projectId) }),
  });
}

export function useRemoveIntegration(projectId: string, provider: RepoProvider = "GITHUB") {
  const qc = useQueryClient();
  return useMutation<void, ApiError, void>({
    mutationFn: () =>
      apiFetch<void>(`/projects/${projectId}/integrations/${provider}`, {
        method: "DELETE",
        csrf: true,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: integrationsKey(projectId) }),
  });
}

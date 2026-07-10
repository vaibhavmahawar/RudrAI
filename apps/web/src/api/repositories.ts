import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type ApiError } from "./client.js";
import type { Repository, RepositoryValidation } from "./types.js";

const reposKey = (projectId: string) => ["projects", projectId, "repositories"] as const;

export function useRepositories(projectId: string | null) {
  return useQuery<Repository[]>({
    queryKey: projectId ? reposKey(projectId) : ["projects", "none", "repositories"],
    queryFn: async () => {
      const res = await apiFetch<{ repositories: Repository[] }>(
        `/projects/${projectId!}/repositories`,
      );
      return res.repositories;
    },
    enabled: !!projectId,
  });
}

export function useConnectRepository(projectId: string) {
  const qc = useQueryClient();
  return useMutation<Repository, ApiError, { url: string; defaultBranch?: string }>({
    mutationFn: (body) =>
      apiFetch<Repository>(`/projects/${projectId}/repositories`, {
        method: "POST",
        body: { provider: "GITHUB", ...body },
        csrf: true,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: reposKey(projectId) }),
  });
}

export function useValidateRepository(projectId: string) {
  const qc = useQueryClient();
  return useMutation<RepositoryValidation, ApiError, { repositoryId: string }>({
    mutationFn: ({ repositoryId }) =>
      apiFetch<RepositoryValidation>(`/repositories/${repositoryId}/validate`, {
        method: "POST",
        csrf: true,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: reposKey(projectId) }),
  });
}

export function useRemoveRepository(projectId: string) {
  const qc = useQueryClient();
  return useMutation<void, ApiError, { repositoryId: string }>({
    mutationFn: ({ repositoryId }) =>
      apiFetch<void>(`/repositories/${repositoryId}`, { method: "DELETE", csrf: true }),
    onSuccess: () => qc.invalidateQueries({ queryKey: reposKey(projectId) }),
  });
}

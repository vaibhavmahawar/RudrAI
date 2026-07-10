import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type ApiError } from "./client.js";
import type { PromptKey, PromptVersion, RenderResult, RoleType } from "./types.js";

const keysKey = ["prompts"] as const;
const versionsKey = (key: string) => ["prompts", key, "versions"] as const;

export function usePromptKeys() {
  return useQuery<PromptKey[]>({
    queryKey: keysKey,
    queryFn: async () => (await apiFetch<{ prompts: PromptKey[] }>("/prompts")).prompts,
  });
}

export function usePromptVersions(key: string | null) {
  return useQuery<PromptVersion[]>({
    queryKey: key ? versionsKey(key) : ["prompts", "none", "versions"],
    queryFn: async () =>
      (await apiFetch<{ versions: PromptVersion[] }>(`/prompts/${key!}/versions`)).versions,
    enabled: !!key,
  });
}

export function useCreatePrompt() {
  const qc = useQueryClient();
  return useMutation<
    PromptVersion,
    ApiError,
    { key: string; roleType?: RoleType; content: string }
  >({
    mutationFn: (body) => apiFetch<PromptVersion>("/prompts", { method: "POST", body, csrf: true }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: keysKey });
      void qc.invalidateQueries({ queryKey: versionsKey(created.key) });
    },
  });
}

export function useActivatePrompt() {
  const qc = useQueryClient();
  return useMutation<PromptVersion, ApiError, { key: string; version: number }>({
    mutationFn: ({ key, version }) =>
      apiFetch<PromptVersion>(`/prompts/${key}/versions/${version}/activate`, {
        method: "POST",
        csrf: true,
      }),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: keysKey });
      void qc.invalidateQueries({ queryKey: versionsKey(p.key) });
    },
  });
}

export function useRenderPrompt() {
  return useMutation<
    RenderResult,
    ApiError,
    { key: string; variables: Record<string, string>; version?: number }
  >({
    mutationFn: ({ key, variables, version }) =>
      apiFetch<RenderResult>(`/prompts/${key}/render`, {
        method: "POST",
        body: { variables, version },
      }),
  });
}

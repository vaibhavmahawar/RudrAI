import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "./client.js";
import type {
  GraphImpactNode,
  GraphNode,
  GraphOverview,
  GraphSearchItem,
} from "./types.js";

const base = (projectId: string) => ["projects", projectId, "graph"] as const;
const enc = encodeURIComponent;

export function useGraphOverview(projectId: string) {
  return useQuery<GraphOverview>({
    queryKey: [...base(projectId), "overview"],
    queryFn: () => apiFetch<GraphOverview>(`/projects/${projectId}/graph/overview`),
  });
}

export function useGraphSearch(projectId: string, q: string, limit = 20) {
  return useQuery<GraphSearchItem[]>({
    queryKey: [...base(projectId), "search", q, limit],
    queryFn: async () =>
      (
        await apiFetch<{ results: GraphSearchItem[] }>(
          `/projects/${projectId}/graph/search?q=${enc(q)}&limit=${limit}`,
        )
      ).results,
    enabled: q.trim().length > 0,
  });
}

export function useGraphCallers(projectId: string, sig: string | null, enabled: boolean) {
  return useQuery<GraphNode[]>({
    queryKey: [...base(projectId), "callers", sig],
    queryFn: async () =>
      (
        await apiFetch<{ functions: GraphNode[] }>(
          `/projects/${projectId}/graph/functions/${enc(sig!)}/callers`,
        )
      ).functions,
    enabled: enabled && !!sig,
  });
}

export function useGraphCallees(projectId: string, sig: string | null, enabled: boolean) {
  return useQuery<GraphNode[]>({
    queryKey: [...base(projectId), "callees", sig],
    queryFn: async () =>
      (
        await apiFetch<{ functions: GraphNode[] }>(
          `/projects/${projectId}/graph/functions/${enc(sig!)}/callees`,
        )
      ).functions,
    enabled: enabled && !!sig,
  });
}

export function useGraphImpact(
  projectId: string,
  sig: string | null,
  depth: number,
  enabled: boolean,
) {
  return useQuery<GraphImpactNode[]>({
    queryKey: [...base(projectId), "impact", sig, depth],
    queryFn: async () =>
      (
        await apiFetch<{ functions: GraphImpactNode[] }>(
          `/projects/${projectId}/graph/functions/${enc(sig!)}/impact?depth=${depth}`,
        )
      ).functions,
    enabled: enabled && !!sig,
  });
}

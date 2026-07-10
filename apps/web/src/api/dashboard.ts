import { useQueries, useQuery } from "@tanstack/react-query";
import { apiFetch } from "./client.js";
import type { DashboardSummary } from "./types.js";

export function useDashboard(projectId: string) {
  return useQuery<DashboardSummary>({
    queryKey: ["projects", projectId, "dashboard"],
    queryFn: () => apiFetch<DashboardSummary>(`/projects/${projectId}/dashboard`),
  });
}

export interface OrgKpis {
  loading: boolean;
  runs: number;
  active: number;
  cost: number;
  pendingApprovals: number;
  evalPassRate: number | null;
}

/** Aggregates the per-project dashboards for a set of projects into org-wide KPIs. */
export function useProjectDashboards(projectIds: string[]): OrgKpis {
  const results = useQueries({
    queries: projectIds.map((id) => ({
      queryKey: ["projects", id, "dashboard"],
      queryFn: () => apiFetch<DashboardSummary>(`/projects/${id}/dashboard`),
      staleTime: 30_000,
    })),
  });

  const loading = results.some((r) => r.isPending);
  let runs = 0;
  let active = 0;
  let cost = 0;
  let pendingApprovals = 0;
  let evalPass = 0;
  let evalScored = 0;
  for (const r of results) {
    const d = r.data;
    if (!d) continue;
    runs += d.runs.total;
    active += d.runs.active;
    cost += d.cost.total;
    pendingApprovals += d.approvals.pending;
    evalPass += d.evaluations.passed;
    evalScored += d.evaluations.passed + d.evaluations.failed;
  }
  return {
    loading,
    runs,
    active,
    cost,
    pendingApprovals,
    evalPassRate: evalScored === 0 ? null : evalPass / evalScored,
  };
}

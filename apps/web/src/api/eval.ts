import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type ApiError } from "./client.js";
import type { EvalCriterion, EvalResult, EvalSuite } from "./types.js";

const suitesKey = (projectId: string) => ["projects", projectId, "eval-suites"] as const;
const resultsKey = (projectId: string) => ["projects", projectId, "evaluations"] as const;

export function useEvalSuites(projectId: string) {
  return useQuery<EvalSuite[]>({
    queryKey: suitesKey(projectId),
    queryFn: async () =>
      (await apiFetch<{ suites: EvalSuite[] }>(`/projects/${projectId}/eval-suites`)).suites,
  });
}

export interface CreateSuiteInput {
  name: string;
  description?: string;
  criteria: Pick<EvalCriterion, "key" | "description">[];
  passThreshold?: number;
}

export function useCreateEvalSuite(projectId: string) {
  const qc = useQueryClient();
  return useMutation<EvalSuite, ApiError, CreateSuiteInput>({
    mutationFn: (body) =>
      apiFetch<EvalSuite>(`/projects/${projectId}/eval-suites`, {
        method: "POST",
        body,
        csrf: true,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: suitesKey(projectId) });
    },
  });
}

export function useProjectEvaluations(projectId: string) {
  return useQuery<EvalResult[]>({
    queryKey: resultsKey(projectId),
    queryFn: async () =>
      (await apiFetch<{ results: EvalResult[] }>(`/projects/${projectId}/evaluations`)).results,
  });
}

/** Evaluate a completed run against a suite; refresh the project results feed on success. */
export function useEvaluateRun(projectId: string) {
  const qc = useQueryClient();
  return useMutation<EvalResult, ApiError, { runId: string; suiteId: string }>({
    mutationFn: ({ runId, suiteId }) =>
      apiFetch<EvalResult>(`/runs/${runId}/evaluate`, {
        method: "POST",
        body: { suiteId },
        csrf: true,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: resultsKey(projectId) });
    },
  });
}

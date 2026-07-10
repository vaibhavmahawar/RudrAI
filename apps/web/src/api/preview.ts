import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiDownload, apiFetch, type ApiError } from "./client.js";

export type PreviewPhase = "installing" | "starting" | "running" | "failed";

export interface PreviewServiceInfo {
  name: string;
  url: string;
}

export interface PreviewRunning {
  projectId: string;
  runId: string;
  status: "running";
  /** Lifecycle of a build-required app; static previews are "running" immediately. */
  phase: PreviewPhase;
  /** Navigable URL of the primary service; "" until phase === "running". */
  url: string;
  port: number | null;
  kind: "app" | "browser";
  fileCount: number;
  services: PreviewServiceInfo[];
  logs: string[];
  error: string | null;
  startedAt: string;
}

export type PreviewState = PreviewRunning | { status: "stopped" };

const previewKey = (projectId: string, runId: string) =>
  ["projects", projectId, "runs", runId, "preview"] as const;

const base = (projectId: string, runId: string) =>
  `/projects/${projectId}/runs/${runId}/preview`;

/** Current preview state for a run's isolated workspace (Preview/Run stage). */
export function usePreview(projectId: string | null, runId: string | null) {
  return useQuery<PreviewState>({
    queryKey:
      projectId && runId ? previewKey(projectId, runId) : ["projects", "none", "preview"],
    queryFn: async () => apiFetch<PreviewState>(base(projectId!, runId!)),
    enabled: !!projectId && !!runId,
    // Poll while a build-required app is installing/starting so the panel advances on its own.
    refetchInterval: (query) => {
      const data = query.state.data;
      if (data && data.status === "running" && (data.phase === "installing" || data.phase === "starting")) {
        return 2000;
      }
      return false;
    },
  });
}

export function useStartPreview(projectId: string, runId: string) {
  const qc = useQueryClient();
  return useMutation<PreviewRunning, ApiError, void>({
    mutationFn: () => apiFetch<PreviewRunning>(base(projectId, runId), { method: "POST", csrf: true }),
    onSuccess: (data) => qc.setQueryData(previewKey(projectId, runId), data),
  });
}

/**
 * Self-healing loop: ask the backend to run the Fixer role over the failed workspace and relaunch
 * the preview. Returns the freshly (re)started preview so the panel resumes its install/start poll.
 */
export function useRepairPreview(projectId: string, runId: string) {
  const qc = useQueryClient();
  return useMutation<PreviewRunning, ApiError, void>({
    mutationFn: () =>
      apiFetch<PreviewRunning>(`${base(projectId, runId)}/repair`, { method: "POST", csrf: true }),
    onSuccess: (data) => {
      qc.setQueryData(previewKey(projectId, runId), data);
      // A repair adds a Fixer step to the timeline — refresh the steps list.
      void qc.invalidateQueries({ queryKey: ["runs", runId, "steps"] });
    },
  });
}

export function useStopPreview(projectId: string, runId: string) {
  const qc = useQueryClient();
  return useMutation<{ stopped: boolean }, ApiError, void>({
    mutationFn: () =>
      apiFetch<{ stopped: boolean }>(base(projectId, runId), { method: "DELETE", csrf: true }),
    onSuccess: () => qc.setQueryData(previewKey(projectId, runId), { status: "stopped" }),
  });
}

export interface GitHubPushResult {
  owner: string;
  repo: string;
  url: string;
  branch: string;
}

/** Download the run's generated source as a .zip ("run it locally"). */
export function useDownloadArchive(projectId: string, runId: string) {
  return useMutation<void, ApiError, void>({
    mutationFn: () =>
      apiDownload(`/projects/${projectId}/runs/${runId}/archive`, `rudra-${runId}.zip`),
  });
}

/** Publish the run's generated project to a fresh GitHub repo. */
export function useGitHubPush(projectId: string, runId: string) {
  return useMutation<GitHubPushResult, ApiError, { name?: string; private?: boolean }>({
    mutationFn: (input) =>
      apiFetch<GitHubPushResult>(`/projects/${projectId}/runs/${runId}/github/push`, {
        method: "POST",
        csrf: true,
        body: input,
      }),
  });
}

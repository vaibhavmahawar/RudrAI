import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type ApiError } from "./client.js";
import type { Run, RunStep, StartRunResult, ToolCall } from "./types.js";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

const runsKey = (projectId: string) => ["projects", projectId, "runs"] as const;
const runKey = (runId: string) => ["runs", runId] as const;
const stepsKey = (runId: string) => ["runs", runId, "steps"] as const;
const toolCallsKey = (stepId: string) => ["run-steps", stepId, "tool-calls"] as const;

export function useRuns(projectId: string) {
  return useQuery<Run[]>({
    queryKey: runsKey(projectId),
    queryFn: async () => (await apiFetch<{ runs: Run[] }>(`/projects/${projectId}/runs`)).runs,
  });
}

export function useRun(runId: string | null) {
  return useQuery<Run>({
    queryKey: runId ? runKey(runId) : ["runs", "none"],
    queryFn: async () => apiFetch<Run>(`/runs/${runId!}`),
    enabled: !!runId,
  });
}

export function useRunSteps(runId: string | null) {
  return useQuery<RunStep[]>({
    queryKey: runId ? stepsKey(runId) : ["runs", "none", "steps"],
    queryFn: async () => (await apiFetch<{ steps: RunStep[] }>(`/runs/${runId!}/steps`)).steps,
    enabled: !!runId,
  });
}

/**
 * Tool-call trace for a step (Node Inspector, M23). Enabled only when a step is expanded; the live
 * stream invalidates this key on tool events so an open inspector refreshes as calls land.
 */
export function useToolCalls(stepId: string | null, enabled: boolean) {
  return useQuery<ToolCall[]>({
    queryKey: stepId ? toolCallsKey(stepId) : ["run-steps", "none", "tool-calls"],
    queryFn: async () =>
      (await apiFetch<{ toolCalls: ToolCall[] }>(`/run-steps/${stepId!}/tool-calls`)).toolCalls,
    enabled: enabled && !!stepId,
  });
}

export function useStartRun(projectId: string) {
  const qc = useQueryClient();
  return useMutation<
    StartRunResult,
    ApiError,
    { requirement: string; conversationId?: string; requireApproval?: boolean; stack?: string }
  >({
    mutationFn: (body) =>
      apiFetch<StartRunResult>(`/projects/${projectId}/runs`, { method: "POST", body, csrf: true }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: runsKey(projectId) });
    },
  });
}

export function useCancelRun(runId: string) {
  const qc = useQueryClient();
  return useMutation<Run, ApiError, void>({
    mutationFn: () => apiFetch<Run>(`/runs/${runId}/cancel`, { method: "POST", csrf: true }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: runKey(runId) });
      void qc.invalidateQueries({ queryKey: stepsKey(runId) });
    },
  });
}

export interface ConsoleLine {
  seq: number;
  /** SSE event name, e.g. "run.started", "tool.called", "error". */
  kind: string;
  severity: "info" | "success" | "warning" | "error";
  text: string;
  at: number;
}

export interface RunStreamState {
  connected: boolean;
  /** Accumulated live tokens per step id (Mock emits a single delta). */
  liveTokens: Record<string, string>;
  /** Chronological event log for the Live Console (M23). */
  log: ConsoleLine[];
  lastError: string | null;
}

interface Frame {
  [key: string]: unknown;
}

function parse(ev: Event): Frame {
  try {
    const data = (ev as MessageEvent).data;
    return typeof data === "string" && data ? (JSON.parse(data) as Frame) : {};
  } catch {
    return {};
  }
}

/** Human one-liner + severity for a stream frame (defensive about payload shape). */
function summarize(kind: string, f: Frame): { text: string; severity: ConsoleLine["severity"] } {
  const tool = typeof f.toolName === "string" ? f.toolName : "";
  const status = typeof f.status === "string" ? f.status : "";
  switch (kind) {
    case "run.started":
      return { text: "Run started", severity: "info" };
    case "step.started":
      return { text: `Step started · ${String(f.roleType ?? "")} ${String(f.title ?? "")}`.trim(), severity: "info" };
    case "step.finished":
      return {
        text: `Step ${status === "FAILED" ? "failed" : "finished"}`,
        severity: status === "FAILED" ? "error" : "success",
      };
    case "tool.called":
      return { text: `Tool called · ${tool}`, severity: "info" };
    case "tool.result":
      return {
        text: `Tool result · ${tool} (${status})`,
        severity: status === "SUCCEEDED" ? "success" : "warning",
      };
    case "tool.denied":
      return { text: `Permission denied · ${tool}`, severity: "warning" };
    case "approval.required":
      return { text: "Awaiting human approval of the plan", severity: "warning" };
    case "approval.approved":
      return { text: "Plan approved — resuming", severity: "success" };
    case "approval.rejected":
      return { text: "Plan rejected", severity: "error" };
    case "run.finished":
      return { text: `Run finished (${String(f.status ?? "")})`, severity: "success" };
    case "error":
      return { text: `Error: ${String(f.message ?? "run error")}`, severity: "error" };
    default:
      return { text: kind, severity: "info" };
  }
}

/**
 * Subscribes to a run's SSE timeline (Level 7 §9). The cookie authenticates the EventSource
 * automatically (same-origin via the Vite proxy). Every event refreshes the React Query caches and
 * appends a Live Console line; on reconnect we refetch `/steps` to backfill anything missed (Redis
 * is best-effort — Postgres is the durable truth). Tokens accumulate locally for live rendering, and
 * tool events invalidate the open step's tool-call trace.
 */
export function useRunStream(runId: string | null): RunStreamState {
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [liveTokens, setLiveTokens] = useState<Record<string, string>>({});
  const [log, setLog] = useState<ConsoleLine[]>([]);
  const [lastError, setLastError] = useState<string | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    if (!runId) return;
    setLiveTokens({});
    setLog([]);
    setLastError(null);
    seqRef.current = 0;

    const es = new EventSource(`${API_BASE}/runs/${runId}/stream`, { withCredentials: true });
    esRef.current = es;

    const refreshSteps = (): void => {
      void qc.invalidateQueries({ queryKey: stepsKey(runId) });
    };
    const refreshRun = (): void => {
      void qc.invalidateQueries({ queryKey: runKey(runId) });
    };
    const refreshToolCalls = (): void => {
      void qc.invalidateQueries({ queryKey: ["run-steps"] });
    };
    const append = (kind: string, f: Frame): void => {
      const { text, severity } = summarize(kind, f);
      setLog((prev) => [...prev, { seq: seqRef.current++, kind, severity, text, at: Date.now() }]);
    };

    es.onopen = () => {
      setConnected(true);
      refreshSteps(); // backfill on (re)connect
    };
    es.addEventListener("run.started", (ev) => {
      append("run.started", parse(ev));
      refreshRun();
    });
    es.addEventListener("step.started", (ev) => {
      append("step.started", parse(ev));
      refreshSteps();
    });
    es.addEventListener("token", (ev) => {
      const f = parse(ev);
      const stepId = typeof f.stepId === "string" ? f.stepId : null;
      const delta = typeof f.delta === "string" ? f.delta : "";
      if (stepId) setLiveTokens((prev) => ({ ...prev, [stepId]: (prev[stepId] ?? "") + delta }));
    });
    es.addEventListener("tool.called", (ev) => {
      append("tool.called", parse(ev));
      refreshToolCalls();
    });
    es.addEventListener("tool.result", (ev) => {
      append("tool.result", parse(ev));
      refreshToolCalls();
    });
    es.addEventListener("tool.denied", (ev) => {
      append("tool.denied", parse(ev));
      refreshToolCalls();
    });
    es.addEventListener("step.finished", (ev) => {
      append("step.finished", parse(ev));
      refreshSteps();
    });
    es.addEventListener("approval.required", (ev) => {
      append("approval.required", parse(ev));
      refreshRun();
    });
    es.addEventListener("approval.approved", (ev) => {
      append("approval.approved", parse(ev));
      refreshRun();
    });
    es.addEventListener("approval.rejected", (ev) => {
      append("approval.rejected", parse(ev));
      refreshRun();
      es.close();
      setConnected(false);
    });
    es.addEventListener("run.finished", (ev) => {
      append("run.finished", parse(ev));
      refreshRun();
      refreshSteps();
      es.close();
      setConnected(false);
    });
    es.addEventListener("error", (ev) => {
      const data = (ev as MessageEvent).data;
      if (typeof data === "string" && data) {
        const f = parse(ev);
        append("error", f);
        setLastError(typeof f.message === "string" ? f.message : "Run error");
        refreshRun();
      }
      // Transport-level errors (no data) trigger EventSource's own auto-reconnect.
    });

    return () => {
      es.close();
      esRef.current = null;
      setConnected(false);
    };
  }, [runId, qc]);

  return { connected, liveTokens, log, lastError };
}

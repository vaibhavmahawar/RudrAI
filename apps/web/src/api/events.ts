import { useInfiniteQuery } from "@tanstack/react-query";
import { apiFetch } from "./client.js";
import type { EventFeed } from "./types.js";

export type EventSeverity = "info" | "success" | "warning" | "error";
export type EventCategory = "run" | "step" | "tool" | "approval" | "graph";

export interface EventMeta {
  label: string;
  category: EventCategory;
  severity: EventSeverity;
}

/**
 * Display metadata mirror of `@rudra/events` EVENT_CATALOG (the gateway is the canonical source and
 * enforces the `type` strings). Unknown types fall back to the raw type with "info" severity.
 */
export const EVENT_CATALOG: Record<string, EventMeta> = {
  RunStarted: { label: "Run started", category: "run", severity: "info" },
  AgentStarted: { label: "Step started", category: "step", severity: "info" },
  PromptSent: { label: "Prompt sent", category: "step", severity: "info" },
  ModelReturned: { label: "Model returned", category: "step", severity: "info" },
  ToolCalled: { label: "Tool called", category: "tool", severity: "info" },
  ToolResult: { label: "Tool result", category: "tool", severity: "success" },
  PermissionDenied: { label: "Permission denied", category: "tool", severity: "warning" },
  StepEvaluated: { label: "Step evaluated", category: "step", severity: "info" },
  AgentFinished: { label: "Step finished", category: "step", severity: "success" },
  ApprovalRequired: { label: "Approval required", category: "approval", severity: "warning" },
  HumanApproved: { label: "Approved", category: "approval", severity: "success" },
  HumanRejected: { label: "Rejected", category: "approval", severity: "error" },
  GraphUpdated: { label: "Graph updated", category: "graph", severity: "info" },
  RunFinished: { label: "Run finished", category: "run", severity: "success" },
  RunFailed: { label: "Run failed", category: "run", severity: "error" },
};

export const EVENT_TYPES = Object.keys(EVENT_CATALOG);

export interface EventFilters {
  type?: string;
  runId?: string;
}

const eventsKey = (projectId: string, filters: EventFilters) =>
  ["projects", projectId, "events", filters] as const;

const LIMIT = 50;

/**
 * Project activity feed (M22). Keyset pagination on the event id, newest first; the cookie
 * authenticates the request. Filters (event type / run) are part of the query key so switching
 * them starts a fresh page set.
 */
export function useEvents(projectId: string, filters: EventFilters = {}) {
  return useInfiniteQuery<EventFeed>({
    queryKey: eventsKey(projectId, filters),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(LIMIT) });
      if (filters.type) params.set("type", filters.type);
      if (filters.runId) params.set("runId", filters.runId);
      if (pageParam) params.set("cursor", pageParam as string);
      return apiFetch<EventFeed>(`/projects/${projectId}/events?${params.toString()}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });
}

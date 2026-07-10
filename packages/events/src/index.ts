/**
 * Canonical event catalog (Level 13 §2). Producers and the UI agree on these `type` values.
 * Payload types will be added per-event as milestones wire them up.
 */
export const EventType = {
  RunStarted: "RunStarted",
  AgentStarted: "AgentStarted",
  PromptSent: "PromptSent",
  ModelReturned: "ModelReturned",
  ToolCalled: "ToolCalled",
  ToolResult: "ToolResult",
  PermissionDenied: "PermissionDenied",
  StepEvaluated: "StepEvaluated",
  AgentFinished: "AgentFinished",
  ApprovalRequired: "ApprovalRequired",
  HumanApproved: "HumanApproved",
  HumanRejected: "HumanRejected",
  GraphUpdated: "GraphUpdated",
  RunFinished: "RunFinished",
  RunFailed: "RunFailed",
} as const;

export type EventType = (typeof EventType)[keyof typeof EventType];

/** Grouping + display metadata for the activity feed. One source of truth for producers + UI. */
export type EventCategory = "run" | "step" | "tool" | "approval" | "graph";
export type EventSeverity = "info" | "success" | "warning" | "error";

export interface EventMeta {
  /** Human label for the feed. */
  label: string;
  category: EventCategory;
  severity: EventSeverity;
}

export const EVENT_CATALOG: Record<EventType, EventMeta> = {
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

export const ActorType = {
  SYSTEM: "SYSTEM",
  USER: "USER",
  ROLE: "ROLE",
} as const;

export type ActorType = (typeof ActorType)[keyof typeof ActorType];

/**
 * Security-relevant actions written to `audit_logs` (Level 13 §4). Distinct from `EventType`
 * (operational telemetry): these are the low-volume, who-did-what-to-what records.
 */
export const AuditAction = {
  UserRegistered: "user.registered",
  UserLogin: "user.login",
  UserLoginFailed: "user.login_failed",
  UserLogout: "user.logout",
  OrgUpdated: "org.updated",
  MemberAdded: "member.added",
  MemberRoleChanged: "member.role_changed",
  MemberRemoved: "member.removed",
  ProjectCreated: "project.created",
  ProjectUpdated: "project.updated",
  ProjectDeleted: "project.deleted",
  RepositoryConnected: "repository.connected",
  RepositoryValidated: "repository.validated",
  RepositoryRemoved: "repository.removed",
  IntegrationSet: "integration.set",
  IntegrationRemoved: "integration.removed",
  PromptVersionCreated: "prompt.version_created",
  PromptActivated: "prompt.activated",
} as const;

export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

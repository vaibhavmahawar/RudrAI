export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
}

export interface OrgRef {
  id: string;
  name: string;
  slug: string;
}

export type MembershipRole = "OWNER" | "ADMIN" | "MEMBER";

export interface Membership {
  orgId: string;
  role: MembershipRole;
  org: OrgRef;
}

export interface AuthResponse {
  user: AuthUser;
  memberships: Membership[];
}

export interface OrgSummary {
  id: string;
  name: string;
  slug: string;
  role: MembershipRole;
}

export interface Member {
  userId: string;
  email: string;
  name: string | null;
  role: MembershipRole;
  joinedAt: string;
}

export interface Project {
  id: string;
  orgId: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export type RoleType = "PLANNER" | "ARCHITECT" | "BACKEND" | "FRONTEND";

export interface PromptVersion {
  id: string;
  key: string;
  version: number;
  roleType: RoleType | null;
  content: string;
  variables: string[];
  isActive: boolean;
  createdAt: string;
}

export interface PromptKey {
  key: string;
  roleType: RoleType | null;
  activeVersion: number | null;
  latestVersion: number;
  versionCount: number;
}

export interface RenderResult {
  key: string;
  version: number;
  rendered: string;
}

export type RunStatus =
  | "PENDING"
  | "RUNNING"
  | "AWAITING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type StepStatus = "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "SKIPPED";

export type MessageRole = "USER" | "ASSISTANT" | "SYSTEM" | "TOOL";

export interface Run {
  id: string;
  projectId: string;
  conversationId: string | null;
  requirement: string;
  status: RunStatus;
  startedAt: string | null;
  finishedAt: string | null;
  totalCost: string;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

export interface RunStep {
  id: string;
  runId: string;
  roleType: RoleType;
  sequence: number;
  title: string;
  status: StepStatus;
  input: unknown;
  output: unknown;
  reasoningSummary: string | null;
  cost: string;
  latencyMs: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StartRunResult {
  run: Run;
  streamUrl: string;
}

export type ToolCallStatus =
  | "PENDING"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "TIMEOUT"
  | "DENIED";

export interface ToolCall {
  id: string;
  toolName: string;
  status: ToolCallStatus;
  permissionGranted: boolean;
  input: unknown;
  output: unknown;
  latencyMs: number | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface ApprovalPlanStep {
  roleType: RoleType;
  title: string;
}

export interface Approval {
  id: string;
  runId: string;
  projectId: string;
  status: ApprovalStatus;
  kind: string;
  plan: ApprovalPlanStep[];
  requirement: string;
  reason: string | null;
  decidedById: string | null;
  requestedAt: string;
  decidedAt: string | null;
  createdAt: string;
}

export type ActorType = "SYSTEM" | "USER" | "ROLE";

export interface ActivityEvent {
  id: string;
  type: string;
  actorType: ActorType;
  actorId: string | null;
  runId: string | null;
  runStepId: string | null;
  payload: unknown;
  createdAt: string;
}

export interface EventFeed {
  events: ActivityEvent[];
  nextCursor: string | null;
}

export interface FieldIssue {
  field: string;
  issue: string;
}

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: FieldIssue[];
    requestId?: string;
  };
}

import {
  ActorType,
  type ApprovalStatus,
  MembershipRole,
  MessageRole,
  type PrismaClient,
  RoleType,
  type Run,
  RunStatus,
  type RunStep,
  StepStatus,
} from "@rudra/db";
import { EventType } from "@rudra/events";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import type {
  AgentStepInput,
  AgentStepResult,
  AiEngineClient,
} from "../../lib/ai-engine.client.js";
import type { EventsEmitter } from "../../lib/events.js";
import type { McpRuntimeClient, PreviewInfo } from "../../lib/mcp-runtime.client.js";
import type { ApprovalWithRun, RunsRepository } from "./runs.repository.js";
import type { ApprovalDecisionRequest, StartRunRequest } from "./runs.schema.js";

interface PlanStep {
  roleType: RoleType;
  title: string;
}

export interface RunDto {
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

export interface RunStepDto {
  id: string;
  runId: string;
  roleType: RoleType;
  sequence: number;
  title: string;
  status: StepStatus;
  promptId: string | null;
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
  run: RunDto;
  streamUrl: string;
}

export interface ApprovalDto {
  id: string;
  runId: string;
  projectId: string;
  status: ApprovalStatus;
  kind: string;
  plan: PlanStep[];
  /** Stack the agent proposed for this run; the reviewer approves it or picks another. */
  proposedStack: string | null;
  /** One-line rationale for the proposed stack. */
  stackRationale: string | null;
  requirement: string;
  reason: string | null;
  decidedById: string | null;
  requestedAt: string;
  decidedAt: string | null;
  createdAt: string;
}

function planFromPayload(payload: unknown): PlanStep[] {
  const raw = (payload as { plan?: unknown } | null)?.plan;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is PlanStep => !!s && typeof s === "object")
    .map((s) => ({
      roleType: (s as PlanStep).roleType,
      title: String((s as PlanStep).title ?? ""),
    }));
}

function stackFromPayload(payload: unknown): { stack: string | null; rationale: string | null } {
  const p = payload as { stack?: unknown; rationale?: unknown } | null;
  return {
    stack: typeof p?.stack === "string" ? p.stack : null,
    rationale: typeof p?.rationale === "string" ? p.rationale : null,
  };
}

function toApprovalDto(a: ApprovalWithRun): ApprovalDto {
  const { stack, rationale } = stackFromPayload(a.payload);
  return {
    id: a.id,
    runId: a.runId,
    projectId: a.run.projectId,
    status: a.status,
    kind: a.kind,
    plan: planFromPayload(a.payload),
    proposedStack: stack,
    stackRationale: rationale,
    requirement: a.run.requirement,
    reason: a.reason,
    decidedById: a.decidedById,
    requestedAt: a.requestedAt.toISOString(),
    decidedAt: a.decidedAt ? a.decidedAt.toISOString() : null,
    createdAt: a.createdAt.toISOString(),
  };
}

/** Bounded retries for a transient upstream (unreachable ai-engine) per step (Level 8 §7). */
const MAX_STEP_ATTEMPTS = 3;
/** Safety cap on plan length so a pathological Planner output can't spawn unbounded steps. */
const MAX_PLAN_STEPS = 12;
/**
 * Roles that actually build the app. In the default path we keep only these — a design brief plus a
 * single Builder (Frontend) that owns the whole app, with Backend only when the plan calls for it.
 * The optional review/ops roles (QA/SECURITY/DOCS/DEVOPS) are opt-in via an explicit roleFlow; they
 * are non-blocking and never edit built code, so they can't break a working app.
 */
const BUILD_ROLES: ReadonlySet<RoleType> = new Set([
  RoleType.ARCHITECT,
  RoleType.BACKEND,
  RoleType.FRONTEND,
]);
/** Roles whose failure must NOT fail the run (they're optional polish, run after the app is built). */
const OPTIONAL_ROLES: ReadonlySet<RoleType> = new Set([
  RoleType.QA,
  RoleType.SECURITY,
  RoleType.DOCS,
  RoleType.DEVOPS,
]);
/**
 * Fallback plan when the Planner returns no usable steps (malformed JSON, empty array). Without this
 * the run would finish COMPLETED having written zero code. Lean single-builder default: a design
 * brief then the Builder that owns the whole app.
 */
const FALLBACK_PLAN: PlanStep[] = [
  { roleType: RoleType.ARCHITECT, title: "Design the solution" },
  { roleType: RoleType.FRONTEND, title: "Build the app" },
];
/**
 * Builder role set each stack requires (mirrors the categories in ai-engine `stacks.py`). The chosen
 * stack — not a stack-blind Planner — decides which build roles run, so a full-stack pick ALWAYS runs
 * BACKEND (no dead server/ scaffolding) and a client-only pick never runs BACKEND. `auto`/unknown ids
 * aren't listed, so the Planner's own plan is trusted for them. Keep in sync with stacks.py.
 */
const STACK_BUILDERS: Record<string, RoleType[]> = {
  static: [RoleType.FRONTEND],
  react_vite: [RoleType.FRONTEND],
  nextjs: [RoleType.FRONTEND],
  node_api: [RoleType.BACKEND],
  python_fastapi: [RoleType.BACKEND],
  react_express: [RoleType.BACKEND, RoleType.FRONTEND],
  react_fastapi: [RoleType.BACKEND, RoleType.FRONTEND],
  cli_node: [RoleType.BACKEND],
  python_library: [RoleType.BACKEND],
  node_package: [RoleType.BACKEND],
};
const BUILDER_ROLES: ReadonlySet<RoleType> = new Set([RoleType.BACKEND, RoleType.FRONTEND]);
const DEFAULT_BUILDER_TITLE: Record<string, string> = {
  [RoleType.BACKEND]: "Build the backend API",
  [RoleType.FRONTEND]: "Build the app UI",
};

/**
 * Align a plan's BUILDER roles (BACKEND/FRONTEND) with what the chosen stack actually needs, so the
 * stack and the plan can't disagree. ARCHITECT and any optional roles (QA/DOCS/…) the Planner chose
 * are preserved in place; only the builder set is corrected — missing builders are added in the
 * stack's canonical order (BACKEND before FRONTEND so the API contract exists first), and builders
 * the stack doesn't use are dropped. Reuses the Planner's titles where it named a role. `auto`/
 * unknown stacks are returned unchanged (the Planner is trusted).
 */
function reconcilePlanToStack(plan: PlanStep[], stack: string | null | undefined): PlanStep[] {
  const builders = stack ? STACK_BUILDERS[stack] : undefined;
  if (!builders) return plan;
  const titleFor = (role: RoleType): string =>
    plan.find((s) => s.roleType === role)?.title ?? DEFAULT_BUILDER_TITLE[role] ?? "Build";
  const builderSteps: PlanStep[] = builders.map((role) => ({ roleType: role, title: titleFor(role) }));
  const architectSteps = plan.filter((s) => s.roleType === RoleType.ARCHITECT);
  const head =
    architectSteps.length > 0
      ? architectSteps
      : [{ roleType: RoleType.ARCHITECT, title: "Design the solution" }];
  const optionalSteps = plan.filter(
    (s) => s.roleType !== RoleType.ARCHITECT && !BUILDER_ROLES.has(s.roleType),
  );
  return [...head, ...builderSteps, ...optionalSteps];
}
/** Self-healing loop: title prefix for repair steps and how many auto-fix attempts we allow per run. */
const FIX_STEP_TITLE = "Repair startup failure";
const MAX_FIX_ATTEMPTS = 3;
/** Cap the failure context handed to the Fixer so a runaway log can't blow the prompt budget. */
const FIX_LOG_CHARS = 6000;
/** Stacks that can boot a running preview and are worth auto-verifying before COMPLETED. */
const PREVIEWABLE_STACKS: ReadonlySet<string> = new Set([
  "auto",
  "static",
  "react_vite",
  "nextjs",
  "node_api",
  "python_fastapi",
  "react_express",
  "react_fastapi",
]);
/** Stacks that render a browser UI, so a headless runtime check (page errors, failed fetches, blank
 * render) is meaningful. API/CLI/library stacks have no page to exercise, so they skip it. */
const UI_STACKS: ReadonlySet<string> = new Set([
  "auto",
  "static",
  "react_vite",
  "nextjs",
  "react_express",
  "react_fastapi",
]);
/** Max time to wait for a preview to settle into running/failed during the build-and-verify gate. */
const PREVIEW_SETTLE_TIMEOUT_MS = 120_000;
const PREVIEW_POLL_INTERVAL_MS = 2_500;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toRunDto(r: Run): RunDto {
  return {
    id: r.id,
    projectId: r.projectId,
    conversationId: r.conversationId,
    requirement: r.requirement,
    status: r.status,
    startedAt: r.startedAt ? r.startedAt.toISOString() : null,
    finishedAt: r.finishedAt ? r.finishedAt.toISOString() : null,
    totalCost: r.totalCost.toString(),
    createdById: r.createdById,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function toStepDto(s: RunStep): RunStepDto {
  return {
    id: s.id,
    runId: s.runId,
    roleType: s.roleType,
    sequence: s.sequence,
    title: s.title,
    status: s.status,
    promptId: s.promptId,
    input: s.input ?? null,
    output: s.output ?? null,
    reasoningSummary: s.reasoningSummary,
    cost: s.cost.toString(),
    latencyMs: s.latencyMs,
    startedAt: s.startedAt ? s.startedAt.toISOString() : null,
    finishedAt: s.finishedAt ? s.finishedAt.toISOString() : null,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

export class RunsService {
  constructor(
    private readonly repo: RunsRepository,
    private readonly prisma: PrismaClient,
    private readonly events: EventsEmitter,
    private readonly aiEngine: AiEngineClient,
    private readonly log: Logger,
    /** Model id used by the M7 skeleton; `mock` keeps the stack fully offline. */
    private readonly model = "mock",
    /** Optional: seeds the run workspace with its stack skeleton before roles run (P0). */
    private readonly mcpRuntime?: McpRuntimeClient,
    /**
     * Stronger model for the code-writing roles (Backend/Frontend/Architect + the Fixer repair
     * step). Defaults to `model` so single-model setups are unchanged.
     */
    private readonly codingModel: string = model,
  ) {}

  /**
   * Code-writing roles (and the Fixer repair step) get the stronger `codingModel`; everyone else —
   * planning, QA, security, docs, devops — uses the default. Keeps the expensive model where output
   * quality moves the needle without paying for it on every step.
   */
  private modelForRole(roleType: RoleType, task?: string): string {
    if (task === "repair") return this.codingModel;
    if (
      roleType === RoleType.BACKEND ||
      roleType === RoleType.FRONTEND ||
      roleType === RoleType.ARCHITECT
    ) {
      return this.codingModel;
    }
    return this.model;
  }

  /**
   * FR-2: create the run (PENDING), emit RunStarted, then kick off execution asynchronously and
   * return `202`. The executor is a floating task here (single-node); a durable queue arrives later.
   */
  async startRun(
    userId: string,
    projectId: string,
    input: StartRunRequest,
  ): Promise<StartRunResult> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);

    if (input.conversationId) {
      const ok = await this.repo.conversationInProject(input.conversationId, projectId);
      if (!ok) throw new AppError(ErrorCode.VALIDATION_FAILED, "Conversation not found in project.");
    }

    const run = await this.repo.createRun({
      projectId,
      conversationId: input.conversationId ?? null,
      requirement: input.requirement,
      createdById: userId,
      stack: input.stack ?? null,
    });
    await this.events.emit({
      type: EventType.RunStarted,
      actorType: ActorType.USER,
      actorId: userId,
      projectId,
      runId: run.id,
      payload: { runId: run.id, requirement: run.requirement },
    });
    this.log.info("run started", { runId: run.id, projectId, actorUserId: userId });

    // Fire-and-forget; failures are captured inside executeRun and reflected in run status/events.
    void this.executeRun(run.id, input.roleFlow, input.requireApproval).catch((err) => {
      this.log.error("run executor crashed", { runId: run.id, err: String(err) });
    });

    return { run: toRunDto(run), streamUrl: `/api/v1/runs/${run.id}/stream` };
  }

  /**
   * FR-2/FR-3 (M14): the run state machine. Run the Planner → materialize its plan into ordered
   * role steps → execute each in sequence, handing off shared state (prior step outputs). Every
   * transition is a durable step + event. Roles execute in `ai-engine`; sequencing/persistence stay
   * here (Level 11 §2, Level 5 §0). A CANCELLED run is honored between steps and before finishing.
   */
  async executeRun(runId: string, roleFlow?: RoleType[], requireApproval = false): Promise<void> {
    const run = await this.repo.findById(runId);
    if (!run || run.status !== RunStatus.PENDING) return; // idempotent / already handled

    try {
      await this.repo.setStatus(runId, RunStatus.RUNNING, { startedAt: new Date() });

      if (run.conversationId) {
        await this.repo.appendMessage({
          conversationId: run.conversationId,
          role: MessageRole.USER,
          content: run.requirement,
        });
      }

      // 1. Planner: decompose the requirement into an ordered plan.
      const planner = await this.runRoleStep(run, {
        roleType: RoleType.PLANNER,
        sequence: 1,
        title: "Plan the work",
        input: { requirement: run.requirement, roleFlow: roleFlow ?? null },
        agentInput: {
          roleType: RoleType.PLANNER,
          requirement: run.requirement,
          projectId: run.projectId,
          roleFlow,
          stack: run.stack ?? undefined,
        },
      });
      if (!planner.ok) {
        await this.failRun(run, "The AI engine is unavailable.");
        return;
      }

      // A malformed/empty Planner output would otherwise finish the run COMPLETED with zero code —
      // fall back to a lean default plan so the run still builds something runnable.
      let plan = this.extractPlan(planner.result.output);
      if (plan.length === 0) {
        this.log.warn("planner returned empty plan; using fallback", { runId: run.id });
        plan = FALLBACK_PLAN;
      }
      // Default path: keep only the build roles so a drifting Planner can't re-add the optional
      // review/ops roles that slow the run and risk editing built code. The full team is opt-in via
      // an explicit roleFlow (which the caller passes through untouched).
      if (!roleFlow || roleFlow.length === 0) {
        const lean = plan.filter((s) => BUILD_ROLES.has(s.roleType));
        if (lean.length > 0 && lean.length !== plan.length) {
          this.log.info("trimmed plan to build roles", {
            runId: run.id,
            from: plan.map((s) => s.roleType),
            to: lean.map((s) => s.roleType),
          });
        }
        if (lean.length > 0) plan = lean;
      }
      if (await this.isCancelled(runId)) return;

      // 2. Human gate: pause before any building role runs. The agent proposes the best target
      // stack (from the requirement) so the reviewer can approve it — or pick another — with one
      // tap, and the plan is snapshotted alongside it on the Approval row. The executor stops here;
      // a decision resumes via resumeRun, which seeds the CHOSEN stack before building. Workspace
      // seeding is deferred to the resume so a stack change at the gate seeds the right skeleton.
      if (requireApproval) {
        const classified = await this.aiEngine.classifyStack({
          requirement: run.requirement,
          model: this.model,
          stack: run.stack ?? undefined,
        });
        const proposedStack = classified?.stack ?? run.stack ?? "auto";
        const rationale = classified?.rationale ?? "";
        // Show a plan that already matches the proposed stack (unless the caller pinned a roleFlow),
        // so the approval card is coherent; resumeRun re-reconciles if the user overrides the stack.
        const gatePlan =
          roleFlow && roleFlow.length > 0 ? plan : reconcilePlanToStack(plan, proposedStack);
        const approval = await this.repo.createApproval({
          runId: run.id,
          kind: "STACK_PLAN",
          payload: { plan: gatePlan, stack: proposedStack, rationale },
        });
        await this.repo.setStatus(run.id, RunStatus.AWAITING_APPROVAL);
        await this.events.emit({
          type: EventType.ApprovalRequired,
          actorType: ActorType.SYSTEM,
          projectId: run.projectId,
          runId: run.id,
          payload: { approvalId: approval.id, plan: gatePlan, stack: proposedStack },
        });
        this.log.info("run awaiting stack+plan approval", {
          runId: run.id,
          approvalId: approval.id,
          proposedStack,
        });
        return;
      }

      // No gate: seed the run's workspace with its stack skeleton so building roles extend a
      // known-good, runnable project, then build. Best-effort seed (a missing runtime is non-fatal).
      // Reconcile builders to the stack unless the caller pinned an explicit roleFlow.
      await this.seedWorkspace(run);
      const directPlan =
        roleFlow && roleFlow.length > 0 ? plan : reconcilePlanToStack(plan, run.stack);
      await this.executePlan(run, directPlan, 2);
    } catch (err) {
      this.log.error("run execution failed", { runId, err: String(err) });
      try {
        await this.finish(run, RunStatus.FAILED, { code: ErrorCode.INTERNAL, message: "Run failed." });
      } catch {
        /* best effort */
      }
    }
  }

  /**
   * Execute the planned role steps (from `startSequence`), threading prior outputs as shared state,
   * then finish COMPLETED. Shared by the direct path and the post-approval resume. A CANCELLED run
   * is honored between steps and before finishing.
   */
  private async executePlan(run: Run, plan: PlanStep[], startSequence: number): Promise<void> {
    const priorSteps: NonNullable<AgentStepInput["priorSteps"]> = [];
    let sequence = startSequence;
    for (const planStep of plan) {
      if (await this.isCancelled(run.id)) return;
      const roleStep = await this.runRoleStep(run, {
        roleType: planStep.roleType,
        sequence,
        title: planStep.title,
        input: { requirement: run.requirement, title: planStep.title },
        agentInput: {
          roleType: planStep.roleType,
          requirement: run.requirement,
          title: planStep.title,
          projectId: run.projectId,
          plan,
          priorSteps: [...priorSteps],
          stack: run.stack ?? undefined,
        },
      });
      sequence += 1;
      if (!roleStep.ok) {
        // Optional roles (QA/SECURITY/DOCS/DEVOPS) are polish that runs after the app is built — a
        // failure there must not sink an otherwise-working run. Only a build role failing is fatal.
        if (OPTIONAL_ROLES.has(planStep.roleType)) {
          this.log.warn("optional role failed; continuing", {
            runId: run.id,
            roleType: planStep.roleType,
          });
          continue;
        }
        await this.failRun(run, "A role step failed.");
        return;
      }
      priorSteps.push({
        roleType: planStep.roleType,
        title: planStep.title,
        output: roleStep.result.output,
      });
    }

    if (await this.isCancelled(run.id)) return;

    // Auto build-and-heal gate: bring the preview up and, if it fails to boot, let the Fixer patch
    // and relaunch — so a run only reaches COMPLETED once the app actually runs (or we've exhausted
    // repair attempts). Best-effort and non-fatal: it must never turn a built run into a failure.
    await this.buildAndVerify(run);

    if (await this.isCancelled(run.id)) return;

    if (run.conversationId) {
      const flow = plan.map((s) => s.roleType).join(" → ") || "PLANNER";
      await this.repo.appendMessage({
        conversationId: run.conversationId,
        role: MessageRole.ASSISTANT,
        content: `Completed a ${plan.length + 1}-step run: PLANNER → ${flow}.`,
      });
    }

    await this.finish(run, RunStatus.COMPLETED);
  }

  /**
   * Seed the run's workspace with its chosen stack's skeleton (P0). No-op when no runtime client is
   * wired or no concrete stack was chosen. Best-effort: any failure is logged and swallowed so the
   * run still proceeds (the runtime falls back to scaffolding/building from an empty workspace).
   */
  private async seedWorkspace(run: Run): Promise<void> {
    if (!this.mcpRuntime || !run.stack) return;
    try {
      const result = await this.mcpRuntime.seedWorkspace(run.projectId, run.id, run.stack);
      if (result?.seeded) {
        this.log.info("workspace seeded", {
          runId: run.id,
          stack: run.stack,
          fileCount: result.fileCount,
        });
      }
    } catch (err) {
      this.log.warn("workspace seed failed", { runId: run.id, stack: run.stack, err: String(err) });
    }
  }

  /**
   * Execute a single role step: create it RUNNING, call ai-engine (bounded retries for transient
   * upstream failures, Level 8 §7), persist the output, and emit AgentStarted/AgentFinished.
   */
  private async runRoleStep(
    run: Run,
    opts: {
      roleType: RoleType;
      sequence: number;
      title: string;
      input: Record<string, unknown>;
      agentInput: Omit<AgentStepInput, "model">;
    },
  ): Promise<{ ok: true; result: AgentStepResult } | { ok: false }> {
    const step = await this.repo.createStep({
      runId: run.id,
      roleType: opts.roleType,
      sequence: opts.sequence,
      title: opts.title,
      status: StepStatus.RUNNING,
      input: opts.input,
      startedAt: new Date(),
    });
    await this.events.emit({
      type: EventType.AgentStarted,
      actorType: ActorType.SYSTEM,
      projectId: run.projectId,
      runId: run.id,
      runStepId: step.id,
      payload: {
        stepId: step.id,
        roleType: step.roleType,
        title: step.title,
        sequence: step.sequence,
      },
    });

    const model = this.modelForRole(opts.roleType, opts.agentInput.task);
    // Code-writing turns emit a whole file inside one tool call; the 1024-token seam default can
    // truncate that into malformed JSON. Give writing roles more room (still within Groq's 8192 cap).
    const isCoding = model === this.codingModel && this.codingModel !== this.model;
    const maxTokens = opts.agentInput.maxTokens ?? (isCoding ? 8192 : undefined);
    const startedMs = Date.now();
    let result: AgentStepResult | null = null;
    for (let attempt = 1; attempt <= MAX_STEP_ATTEMPTS && !result; attempt += 1) {
      // The persisted step id lets mcp-runtime resolve the project sandbox for tool-using roles.
      result = await this.aiEngine.runStep({
        ...opts.agentInput,
        model,
        maxTokens,
        runStepId: step.id,
      });
    }
    const latencyMs = Date.now() - startedMs;

    if (!result) {
      await this.repo.updateStep(step.id, {
        status: StepStatus.FAILED,
        latencyMs,
        finishedAt: new Date(),
      });
      await this.events.emit({
        type: EventType.AgentFinished,
        actorType: ActorType.SYSTEM,
        projectId: run.projectId,
        runId: run.id,
        runStepId: step.id,
        payload: { stepId: step.id, status: StepStatus.FAILED, cost: 0, latencyMs },
      });
      return { ok: false };
    }

    // Live-only token frame (Mock is non-streaming): one delta with the step's content.
    const content =
      typeof result.output.content === "string"
        ? result.output.content
        : JSON.stringify(result.output);
    await this.events.publishLive(run.id, "token", { stepId: step.id, delta: content });

    // A role may return 200 yet report it accomplished nothing (e.g. a coding role whose tool calls
    // all failed and wrote no files). Honour that self-reported outcome so the timeline reflects
    // reality instead of a blanket SUCCEEDED (Level 11 §2).
    const roleOk = (result.output as { ok?: unknown }).ok !== false;
    const stepStatus = roleOk ? StepStatus.SUCCEEDED : StepStatus.FAILED;

    await this.repo.updateStep(step.id, {
      status: stepStatus,
      output: {
        ...result.output,
        provider: result.provider,
        model: result.model,
        promptKey: result.promptKey,
        promptVersion: result.promptVersion,
      },
      reasoningSummary: result.reasoningSummary,
      latencyMs,
      finishedAt: new Date(),
    });
    await this.events.emit({
      type: EventType.AgentFinished,
      actorType: ActorType.SYSTEM,
      projectId: run.projectId,
      runId: run.id,
      runStepId: step.id,
      payload: { stepId: step.id, status: stepStatus, cost: 0, latencyMs },
    });
    return roleOk ? { ok: true, result } : { ok: false };
  }

  /** Validate + cap the Planner's plan; drop unknown roles and PLANNER (Level 11 §3). */
  private extractPlan(output: Record<string, unknown>): { roleType: RoleType; title: string }[] {
    const raw = (output as { plan?: unknown }).plan;
    if (!Array.isArray(raw)) return [];
    const valid = new Set<string>(Object.values(RoleType));
    const steps: { roleType: RoleType; title: string }[] = [];
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const roleType = (item as { roleType?: unknown }).roleType;
      if (typeof roleType !== "string" || !valid.has(roleType) || roleType === RoleType.PLANNER) {
        continue;
      }
      const title = String((item as { title?: unknown }).title ?? `${roleType} step`).slice(0, 200);
      steps.push({ roleType: roleType as RoleType, title });
      if (steps.length >= MAX_PLAN_STEPS) break;
    }
    return steps;
  }

  private async isCancelled(runId: string): Promise<boolean> {
    const current = await this.repo.findById(runId);
    return current?.status === RunStatus.CANCELLED;
  }

  private async failRun(run: Run, message: string): Promise<void> {
    await this.finish(run, RunStatus.FAILED, { code: ErrorCode.UPSTREAM_ERROR, message });
  }

  /** Terminal transition guarded against a concurrent cancel (won't overwrite CANCELLED). */
  private async finish(
    run: Run,
    status: RunStatus,
    error?: { code: string; message: string },
  ): Promise<void> {
    const current = await this.repo.findById(run.id);
    if (current && current.status === RunStatus.CANCELLED) return;

    await this.repo.setStatus(run.id, status, { finishedAt: new Date() });
    if (status === RunStatus.FAILED && error) {
      await this.events.emit({
        type: EventType.RunFailed,
        actorType: ActorType.SYSTEM,
        projectId: run.projectId,
        runId: run.id,
        payload: { code: error.code, message: error.message },
      });
      return;
    }
    await this.events.emit({
      type: EventType.RunFinished,
      actorType: ActorType.SYSTEM,
      projectId: run.projectId,
      runId: run.id,
      payload: { runId: run.id, status, totalCost: 0 },
    });
  }

  async listRuns(userId: string, projectId: string): Promise<RunDto[]> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);
    const runs = await this.repo.listByProject(projectId);
    return runs.map(toRunDto);
  }

  async getRun(userId: string, runId: string): Promise<RunDto> {
    const run = await this.assertRunAccess(userId, runId);
    return toRunDto(run);
  }

  async listSteps(userId: string, runId: string): Promise<RunStepDto[]> {
    await this.assertRunAccess(userId, runId);
    const steps = await this.repo.listSteps(runId);
    return steps.map(toStepDto);
  }

  async getStep(userId: string, runId: string, stepId: string): Promise<RunStepDto> {
    await this.assertRunAccess(userId, runId);
    const step = await this.repo.findStep(runId, stepId);
    if (!step) throw new AppError(ErrorCode.NOT_FOUND, "Step not found.");
    return toStepDto(step);
  }

  /** Reviewer queue for a project (Level 11 §6). Optionally filtered by status. */
  async listApprovals(
    userId: string,
    projectId: string,
    status?: ApprovalStatus,
  ): Promise<ApprovalDto[]> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);
    const rows = await this.repo.listApprovalsByProject(projectId, status);
    return rows.map(toApprovalDto);
  }

  /**
   * Record a reviewer's decision on a pending gate. REJECTED is terminal (run → REJECTED); APPROVED
   * transitions the run to APPROVED and resumes execution asynchronously (fire-and-forget, single
   * node — mirrors startRun). Guarded so a decided approval or a non-awaiting run can't be re-driven.
   */
  async decideApproval(
    userId: string,
    approvalId: string,
    input: ApprovalDecisionRequest,
  ): Promise<ApprovalDto> {
    const approval = await this.repo.findApprovalById(approvalId);
    if (!approval) throw new AppError(ErrorCode.NOT_FOUND, "Approval not found.");
    await this.assertProjectRole(userId, approval.run.projectId, MembershipRole.MEMBER);

    if (approval.status !== "PENDING") {
      throw new AppError(ErrorCode.CONFLICT, "This approval has already been decided.");
    }
    if (approval.run.status !== RunStatus.AWAITING_APPROVAL) {
      throw new AppError(ErrorCode.CONFLICT, "This run is not awaiting approval.");
    }

    if (input.decision === "REJECTED") {
      const decided = await this.repo.decideApproval(approvalId, {
        status: "REJECTED",
        decidedById: userId,
        reason: input.reason ?? null,
      });
      await this.repo.setStatus(approval.runId, RunStatus.REJECTED, { finishedAt: new Date() });
      await this.events.emit({
        type: EventType.HumanRejected,
        actorType: ActorType.USER,
        actorId: userId,
        projectId: approval.run.projectId,
        runId: approval.runId,
        payload: { approvalId, reason: input.reason ?? null },
      });
      this.log.info("run rejected", { runId: approval.runId, actorUserId: userId });
      return toApprovalDto({ ...decided, run: approval.run });
    }

    const decided = await this.repo.decideApproval(approvalId, {
      status: "APPROVED",
      decidedById: userId,
      reason: input.reason ?? null,
    });
    await this.repo.setStatus(approval.runId, RunStatus.APPROVED);
    await this.events.emit({
      type: EventType.HumanApproved,
      actorType: ActorType.USER,
      actorId: userId,
      projectId: approval.run.projectId,
      runId: approval.runId,
      payload: { approvalId },
    });
    this.log.info("run approved", { runId: approval.runId, actorUserId: userId });

    // Lock in the target stack chosen at the gate: the reviewer's explicit override wins, else the
    // stack the agent proposed, else whatever the run started with. Persisted before resume so the
    // seeded skeleton and every building role target the same, approved stack.
    const chosenStack =
      input.stack ?? stackFromPayload(approval.payload).stack ?? approval.run.stack;
    if (chosenStack && chosenStack !== approval.run.stack) {
      await this.repo.setStack(approval.runId, chosenStack);
    }

    const plan = planFromPayload(approval.payload);
    void this.resumeRun(approval.run, plan).catch((err) => {
      this.log.error("run resume crashed", { runId: approval.runId, err: String(err) });
    });
    return toApprovalDto({ ...decided, run: approval.run });
  }

  /** Resume an approved run from the gate: execute the plan's role steps (Planner already ran). */
  private async resumeRun(run: Run, plan: PlanStep[]): Promise<void> {
    const current = await this.repo.findById(run.id);
    if (!current || current.status !== RunStatus.APPROVED) return; // idempotent / cancelled
    try {
      await this.repo.setStatus(run.id, RunStatus.RUNNING);
      // Seed the approved stack's skeleton now (deferred from executeRun so a stack change at the
      // gate seeds the right project). Best-effort: a missing runtime is non-fatal.
      await this.seedWorkspace(current);
      // Align the plan's builders with the approved stack so a full-stack pick runs BACKEND and a
      // client-only pick doesn't leave the seeded server/ unbuilt.
      const stackPlan = reconcilePlanToStack(plan, current.stack);
      if (stackPlan.map((s) => s.roleType).join() !== plan.map((s) => s.roleType).join()) {
        this.log.info("reconciled plan to stack", {
          runId: run.id,
          stack: current.stack,
          roles: stackPlan.map((s) => s.roleType),
        });
      }
      await this.executePlan(current, stackPlan, 2);
    } catch (err) {
      this.log.error("run resume failed", { runId: run.id, err: String(err) });
      try {
        await this.finish(current, RunStatus.FAILED, {
          code: ErrorCode.INTERNAL,
          message: "Run failed.",
        });
      } catch {
        /* best effort */
      }
    }
  }

  async cancelRun(userId: string, runId: string): Promise<RunDto> {
    const run = await this.assertRunAccess(userId, runId);
    if (
      run.status !== RunStatus.PENDING &&
      run.status !== RunStatus.RUNNING &&
      run.status !== RunStatus.AWAITING_APPROVAL
    ) {
      throw new AppError(ErrorCode.CONFLICT, "Run is already finished.");
    }
    const cancelled = await this.repo.setStatus(run.id, RunStatus.CANCELLED, {
      finishedAt: new Date(),
    });
    await this.events.emit({
      type: EventType.RunFinished,
      actorType: ActorType.USER,
      actorId: userId,
      projectId: run.projectId,
      runId: run.id,
      payload: { runId: run.id, status: RunStatus.CANCELLED, totalCost: 0 },
    });
    this.log.info("run cancelled", { runId: run.id, actorUserId: userId });
    return toRunDto(cancelled);
  }

  /**
   * Self-healing preview loop: when a run's preview is in the `failed` phase, hand the captured
   * startup error + logs to the Fixer role (a coding step that edits the workspace), then relaunch
   * the preview. One attempt per call (the UI drives retries); capped at MAX_FIX_ATTEMPTS per run so
   * an unfixable error can't loop forever. Returns the freshly (re)started preview.
   */
  async repairPreview(userId: string, projectId: string, runId: string): Promise<PreviewInfo> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);
    const run = await this.repo.findById(runId);
    if (!run || run.projectId !== projectId) {
      throw new AppError(ErrorCode.NOT_FOUND, "Run not found.");
    }
    if (!this.mcpRuntime) {
      throw new AppError(ErrorCode.UPSTREAM_ERROR, "Preview runtime is not configured.");
    }

    const status = await this.mcpRuntime.getPreview(projectId, runId);
    if (!status) {
      throw new AppError(ErrorCode.UPSTREAM_ERROR, "The preview runtime is unavailable.");
    }
    if (status.status !== "running" || status.phase !== "failed") {
      throw new AppError(
        ErrorCode.CONFLICT,
        "There's no failed preview to repair. Launch the preview first.",
      );
    }

    const fix = await this.runFixerStep(run, status);
    if (fix === "capped") {
      throw new AppError(
        ErrorCode.CONFLICT,
        `Auto-fix already ran ${MAX_FIX_ATTEMPTS} times; this error likely needs a manual fix.`,
      );
    }
    if (fix === "failed") {
      throw new AppError(
        ErrorCode.UPSTREAM_ERROR,
        "The fixer couldn't apply a change. Check the logs and try again.",
      );
    }

    // Relaunch from scratch so the runner re-installs deps and re-reads the edited files.
    await this.mcpRuntime.stopPreview(projectId, runId);
    const restarted = await this.mcpRuntime.startPreview(projectId, runId, run.stack ?? undefined);
    if (!restarted) {
      throw new AppError(ErrorCode.UPSTREAM_ERROR, "The preview runtime is unavailable.");
    }
    if (restarted.status === "not_found") {
      throw new AppError(ErrorCode.NOT_FOUND, "This run has no workspace to preview.");
    }
    return restarted;
  }

  /**
   * Run one Fixer step for a failed preview: hand the captured error + logs to the Fixer role (a
   * coding step that edits the workspace). Returns "capped" if we've hit MAX_FIX_ATTEMPTS for this
   * run, "failed" if the fixer step itself errored, or "ok" on a successful patch. Shared by the
   * manual repair endpoint and the automatic build-and-verify gate so both honour the same cap.
   */
  private async runFixerStep(run: Run, status: PreviewInfo): Promise<"ok" | "failed" | "capped"> {
    const steps = await this.repo.listSteps(run.id);
    const priorFixes = steps.filter((s) => s.title.startsWith(FIX_STEP_TITLE)).length;
    if (priorFixes >= MAX_FIX_ATTEMPTS) return "capped";

    const attempt = priorFixes + 1;
    const sequence = (steps[steps.length - 1]?.sequence ?? 0) + 1;
    const errorLog = [status.error ?? "The dev server failed to start.", "", ...status.logs]
      .join("\n")
      .slice(0, FIX_LOG_CHARS);

    const outcome = await this.runRoleStep(run, {
      // Reuse the BACKEND enum for the persisted step (no schema migration); ai-engine runs the
      // dedicated Fixer prompt because agentInput carries task="repair".
      roleType: RoleType.BACKEND,
      sequence,
      title: `${FIX_STEP_TITLE} (attempt ${attempt})`,
      input: { task: "repair", previewError: status.error, previewLogs: status.logs },
      agentInput: {
        roleType: RoleType.BACKEND,
        requirement: run.requirement,
        title: "Fix startup errors",
        projectId: run.projectId,
        stack: run.stack ?? undefined,
        task: "repair",
        errorLog,
      },
    });
    return outcome.ok ? "ok" : "failed";
  }

  /**
   * Automatic build-and-heal gate (called at the end of a run, before COMPLETED). Boots the preview
   * and, if it fails to start, hands the error to the Fixer and relaunches — up to MAX_FIX_ATTEMPTS —
   * so a run only completes once the app actually runs (or repairs are exhausted). Entirely
   * best-effort: any problem here is logged, never fatal, so it can't turn a built run into a failure.
   */
  private async buildAndVerify(run: Run): Promise<void> {
    if (!this.mcpRuntime) return;
    if (!PREVIEWABLE_STACKS.has(run.stack ?? "auto")) return;

    try {
      let started = await this.mcpRuntime.startPreview(run.projectId, run.id, run.stack ?? undefined);
      for (let attempt = 0; attempt <= MAX_FIX_ATTEMPTS; attempt += 1) {
        if (!started || started.status === "not_found") return; // no workspace to verify
        const settled = await this.waitForPreview(run.projectId, run.id);
        if (!settled) return; // runtime unreachable or preview stopped

        // The app booted — now confirm it actually WORKS in a browser (a SPA can serve a blank page
        // then throw "Failed to fetch" once its JS runs). Only meaningful for UI stacks.
        let runtimeError: PreviewInfo | null = null;
        if (settled.phase === "running") {
          if (!UI_STACKS.has(run.stack ?? "auto")) {
            this.log.info("preview verified running", { runId: run.id, url: settled.url });
            return;
          }
          const verdict = await this.mcpRuntime.verifyPreview(run.projectId, run.id);
          if (!verdict || verdict.ok || !verdict.verified) {
            this.log.info("preview verified running", {
              runId: run.id,
              url: settled.url,
              runtimeChecked: verdict?.verified ?? false,
            });
            return;
          }
          // Booted but broken at runtime: reuse the Fixer, feeding it the browser errors.
          runtimeError = {
            ...settled,
            error: "The app loads but has runtime errors in the browser.",
            logs: verdict.errors,
          };
        }

        if (attempt >= MAX_FIX_ATTEMPTS) {
          this.log.warn("preview still failing after auto-heal attempts", { runId: run.id });
          return;
        }
        const failure = runtimeError ?? settled;
        this.log.info(runtimeError ? "preview has runtime errors; auto-healing" : "preview failed to start; auto-healing", {
          runId: run.id,
          attempt: attempt + 1,
          ...(runtimeError ? { errors: failure.logs } : {}),
        });
        const fix = await this.runFixerStep(run, failure);
        if (fix !== "ok") return; // capped or fixer errored — leave it for a manual fix
        await this.mcpRuntime.stopPreview(run.projectId, run.id);
        started = await this.mcpRuntime.startPreview(run.projectId, run.id, run.stack ?? undefined);
      }
    } catch (err) {
      this.log.warn("build-and-verify gate errored", { runId: run.id, err: String(err) });
    }
  }

  /** Poll a preview until it settles into running/failed (or the timeout elapses). */
  private async waitForPreview(projectId: string, runId: string): Promise<PreviewInfo | null> {
    const deadline = Date.now() + PREVIEW_SETTLE_TIMEOUT_MS;
    let last: PreviewInfo | null = null;
    while (Date.now() < deadline) {
      const status = await this.mcpRuntime!.getPreview(projectId, runId);
      if (!status || status.status === "stopped") return null;
      last = status;
      if (status.phase === "running" || status.phase === "failed") return status;
      await delay(PREVIEW_POLL_INTERVAL_MS);
    }
    return last;
  }

  /** Load a run and enforce the caller's membership in its project's org. */
  async assertRunAccess(userId: string, runId: string): Promise<Run> {
    const run = await this.repo.findById(runId);
    if (!run) throw new AppError(ErrorCode.NOT_FOUND, "Run not found.");
    await this.assertProjectRole(userId, run.projectId, MembershipRole.MEMBER);
    return run;
  }

  private async assertProjectRole(
    userId: string,
    projectId: string,
    minRole: MembershipRole,
  ): Promise<string> {
    const orgId = await this.repo.findProjectOrgId(projectId);
    if (!orgId) throw new AppError(ErrorCode.NOT_FOUND, "Project not found.");
    await assertRole(this.prisma, userId, orgId, minRole);
    return orgId;
  }
}

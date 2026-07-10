import { describe, expect, it } from "vitest";
import {
  type Approval,
  type ApprovalStatus,
  MessageRole,
  RoleType,
  RunStatus,
  StepStatus,
  type PrismaClient,
  type Run,
  type RunStep,
} from "@rudra/db";
import { EventType } from "@rudra/events";
import { createLogger, ErrorCode } from "@rudra/shared";
import type { AgentStepInput, AgentStepResult, AiEngineClient } from "../../lib/ai-engine.client.js";
import type {
  McpRuntimeClient,
  PreviewInfo,
  RuntimeVerifyResult,
} from "../../lib/mcp-runtime.client.js";
import type { EmitInput, EventsEmitter } from "../../lib/events.js";
import { RunsService } from "./runs.service.js";
import type { RunsRepository } from "./runs.repository.js";

const log = createLogger("test", "error");

interface LiveFrame {
  event: string;
  data: unknown;
}

type ApprovalWithRun = Approval & { run: Run };

class Fakes {
  runs = new Map<string, Run>();
  steps: RunStep[] = [];
  messages: { conversationId: string; role: MessageRole; content: string }[] = [];
  emitted: EmitInput[] = [];
  live: LiveFrame[] = [];
  approvals: ApprovalWithRun[] = [];
  private seq = 0;

  makeRun(overrides: Partial<Run> = {}): Run {
    const id = overrides.id ?? `run${(this.seq += 1)}`;
    const run = {
      id,
      projectId: "prj1",
      conversationId: null,
      requirement: "Do the thing",
      status: RunStatus.PENDING,
      startedAt: null,
      finishedAt: null,
      totalCost: { toString: () => "0" },
      createdById: "user1",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
      ...overrides,
    } as unknown as Run;
    this.runs.set(id, run);
    return run;
  }
}

function fakeRepo(f: Fakes): RunsRepository {
  let stepSeq = 0;
  const repo: Partial<RunsRepository> = {
    async findProjectOrgId() {
      return "org1";
    },
    async findById(runId) {
      return f.runs.get(runId) ?? null;
    },
    async conversationInProject() {
      return true;
    },
    async createRun(data) {
      return f.makeRun({ ...data, status: RunStatus.PENDING });
    },
    async setStatus(runId, status, times) {
      const run = f.runs.get(runId)!;
      const next = { ...run, status, ...times } as Run;
      f.runs.set(runId, next);
      return next;
    },
    async setStack(runId, stack) {
      const run = f.runs.get(runId)!;
      const next = { ...run, stack } as Run;
      f.runs.set(runId, next);
      return next;
    },
    async createStep(data) {
      const step = {
        id: `step${(stepSeq += 1)}`,
        runId: data.runId,
        roleType: data.roleType,
        sequence: data.sequence,
        title: data.title,
        status: data.status,
        promptId: null,
        input: data.input ?? null,
        output: null,
        reasoningSummary: null,
        cost: { toString: () => "0" },
        latencyMs: null,
        startedAt: data.startedAt ?? null,
        finishedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as unknown as RunStep;
      f.steps.push(step);
      return step;
    },
    async updateStep(stepId, data) {
      const idx = f.steps.findIndex((s) => s.id === stepId);
      const next = { ...f.steps[idx]!, ...data } as unknown as RunStep;
      f.steps[idx] = next;
      return next;
    },
    async listSteps(runId) {
      return f.steps.filter((s) => s.runId === runId);
    },
    async appendMessage(data) {
      f.messages.push({ conversationId: data.conversationId, role: data.role, content: data.content });
    },
    async createApproval(data) {
      const approval = {
        id: `appr${f.approvals.length + 1}`,
        runId: data.runId,
        status: "PENDING" as ApprovalStatus,
        kind: data.kind,
        payload: data.payload,
        reason: null,
        decidedById: null,
        requestedAt: new Date(),
        decidedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        run: f.runs.get(data.runId)!,
      } as unknown as ApprovalWithRun;
      f.approvals.push(approval);
      return approval;
    },
    async findApprovalById(id) {
      const found = f.approvals.find((a) => a.id === id);
      if (!found) return null;
      return { ...found, run: f.runs.get(found.runId)! } as ApprovalWithRun;
    },
    async listApprovalsByProject(projectId, status) {
      return f.approvals
        .filter((a) => f.runs.get(a.runId)?.projectId === projectId)
        .filter((a) => !status || a.status === status)
        .map((a) => ({ ...a, run: f.runs.get(a.runId)! }) as ApprovalWithRun);
    },
    async decideApproval(id, data) {
      const idx = f.approvals.findIndex((a) => a.id === id);
      const next = {
        ...f.approvals[idx]!,
        status: data.status,
        decidedById: data.decidedById,
        reason: data.reason ?? null,
        decidedAt: new Date(),
      } as ApprovalWithRun;
      f.approvals[idx] = next;
      return next;
    },
  };
  return repo as RunsRepository;
}

function fakeEvents(f: Fakes): EventsEmitter {
  return {
    async emit(input) {
      f.emitted.push(input);
    },
    async publishLive(_runId, event, data) {
      f.live.push({ event, data });
    },
  };
}

function stepResult(roleType: string, output: Record<string, unknown>): AgentStepResult {
  return {
    roleType,
    output,
    reasoningSummary: `${roleType} done`,
    promptKey: roleType === RoleType.PLANNER ? "planner.plan" : "role.generic",
    promptVersion: 1,
    provider: "mock",
    model: "mock",
    usage: { promptTokens: 1, completionTokens: 1 },
  };
}

interface EngineOpts {
  /** runStep returns null (unreachable) — always, or only for the named role. */
  failOn?: RoleType | "all";
  /** Plan the Planner returns when no roleFlow is supplied. */
  plan?: { roleType: string; title: string }[];
  /** Called on each step (e.g. to cancel mid-run). */
  onStep?: (input: AgentStepInput) => void;
}

const DEFAULT_PLAN = [
  { roleType: RoleType.ARCHITECT, title: "Design" },
  { roleType: RoleType.BACKEND, title: "Implement" },
];

function fakeAiEngine(opts: EngineOpts = {}): AiEngineClient {
  return {
    async models() {
      return { providers: ["mock"], default: "mock" };
    },
    async renderPrompt() {
      return { ok: false, kind: "upstream" };
    },
    async complete() {
      return null;
    },
    async runStep(input) {
      opts.onStep?.(input);
      if (opts.failOn === "all" || opts.failOn === input.roleType) return null;
      if (input.roleType === RoleType.PLANNER) {
        const plan = input.roleFlow
          ? input.roleFlow.map((rt) => ({ roleType: rt, title: `${rt} step` }))
          : (opts.plan ?? DEFAULT_PLAN);
        return stepResult(RoleType.PLANNER, { plan });
      }
      return stepResult(input.roleType, { content: `[mock] ${input.roleType}` });
    },
    async embed() {
      return null;
    },
    async syncGraph() {
      return null;
    },
    async graphSearch() {
      return null;
    },
    async graphCallers() {
      return null;
    },
    async graphCallees() {
      return null;
    },
    async graphImpact() {
      return null;
    },
    async graphOverview() {
      return null;
    },
    async listStacks() {
      return null;
    },
    async classifyStack() {
      return null;
    },
    async judge() {
      return null;
    },
  };
}

function setup(opts: EngineOpts = {}) {
  const f = new Fakes();
  const service = new RunsService(
    fakeRepo(f),
    {} as unknown as PrismaClient,
    fakeEvents(f),
    fakeAiEngine(opts),
    log,
  );
  return { f, service };
}

/** Setup with a membership-returning prisma so authorized calls (approvals) pass role checks. */
function setupWithAuth(opts: EngineOpts = {}) {
  const f = new Fakes();
  const prisma = {
    membership: { findUnique: async () => ({ role: "MEMBER" }) },
  } as unknown as PrismaClient;
  const service = new RunsService(fakeRepo(f), prisma, fakeEvents(f), fakeAiEngine(opts), log);
  return { f, service };
}

/** Let the fire-and-forget resume chain settle (all fakes resolve immediately). */
async function waitUntil(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 50 && !predicate(); i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

const emittedTypes = (f: Fakes): string[] => f.emitted.map((e) => e.type);
const stepRoles = (f: Fakes): RoleType[] => f.steps.map((s) => s.roleType);

describe("RunsService.executeRun (M14 orchestrator)", () => {
  it("runs PLANNER then the planned role steps to COMPLETED", async () => {
    const { f, service } = setup();
    const run = f.makeRun();
    await service.executeRun(run.id);

    expect(f.runs.get(run.id)!.status).toBe(RunStatus.COMPLETED);
    expect(stepRoles(f)).toEqual([RoleType.PLANNER, RoleType.ARCHITECT, RoleType.BACKEND]);
    expect(f.steps.every((s) => s.status === StepStatus.SUCCEEDED)).toBe(true);
    expect((f.steps[0]!.output as { plan: unknown[] }).plan).toHaveLength(2);
  });

  it("honors an explicit roleFlow override", async () => {
    const { f, service } = setup();
    const run = f.makeRun();
    await service.executeRun(run.id, [RoleType.QA, RoleType.SECURITY]);

    expect(stepRoles(f)).toEqual([RoleType.PLANNER, RoleType.QA, RoleType.SECURITY]);
  });

  it("drops unknown roles and PLANNER from the Planner's plan", async () => {
    const { f, service } = setup({
      plan: [
        { roleType: "BOGUS", title: "nope" },
        { roleType: RoleType.PLANNER, title: "loop" },
        { roleType: RoleType.DOCS, title: "docs" },
      ],
    });
    const run = f.makeRun();
    await service.executeRun(run.id);

    expect(stepRoles(f)).toEqual([RoleType.PLANNER, RoleType.DOCS]);
  });

  it("emits AgentStarted/AgentFinished per step then RunFinished, plus live tokens", async () => {
    const { f, service } = setup();
    const run = f.makeRun();
    await service.executeRun(run.id);

    expect(emittedTypes(f)).toEqual([
      EventType.AgentStarted,
      EventType.AgentFinished,
      EventType.AgentStarted,
      EventType.AgentFinished,
      EventType.AgentStarted,
      EventType.AgentFinished,
      EventType.RunFinished,
    ]);
    expect(f.live).toHaveLength(3);
    expect(f.live.every((frame) => frame.event === "token")).toBe(true);
  });

  it("threads prior step outputs as shared state", async () => {
    const seen: AgentStepInput[] = [];
    const { f, service } = setup({ onStep: (input) => seen.push(input) });
    const run = f.makeRun();
    await service.executeRun(run.id);

    const backend = seen.find((s) => s.roleType === RoleType.BACKEND)!;
    expect(backend.plan).toHaveLength(2);
    expect(backend.priorSteps?.map((p) => p.roleType)).toEqual([RoleType.ARCHITECT]);
  });

  it("appends USER + a summary ASSISTANT message when a conversation is linked", async () => {
    const { f, service } = setup();
    const run = f.makeRun({ conversationId: "cnv1" });
    await service.executeRun(run.id);

    expect(f.messages.map((m) => m.role)).toEqual([MessageRole.USER, MessageRole.ASSISTANT]);
    expect(f.messages[1]!.content).toContain("PLANNER → ARCHITECT → BACKEND");
  });

  it("fails the run when the Planner step is unreachable", async () => {
    const { f, service } = setup({ failOn: "all" });
    const run = f.makeRun();
    await service.executeRun(run.id);

    expect(f.runs.get(run.id)!.status).toBe(RunStatus.FAILED);
    expect(f.steps[0]!.status).toBe(StepStatus.FAILED);
    expect(emittedTypes(f)).toContain(EventType.RunFailed);
  });

  it("fails the run when a downstream role step is unreachable", async () => {
    const { f, service } = setup({ failOn: RoleType.BACKEND });
    const run = f.makeRun();
    await service.executeRun(run.id);

    expect(f.runs.get(run.id)!.status).toBe(RunStatus.FAILED);
    expect(stepRoles(f)).toEqual([RoleType.PLANNER, RoleType.ARCHITECT, RoleType.BACKEND]);
    expect(f.steps[2]!.status).toBe(StepStatus.FAILED);
  });

  it("is idempotent — a non-PENDING run is left untouched", async () => {
    const { f, service } = setup();
    const run = f.makeRun({ status: RunStatus.COMPLETED });
    await service.executeRun(run.id);

    expect(f.steps).toHaveLength(0);
    expect(f.emitted).toHaveLength(0);
  });

  it("stops (no COMPLETED overwrite) when cancelled mid-run", async () => {
    const f = new Fakes();
    const run = f.makeRun();
    // Cancel arrives while the Planner is 'thinking'.
    const engine = fakeAiEngine({
      onStep: (input) => {
        if (input.roleType === RoleType.PLANNER) {
          f.runs.set(run.id, { ...f.runs.get(run.id)!, status: RunStatus.CANCELLED } as Run);
        }
      },
    });
    const service = new RunsService(fakeRepo(f), {} as unknown as PrismaClient, fakeEvents(f), engine, log);
    await service.executeRun(run.id);

    expect(f.runs.get(run.id)!.status).toBe(RunStatus.CANCELLED);
    expect(stepRoles(f)).toEqual([RoleType.PLANNER]); // loop stopped before role steps
  });
});

describe("RunsService approval gate (M24)", () => {
  it("pauses at AWAITING_APPROVAL after planning when requireApproval is set", async () => {
    const { f, service } = setup();
    const run = f.makeRun();
    await service.executeRun(run.id, undefined, true);

    expect(f.runs.get(run.id)!.status).toBe(RunStatus.AWAITING_APPROVAL);
    expect(stepRoles(f)).toEqual([RoleType.PLANNER]); // no building role ran
    expect(f.approvals).toHaveLength(1);
    expect(f.approvals[0]!.status).toBe("PENDING");
    expect((f.approvals[0]!.payload as { plan: unknown[] }).plan).toHaveLength(2);
    expect(emittedTypes(f)).toContain(EventType.ApprovalRequired);
    expect(emittedTypes(f)).not.toContain(EventType.RunFinished);
  });

  it("approving resumes execution to COMPLETED", async () => {
    const { f, service } = setupWithAuth();
    const run = f.makeRun();
    await service.executeRun(run.id, undefined, true);

    const dto = await service.decideApproval("user1", f.approvals[0]!.id, { decision: "APPROVED" });
    expect(dto.status).toBe("APPROVED");
    expect(emittedTypes(f)).toContain(EventType.HumanApproved);

    await waitUntil(() => f.runs.get(run.id)!.status === RunStatus.COMPLETED);
    expect(f.runs.get(run.id)!.status).toBe(RunStatus.COMPLETED);
    expect(stepRoles(f)).toEqual([RoleType.PLANNER, RoleType.ARCHITECT, RoleType.BACKEND]);
  });

  it("rejecting marks the run REJECTED and runs no building steps", async () => {
    const { f, service } = setupWithAuth();
    const run = f.makeRun();
    await service.executeRun(run.id, undefined, true);

    const dto = await service.decideApproval("user1", f.approvals[0]!.id, {
      decision: "REJECTED",
      reason: "Plan too broad",
    });

    expect(dto.status).toBe("REJECTED");
    expect(dto.reason).toBe("Plan too broad");
    expect(f.runs.get(run.id)!.status).toBe(RunStatus.REJECTED);
    expect(stepRoles(f)).toEqual([RoleType.PLANNER]);
    expect(emittedTypes(f)).toContain(EventType.HumanRejected);
  });

  it("rejects a second decision on an already-decided approval (CONFLICT)", async () => {
    const { f, service } = setupWithAuth();
    const run = f.makeRun();
    await service.executeRun(run.id, undefined, true);
    await service.decideApproval("user1", f.approvals[0]!.id, { decision: "REJECTED" });

    await expect(
      service.decideApproval("user1", f.approvals[0]!.id, { decision: "APPROVED" }),
    ).rejects.toMatchObject({ code: ErrorCode.CONFLICT });
  });

  it("404s an unknown approval", async () => {
    const { service } = setupWithAuth();
    await expect(
      service.decideApproval("user1", "missing", { decision: "APPROVED" }),
    ).rejects.toMatchObject({ code: ErrorCode.NOT_FOUND });
  });

  it("lists a project's pending approvals for a reviewer", async () => {
    const { f, service } = setupWithAuth();
    const run = f.makeRun();
    await service.executeRun(run.id, undefined, true);

    const pending = await service.listApprovals("user1", "prj1", "PENDING");
    expect(pending).toHaveLength(1);
    expect(pending[0]!.runId).toBe(run.id);
    expect(pending[0]!.plan).toHaveLength(2);
    expect(pending[0]!.requirement).toBe("Do the thing");
  });
});

function runningPreview(): PreviewInfo {
  return {
    projectId: "prj1",
    runId: "run1",
    status: "running",
    phase: "running",
    url: "http://127.0.0.1:5100",
    port: 5100,
    kind: "app",
    fileCount: 5,
    services: [],
    logs: [],
    error: null,
    startedAt: new Date().toISOString(),
  };
}

/** Fake runtime whose preview always boots; `verdicts` is the sequence returned by verifyPreview. */
function fakeRuntime(verdicts: RuntimeVerifyResult[]): { runtime: McpRuntimeClient; fixerCalls: () => number } {
  let i = 0;
  const runtime: McpRuntimeClient = {
    async seedWorkspace() {
      return { seeded: true, fileCount: 5 };
    },
    async startPreview() {
      return runningPreview();
    },
    async getPreview() {
      return runningPreview();
    },
    async stopPreview() {
      return { stopped: true };
    },
    async downloadArchive() {
      return null;
    },
    async pushToGitHub() {
      return null;
    },
    async verifyPreview() {
      return verdicts[Math.min(i++, verdicts.length - 1)] ?? { ok: true, errors: [], verified: true };
    },
  };
  return { runtime, fixerCalls: () => i };
}

describe("RunsService runtime verification", () => {
  it("runs the Fixer when the preview boots but has browser runtime errors, then completes", async () => {
    const f = new Fakes();
    const { runtime } = fakeRuntime([
      { ok: false, errors: ["Request failed: GET https://api/x (net::ERR)"], verified: true },
      { ok: true, errors: [], verified: true },
    ]);
    const service = new RunsService(
      fakeRepo(f),
      {} as unknown as PrismaClient,
      fakeEvents(f),
      fakeAiEngine(),
      log,
      "mock",
      runtime,
    );
    const run = f.makeRun({ stack: "react_vite" });
    await service.executeRun(run.id);

    expect(f.runs.get(run.id)!.status).toBe(RunStatus.COMPLETED);
    // A Fixer repair step ran in response to the runtime error.
    expect(f.steps.some((s) => s.title.startsWith("Repair startup failure"))).toBe(true);
  });

  it("does not run the Fixer when the preview verifies clean", async () => {
    const f = new Fakes();
    const { runtime } = fakeRuntime([{ ok: true, errors: [], verified: true }]);
    const service = new RunsService(
      fakeRepo(f),
      {} as unknown as PrismaClient,
      fakeEvents(f),
      fakeAiEngine(),
      log,
      "mock",
      runtime,
    );
    const run = f.makeRun({ stack: "react_vite" });
    await service.executeRun(run.id);

    expect(f.runs.get(run.id)!.status).toBe(RunStatus.COMPLETED);
    expect(f.steps.some((s) => s.title.startsWith("Repair startup failure"))).toBe(false);
  });
});

describe("RunsService stack↔plan coherence", () => {
  it("adds BACKEND for a full-stack stack so the seeded server/ is actually built", async () => {
    const { f, service } = setupWithAuth(); // default plan = [ARCHITECT, BACKEND]
    const run = f.makeRun({ stack: "react_express" });
    await service.executeRun(run.id, undefined, true);

    // The gate's snapshot already reflects the proposed (here, the run's) stack.
    expect((f.approvals[0]!.payload as { plan: { roleType: RoleType }[] }).plan.map((s) => s.roleType))
      .toEqual([RoleType.ARCHITECT, RoleType.BACKEND, RoleType.FRONTEND]);

    await service.decideApproval("user1", f.approvals[0]!.id, { decision: "APPROVED" });
    await waitUntil(() => f.runs.get(run.id)!.status === RunStatus.COMPLETED);
    expect(stepRoles(f)).toEqual([
      RoleType.PLANNER,
      RoleType.ARCHITECT,
      RoleType.BACKEND,
      RoleType.FRONTEND,
    ]);
  });

  it("drops BACKEND for a client-only stack (no dead server work)", async () => {
    const { f, service } = setupWithAuth({
      plan: [
        { roleType: RoleType.ARCHITECT, title: "Design" },
        { roleType: RoleType.BACKEND, title: "Implement" },
      ],
    });
    const run = f.makeRun({ stack: "react_vite" });
    await service.executeRun(run.id, undefined, true);
    await service.decideApproval("user1", f.approvals[0]!.id, { decision: "APPROVED" });
    await waitUntil(() => f.runs.get(run.id)!.status === RunStatus.COMPLETED);

    expect(stepRoles(f)).toEqual([RoleType.PLANNER, RoleType.ARCHITECT, RoleType.FRONTEND]);
  });

  it("reconciles to the stack the reviewer overrides to at the gate", async () => {
    const { f, service } = setupWithAuth();
    const run = f.makeRun({ stack: "react_vite" });
    await service.executeRun(run.id, undefined, true);
    // Reviewer switches to a full-stack target.
    await service.decideApproval("user1", f.approvals[0]!.id, {
      decision: "APPROVED",
      stack: "react_express",
    });
    await waitUntil(() => f.runs.get(run.id)!.status === RunStatus.COMPLETED);

    expect(stepRoles(f)).toEqual([
      RoleType.PLANNER,
      RoleType.ARCHITECT,
      RoleType.BACKEND,
      RoleType.FRONTEND,
    ]);
  });
});

describe("RunsService.startRun", () => {
  it("creates the run, emits RunStarted, and returns a 202-shaped result", async () => {
    const f = new Fakes();
    const prisma = {
      membership: { findUnique: async () => ({ role: "OWNER" }) },
    } as unknown as PrismaClient;
    // Planner unreachable so the floating executor fails fast and doesn't interfere with assertions.
    const service = new RunsService(fakeRepo(f), prisma, fakeEvents(f), fakeAiEngine({ failOn: "all" }), log);

    const result = await service.startRun("user1", "prj1", { requirement: "Ship it" });

    expect(result.run.status).toBe(RunStatus.PENDING);
    expect(result.streamUrl).toBe(`/api/v1/runs/${result.run.id}/stream`);
    expect(emittedTypes(f)).toContain(EventType.RunStarted);
  });
});

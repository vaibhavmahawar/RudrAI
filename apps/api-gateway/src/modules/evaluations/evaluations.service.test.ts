import { describe, expect, it } from "vitest";
import {
  type EvalResult,
  type EvalSuite,
  type PrismaClient,
  type Run,
  RoleType,
  type RunStep,
  RunStatus,
  StepStatus,
} from "@rudra/db";
import { EventType } from "@rudra/events";
import { createLogger, ErrorCode } from "@rudra/shared";
import type { AiEngineClient, JudgeInput, JudgeResult } from "../../lib/ai-engine.client.js";
import type { EmitInput, EventsEmitter } from "../../lib/events.js";
import { EvaluationsService } from "./evaluations.service.js";
import { createSuiteSchema } from "./evaluations.schema.js";
import type { EvaluationsRepository, RunWithSteps } from "./evaluations.repository.js";

const log = createLogger("test", "error");

class Fakes {
  suites: EvalSuite[] = [];
  results: EvalResult[] = [];
  runs = new Map<string, RunWithSteps>();
  emitted: EmitInput[] = [];
  private seq = 0;

  makeRun(overrides: Partial<Run> = {}, steps: RunStep[] = []): RunWithSteps {
    const id = overrides.id ?? `run${(this.seq += 1)}`;
    const run = {
      id,
      projectId: "prj1",
      conversationId: null,
      requirement: "Build a notifier",
      status: RunStatus.COMPLETED,
      startedAt: null,
      finishedAt: null,
      totalCost: { toString: () => "0" },
      createdById: "user1",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
      steps,
      ...overrides,
    } as unknown as RunWithSteps;
    this.runs.set(id, run);
    return run;
  }
}

function makeStep(roleType: RoleType, output: Record<string, unknown>): RunStep {
  return {
    id: `s-${roleType}`,
    roleType,
    sequence: 1,
    title: `${roleType} step`,
    status: StepStatus.SUCCEEDED,
    output,
  } as unknown as RunStep;
}

function fakeRepo(f: Fakes): EvaluationsRepository {
  let suiteSeq = 0;
  let resultSeq = 0;
  const repo: Partial<EvaluationsRepository> = {
    async findProjectOrgId() {
      return "org1";
    },
    async createSuite(data) {
      const suite = {
        id: `suite${(suiteSeq += 1)}`,
        projectId: data.projectId,
        name: data.name,
        description: data.description ?? null,
        criteria: data.criteria,
        passThreshold: data.passThreshold,
        createdById: data.createdById,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      } as unknown as EvalSuite;
      f.suites.push(suite);
      return suite;
    },
    async listSuitesByProject(projectId) {
      return f.suites.filter((s) => s.projectId === projectId);
    },
    async findSuiteById(id) {
      return f.suites.find((s) => s.id === id) ?? null;
    },
    async updateSuite(id, data) {
      const idx = f.suites.findIndex((s) => s.id === id);
      const next = { ...f.suites[idx]!, ...data, updatedAt: new Date() } as unknown as EvalSuite;
      f.suites[idx] = next;
      return next;
    },
    async findRunWithSteps(runId) {
      return f.runs.get(runId) ?? null;
    },
    async createResult(data) {
      const result = {
        id: `res${(resultSeq += 1)}`,
        suiteId: data.suiteId,
        runId: data.runId,
        overallScore: data.overallScore,
        passed: data.passed,
        verdict: data.verdict,
        scores: data.scores,
        summary: data.summary ?? null,
        provider: data.provider ?? null,
        model: data.model ?? null,
        createdById: data.createdById,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as unknown as EvalResult;
      f.results.push(result);
      return result;
    },
    async listResultsByRun(runId) {
      return f.results
        .filter((r) => r.runId === runId)
        .map((r) => ({ ...r, suite: f.suites.find((s) => s.id === r.suiteId)! }));
    },
    async listResultsByProject() {
      return f.results.map((r) => ({ ...r, suite: f.suites.find((s) => s.id === r.suiteId)! }));
    },
  };
  return repo as EvaluationsRepository;
}

function fakeEvents(f: Fakes): EventsEmitter {
  return {
    async emit(input) {
      f.emitted.push(input);
    },
    async publishLive() {
      /* no-op */
    },
  };
}

/** A judge that returns fixed scores, or null (unreachable), or an empty (UNSCORED) result. */
function fakeAiEngine(judgeResult: JudgeResult | null): AiEngineClient {
  const client: Partial<AiEngineClient> = {
    async judge(_input: JudgeInput) {
      return judgeResult;
    },
  };
  return client as AiEngineClient;
}

const prisma = {
  membership: { findUnique: async () => ({ role: "MEMBER" }) },
} as unknown as PrismaClient;

function setup(judgeResult: JudgeResult | null = null) {
  const f = new Fakes();
  const service = new EvaluationsService(
    fakeRepo(f),
    prisma,
    fakeEvents(f),
    fakeAiEngine(judgeResult),
    log,
  );
  return { f, service };
}

const CRITERIA = [
  { key: "correctness", description: "meets req", weight: 3 },
  { key: "clarity", description: "clear", weight: 1 },
];

function scored(scores: { key: string; score: number | null }[]): JudgeResult {
  return {
    scores: scores.map((s) => ({ key: s.key, score: s.score, rationale: "because" })),
    summary: "overall ok",
    promptKey: "judge.evaluate",
    promptVersion: 1,
    provider: "mock",
    model: "mock",
    usage: { promptTokens: 1, completionTokens: 1 },
  };
}

async function seedSuite(f: Fakes, service: EvaluationsService) {
  const input = createSuiteSchema.parse({ name: "Baseline", criteria: CRITERIA, passThreshold: 3 });
  return service.createSuite("user1", "prj1", input);
}

describe("EvaluationsService suites", () => {
  it("creates and lists a suite with parsed criteria", async () => {
    const { f, service } = setup();
    const suite = await seedSuite(f, service);
    expect(suite.criteria).toHaveLength(2);
    expect(suite.passThreshold).toBe(3);

    const list = await service.listSuites("user1", "prj1");
    expect(list).toHaveLength(1);
    expect(list[0]!.name).toBe("Baseline");
  });
});

describe("EvaluationsService.evaluateRun", () => {
  it("computes a weighted PASS and emits StepEvaluated", async () => {
    const { f, service } = setup(scored([{ key: "correctness", score: 4 }, { key: "clarity", score: 2 }]));
    const suite = await seedSuite(f, service);
    const run = f.makeRun({}, [makeStep(RoleType.BACKEND, { content: "did the work" })]);

    const result = await service.evaluateRun("user1", run.id, { suiteId: suite.id });
    // (4*3 + 2*1) / 4 = 3.5 >= 3 -> PASS
    expect(result.overallScore).toBe(3.5);
    expect(result.passed).toBe(true);
    expect(result.verdict).toBe("PASS");
    expect(result.suiteName).toBe("Baseline");
    expect(f.emitted.map((e) => e.type)).toContain(EventType.StepEvaluated);
  });

  it("marks FAIL below the threshold", async () => {
    const { f, service } = setup(scored([{ key: "correctness", score: 1 }, { key: "clarity", score: 5 }]));
    const suite = await seedSuite(f, service);
    const run = f.makeRun({}, [makeStep(RoleType.BACKEND, { content: "weak" })]);

    const result = await service.evaluateRun("user1", run.id, { suiteId: suite.id });
    // (1*3 + 5*1) / 4 = 2 < 3 -> FAIL
    expect(result.overallScore).toBe(2);
    expect(result.verdict).toBe("FAIL");
  });

  it("yields UNSCORED when the judge returns no scores", async () => {
    const { f, service } = setup(scored([{ key: "correctness", score: null }, { key: "clarity", score: null }]));
    const suite = await seedSuite(f, service);
    const run = f.makeRun({}, [makeStep(RoleType.BACKEND, { content: "x" })]);

    const result = await service.evaluateRun("user1", run.id, { suiteId: suite.id });
    expect(result.overallScore).toBeNull();
    expect(result.passed).toBeNull();
    expect(result.verdict).toBe("UNSCORED");
  });

  it("502s when the judge is unreachable", async () => {
    const { f, service } = setup(null);
    const suite = await seedSuite(f, service);
    const run = f.makeRun({}, [makeStep(RoleType.BACKEND, { content: "x" })]);

    await expect(
      service.evaluateRun("user1", run.id, { suiteId: suite.id }),
    ).rejects.toMatchObject({ code: ErrorCode.UPSTREAM_ERROR });
  });

  it("409s a non-completed run", async () => {
    const { f, service } = setup(scored([{ key: "correctness", score: 4 }]));
    const suite = await seedSuite(f, service);
    const run = f.makeRun({ status: RunStatus.RUNNING }, []);

    await expect(
      service.evaluateRun("user1", run.id, { suiteId: suite.id }),
    ).rejects.toMatchObject({ code: ErrorCode.CONFLICT });
  });

  it("404s an unknown run and a foreign suite", async () => {
    const { f, service } = setup(scored([{ key: "correctness", score: 4 }]));
    const suite = await seedSuite(f, service);
    await expect(
      service.evaluateRun("user1", "missing", { suiteId: suite.id }),
    ).rejects.toMatchObject({ code: ErrorCode.NOT_FOUND });

    const otherRun = f.makeRun({ id: "run-other", projectId: "prj2" }, []);
    await expect(
      service.evaluateRun("user1", otherRun.id, { suiteId: suite.id }),
    ).rejects.toMatchObject({ code: ErrorCode.NOT_FOUND });
  });

  it("lists a run's and a project's results with the suite name", async () => {
    const { f, service } = setup(scored([{ key: "correctness", score: 4 }, { key: "clarity", score: 4 }]));
    const suite = await seedSuite(f, service);
    const run = f.makeRun({}, [makeStep(RoleType.BACKEND, { content: "ok" })]);
    await service.evaluateRun("user1", run.id, { suiteId: suite.id });

    const byRun = await service.listRunEvaluations("user1", run.id);
    expect(byRun).toHaveLength(1);
    expect(byRun[0]!.suiteName).toBe("Baseline");

    const byProject = await service.listProjectEvaluations("user1", "prj1");
    expect(byProject).toHaveLength(1);
  });
});

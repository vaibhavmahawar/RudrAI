import {
  ActorType,
  type EvalResult,
  type EvalSuite,
  MembershipRole,
  type PrismaClient,
  type RunStep,
  RunStatus,
} from "@rudra/db";
import { EventType } from "@rudra/events";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import type { AiEngineClient, JudgeScore } from "../../lib/ai-engine.client.js";
import type { EventsEmitter } from "../../lib/events.js";
import type { EvalResultWithSuite, EvaluationsRepository } from "./evaluations.repository.js";
import type {
  CreateSuiteParsed,
  EvaluateRunRequest,
  UpdateSuiteParsed,
} from "./evaluations.schema.js";

export interface CriterionDto {
  key: string;
  description: string;
  weight: number;
}

export interface EvalSuiteDto {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  criteria: CriterionDto[];
  passThreshold: number;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

export interface EvalScoreDto {
  key: string;
  score: number | null;
  rationale: string;
}

export interface EvalResultDto {
  id: string;
  suiteId: string;
  suiteName: string;
  runId: string;
  overallScore: number | null;
  passed: boolean | null;
  verdict: string;
  scores: EvalScoreDto[];
  summary: string | null;
  provider: string | null;
  model: string | null;
  createdById: string;
  createdAt: string;
}

/** Cap on the project-wide results feed (matches the events feed default). */
const RESULTS_LIMIT = 50;
/** Per-step transcript slice + overall cap so a long run can't blow the judge's context. */
const STEP_CHARS = 2000;
const TRANSCRIPT_CHARS = 16000;

/** Coerce a stored `criteria` json into typed criteria, dropping malformed entries. */
function criteriaFromJson(json: unknown): CriterionDto[] {
  if (!Array.isArray(json)) return [];
  const out: CriterionDto[] = [];
  for (const c of json) {
    if (!c || typeof c !== "object") continue;
    const key = String((c as { key?: unknown }).key ?? "");
    if (!key) continue;
    const weightRaw = (c as { weight?: unknown }).weight;
    out.push({
      key,
      description: String((c as { description?: unknown }).description ?? ""),
      weight: typeof weightRaw === "number" && weightRaw > 0 ? weightRaw : 1,
    });
  }
  return out;
}

function scoresFromJson(json: unknown): EvalScoreDto[] {
  if (!Array.isArray(json)) return [];
  const out: EvalScoreDto[] = [];
  for (const s of json) {
    if (!s || typeof s !== "object") continue;
    const key = String((s as { key?: unknown }).key ?? "");
    if (!key) continue;
    const scoreRaw = (s as { score?: unknown }).score;
    out.push({
      key,
      score: typeof scoreRaw === "number" ? scoreRaw : null,
      rationale: String((s as { rationale?: unknown }).rationale ?? ""),
    });
  }
  return out;
}

function suiteToDto(s: EvalSuite): EvalSuiteDto {
  return {
    id: s.id,
    projectId: s.projectId,
    name: s.name,
    description: s.description,
    criteria: criteriaFromJson(s.criteria),
    passThreshold: s.passThreshold,
    createdById: s.createdById,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

function resultToDto(r: EvalResult, suiteName: string): EvalResultDto {
  return {
    id: r.id,
    suiteId: r.suiteId,
    suiteName,
    runId: r.runId,
    overallScore: r.overallScore,
    passed: r.passed,
    verdict: r.verdict,
    scores: scoresFromJson(r.scores),
    summary: r.summary,
    provider: r.provider,
    model: r.model,
    createdById: r.createdById,
    createdAt: r.createdAt.toISOString(),
  };
}

/** Render the run's step outputs as an untrusted transcript for the judge (Level 8 §8). */
function buildTranscript(steps: RunStep[]): string {
  const parts: string[] = [];
  for (const s of steps) {
    const out = s.output as { content?: unknown } | null;
    const body =
      out && typeof out.content === "string"
        ? out.content
        : out
          ? JSON.stringify(out)
          : "(no output)";
    parts.push(`### ${s.roleType} — ${s.title}\n${body.slice(0, STEP_CHARS)}`);
  }
  return parts.join("\n\n").slice(0, TRANSCRIPT_CHARS);
}

/** Weighted mean of the scored criteria (0–5) + PASS/FAIL vs threshold; UNSCORED if nothing scored. */
function scoreOverall(
  criteria: CriterionDto[],
  judged: JudgeScore[],
  passThreshold: number,
): { overallScore: number | null; passed: boolean | null; verdict: string } {
  const byKey = new Map(judged.map((s) => [s.key, s.score]));
  let weighted = 0;
  let totalWeight = 0;
  let scored = 0;
  for (const c of criteria) {
    const sc = byKey.get(c.key);
    if (sc === null || sc === undefined) continue;
    weighted += sc * c.weight;
    totalWeight += c.weight;
    scored += 1;
  }
  if (scored === 0 || totalWeight === 0) {
    return { overallScore: null, passed: null, verdict: "UNSCORED" };
  }
  const overall = Number((weighted / totalWeight).toFixed(2));
  const passed = overall >= passThreshold;
  return { overallScore: overall, passed, verdict: passed ? "PASS" : "FAIL" };
}

export class EvaluationsService {
  constructor(
    private readonly repo: EvaluationsRepository,
    private readonly prisma: PrismaClient,
    private readonly events: EventsEmitter,
    private readonly aiEngine: AiEngineClient,
    private readonly log: Logger,
    /** Judge model; `mock` keeps the stack offline (evaluations are deterministically UNSCORED). */
    private readonly model = "mock",
  ) {}

  async createSuite(
    userId: string,
    projectId: string,
    input: CreateSuiteParsed,
  ): Promise<EvalSuiteDto> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);
    const suite = await this.repo.createSuite({
      projectId,
      name: input.name,
      description: input.description ?? null,
      criteria: input.criteria,
      passThreshold: input.passThreshold,
      createdById: userId,
    });
    this.log.info("eval suite created", { suiteId: suite.id, projectId, actorUserId: userId });
    return suiteToDto(suite);
  }

  async listSuites(userId: string, projectId: string): Promise<EvalSuiteDto[]> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);
    const suites = await this.repo.listSuitesByProject(projectId);
    return suites.map(suiteToDto);
  }

  async getSuite(userId: string, suiteId: string): Promise<EvalSuiteDto> {
    const suite = await this.repo.findSuiteById(suiteId);
    if (!suite) throw new AppError(ErrorCode.NOT_FOUND, "Eval suite not found.");
    await this.assertProjectRole(userId, suite.projectId, MembershipRole.MEMBER);
    return suiteToDto(suite);
  }

  async updateSuite(
    userId: string,
    suiteId: string,
    input: UpdateSuiteParsed,
  ): Promise<EvalSuiteDto> {
    const suite = await this.repo.findSuiteById(suiteId);
    if (!suite) throw new AppError(ErrorCode.NOT_FOUND, "Eval suite not found.");
    await this.assertProjectRole(userId, suite.projectId, MembershipRole.MEMBER);
    const updated = await this.repo.updateSuite(suiteId, {
      name: input.name,
      description: input.description,
      criteria: input.criteria,
      passThreshold: input.passThreshold,
    });
    return suiteToDto(updated);
  }

  /** Score a completed run against a suite via the judge, then persist + emit StepEvaluated. */
  async evaluateRun(
    userId: string,
    runId: string,
    input: EvaluateRunRequest,
  ): Promise<EvalResultDto> {
    const run = await this.repo.findRunWithSteps(runId);
    if (!run) throw new AppError(ErrorCode.NOT_FOUND, "Run not found.");
    await this.assertProjectRole(userId, run.projectId, MembershipRole.MEMBER);

    const suite = await this.repo.findSuiteById(input.suiteId);
    if (!suite || suite.projectId !== run.projectId) {
      throw new AppError(ErrorCode.NOT_FOUND, "Eval suite not found in this project.");
    }
    if (run.status !== RunStatus.COMPLETED) {
      throw new AppError(ErrorCode.CONFLICT, "Only completed runs can be evaluated.");
    }

    const criteria = criteriaFromJson(suite.criteria);
    const judged = await this.aiEngine.judge({
      model: this.model,
      requirement: run.requirement,
      transcript: buildTranscript(run.steps),
      criteria: criteria.map((c) => ({ key: c.key, description: c.description })),
    });
    if (!judged) throw new AppError(ErrorCode.UPSTREAM_ERROR, "The AI engine is unavailable.");

    const { overallScore, passed, verdict } = scoreOverall(
      criteria,
      judged.scores,
      suite.passThreshold,
    );
    const result = await this.repo.createResult({
      suiteId: suite.id,
      runId: run.id,
      overallScore,
      passed,
      verdict,
      scores: judged.scores,
      summary: judged.summary || null,
      provider: judged.provider,
      model: judged.model,
      createdById: userId,
    });
    await this.events.emit({
      type: EventType.StepEvaluated,
      actorType: ActorType.USER,
      actorId: userId,
      projectId: run.projectId,
      runId: run.id,
      payload: { suiteId: suite.id, resultId: result.id, verdict, overallScore },
    });
    this.log.info("run evaluated", { runId: run.id, suiteId: suite.id, verdict, actorUserId: userId });
    return resultToDto(result, suite.name);
  }

  async listRunEvaluations(userId: string, runId: string): Promise<EvalResultDto[]> {
    const run = await this.repo.findRunWithSteps(runId);
    if (!run) throw new AppError(ErrorCode.NOT_FOUND, "Run not found.");
    await this.assertProjectRole(userId, run.projectId, MembershipRole.MEMBER);
    const rows = await this.repo.listResultsByRun(runId);
    return rows.map((r) => resultToDto(r, r.suite.name));
  }

  async listProjectEvaluations(userId: string, projectId: string): Promise<EvalResultDto[]> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);
    const rows: EvalResultWithSuite[] = await this.repo.listResultsByProject(
      projectId,
      RESULTS_LIMIT,
    );
    return rows.map((r) => resultToDto(r, r.suite.name));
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

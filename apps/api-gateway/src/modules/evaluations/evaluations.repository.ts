import {
  type EvalResult,
  type EvalSuite,
  type Prisma,
  type PrismaClient,
  type Run,
  type RunStep,
} from "@rudra/db";

export type EvalResultWithSuite = EvalResult & { suite: EvalSuite };
export type RunWithSteps = Run & { steps: RunStep[] };

export interface CreateSuiteData {
  projectId: string;
  name: string;
  description?: string | null;
  criteria: unknown;
  passThreshold: number;
  createdById: string;
}

export interface UpdateSuiteData {
  name?: string;
  description?: string | null;
  criteria?: unknown;
  passThreshold?: number;
}

export interface CreateResultData {
  suiteId: string;
  runId: string;
  overallScore: number | null;
  passed: boolean | null;
  verdict: string;
  scores: unknown;
  summary?: string | null;
  provider?: string | null;
  model?: string | null;
  createdById: string;
}

/** Data access for eval suites (rubrics) + eval results (judge runs). */
export class EvaluationsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findProjectOrgId(projectId: string): Promise<string | null> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { orgId: true },
    });
    return project?.orgId ?? null;
  }

  createSuite(data: CreateSuiteData): Promise<EvalSuite> {
    return this.prisma.evalSuite.create({
      data: {
        projectId: data.projectId,
        name: data.name,
        description: data.description ?? null,
        criteria: data.criteria as Prisma.InputJsonValue,
        passThreshold: data.passThreshold,
        createdById: data.createdById,
      },
    });
  }

  listSuitesByProject(projectId: string): Promise<EvalSuite[]> {
    return this.prisma.evalSuite.findMany({
      where: { projectId, deletedAt: null },
      orderBy: { createdAt: "desc" },
    });
  }

  findSuiteById(id: string): Promise<EvalSuite | null> {
    return this.prisma.evalSuite.findFirst({ where: { id, deletedAt: null } });
  }

  updateSuite(id: string, data: UpdateSuiteData): Promise<EvalSuite> {
    return this.prisma.evalSuite.update({
      where: { id },
      data: {
        name: data.name,
        description: data.description === undefined ? undefined : data.description,
        criteria: data.criteria === undefined ? undefined : (data.criteria as Prisma.InputJsonValue),
        passThreshold: data.passThreshold,
      },
    });
  }

  findRunWithSteps(runId: string): Promise<RunWithSteps | null> {
    return this.prisma.run.findUnique({
      where: { id: runId },
      include: { steps: { orderBy: { sequence: "asc" } } },
    });
  }

  createResult(data: CreateResultData): Promise<EvalResult> {
    return this.prisma.evalResult.create({
      data: {
        suiteId: data.suiteId,
        runId: data.runId,
        overallScore: data.overallScore,
        passed: data.passed,
        verdict: data.verdict,
        scores: data.scores as Prisma.InputJsonValue,
        summary: data.summary ?? null,
        provider: data.provider ?? null,
        model: data.model ?? null,
        createdById: data.createdById,
      },
    });
  }

  listResultsByRun(runId: string): Promise<EvalResultWithSuite[]> {
    return this.prisma.evalResult.findMany({
      where: { runId },
      include: { suite: true },
      orderBy: { createdAt: "desc" },
    });
  }

  listResultsByProject(projectId: string, limit: number): Promise<EvalResultWithSuite[]> {
    return this.prisma.evalResult.findMany({
      where: { run: { projectId } },
      include: { suite: true },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  }
}

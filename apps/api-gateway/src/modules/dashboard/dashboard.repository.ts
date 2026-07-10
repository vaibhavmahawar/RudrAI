import type { PrismaClient, RoleType, RunStatus, StepStatus, ToolCallStatus } from "@rudra/db";

export interface StatusCount<S extends string> {
  status: S;
  count: number;
}

export interface RoleTotal {
  roleType: RoleType;
  steps: number;
  cost: number;
  avgLatencyMs: number | null;
}

export interface RoleStatusCount {
  roleType: RoleType;
  status: StepStatus;
  count: number;
}

export interface ToolStatusCount {
  toolName: string;
  status: ToolCallStatus;
  count: number;
}

/**
 * Read-only aggregates for the project Dashboard (M27). All queries are keyed by `projectId`
 * (indexed) and use Prisma `groupBy`/`aggregate` so no per-row data is loaded. `Decimal` sums are
 * coerced to plain numbers here so the service/DTO never touches Prisma's Decimal type.
 */
export class DashboardRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findProjectOrgId(projectId: string): Promise<string | null> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { orgId: true },
    });
    return project?.orgId ?? null;
  }

  async runStatusCounts(projectId: string): Promise<StatusCount<RunStatus>[]> {
    const rows = await this.prisma.run.groupBy({
      by: ["status"],
      where: { projectId },
      _count: { _all: true },
    });
    return rows.map((r) => ({ status: r.status, count: r._count._all }));
  }

  async runCostTotal(projectId: string): Promise<number> {
    const agg = await this.prisma.run.aggregate({
      where: { projectId },
      _sum: { totalCost: true },
    });
    return agg._sum.totalCost == null ? 0 : Number(agg._sum.totalCost);
  }

  runsSince(projectId: string, since: Date): Promise<number> {
    return this.prisma.run.count({ where: { projectId, createdAt: { gte: since } } });
  }

  async roleTotals(projectId: string): Promise<RoleTotal[]> {
    const rows = await this.prisma.runStep.groupBy({
      by: ["roleType"],
      where: { run: { projectId } },
      _count: { _all: true },
      _sum: { cost: true },
      _avg: { latencyMs: true },
    });
    return rows.map((r) => ({
      roleType: r.roleType,
      steps: r._count._all,
      cost: r._sum.cost == null ? 0 : Number(r._sum.cost),
      avgLatencyMs: r._avg.latencyMs == null ? null : Math.round(r._avg.latencyMs),
    }));
  }

  async roleStatusCounts(projectId: string): Promise<RoleStatusCount[]> {
    const rows = await this.prisma.runStep.groupBy({
      by: ["roleType", "status"],
      where: { run: { projectId } },
      _count: { _all: true },
    });
    return rows.map((r) => ({ roleType: r.roleType, status: r.status, count: r._count._all }));
  }

  async toolStatusCounts(projectId: string): Promise<ToolStatusCount[]> {
    const rows = await this.prisma.toolCall.groupBy({
      by: ["toolName", "status"],
      where: { runStep: { run: { projectId } } },
      _count: { _all: true },
    });
    return rows.map((r) => ({ toolName: r.toolName, status: r.status, count: r._count._all }));
  }

  async evalVerdictCounts(projectId: string): Promise<StatusCount<string>[]> {
    const rows = await this.prisma.evalResult.groupBy({
      by: ["verdict"],
      where: { run: { projectId } },
      _count: { _all: true },
    });
    return rows.map((r) => ({ status: r.verdict, count: r._count._all }));
  }

  async evalAvgScore(projectId: string): Promise<number | null> {
    const agg = await this.prisma.evalResult.aggregate({
      where: { run: { projectId }, overallScore: { not: null } },
      _avg: { overallScore: true },
    });
    return agg._avg.overallScore ?? null;
  }

  pendingApprovals(projectId: string): Promise<number> {
    return this.prisma.approval.count({
      where: { status: "PENDING", run: { projectId } },
    });
  }
}

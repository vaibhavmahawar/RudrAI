import { MembershipRole, type PrismaClient, type RoleType } from "@rudra/db";
import { AppError, ErrorCode } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import type { DashboardRepository } from "./dashboard.repository.js";

export interface RunsSummary {
  total: number;
  active: number;
  last30d: number;
  completed: number;
  failed: number;
  successRate: number | null;
  byStatus: Record<string, number>;
}

export interface RoleSummary {
  roleType: RoleType;
  steps: number;
  succeeded: number;
  failed: number;
  avgLatencyMs: number | null;
  cost: number;
}

export interface ToolSummary {
  toolName: string;
  calls: number;
  failed: number;
}

export interface EvaluationsSummary {
  total: number;
  passed: number;
  failed: number;
  unscored: number;
  passRate: number | null;
  avgScore: number | null;
}

export interface DashboardSummary {
  runs: RunsSummary;
  cost: { total: number; byRole: { roleType: RoleType; cost: number }[] };
  roles: RoleSummary[];
  tools: ToolSummary[];
  evaluations: EvaluationsSummary;
  approvals: { pending: number };
}

const ACTIVE_STATUSES = new Set(["RUNNING", "AWAITING_APPROVAL", "APPROVED"]);
const TOP_TOOLS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

/**
 * Aggregates a project's recorded activity into the Dashboard summary (M27). Read-only; membership
 * (MEMBER) is enforced up front, then the repository's grouped aggregates are folded into KPIs.
 */
export class DashboardService {
  constructor(
    private readonly repo: DashboardRepository,
    private readonly prisma: PrismaClient,
  ) {}

  async getSummary(userId: string, projectId: string): Promise<DashboardSummary> {
    await this.assertProjectRole(userId, projectId);
    const since = new Date(Date.now() - 30 * DAY_MS);

    const [
      runStatus,
      costTotal,
      last30d,
      roleTotals,
      roleStatus,
      toolStatus,
      evalVerdicts,
      evalAvg,
      pendingApprovals,
    ] = await Promise.all([
      this.repo.runStatusCounts(projectId),
      this.repo.runCostTotal(projectId),
      this.repo.runsSince(projectId, since),
      this.repo.roleTotals(projectId),
      this.repo.roleStatusCounts(projectId),
      this.repo.toolStatusCounts(projectId),
      this.repo.evalVerdictCounts(projectId),
      this.repo.evalAvgScore(projectId),
      this.repo.pendingApprovals(projectId),
    ]);

    const byStatus: Record<string, number> = {};
    let totalRuns = 0;
    let activeRuns = 0;
    for (const { status, count } of runStatus) {
      byStatus[status] = count;
      totalRuns += count;
      if (ACTIVE_STATUSES.has(status)) activeRuns += count;
    }
    const completed = byStatus.COMPLETED ?? 0;
    const failed = byStatus.FAILED ?? 0;

    const succeededByRole = new Map<RoleType, number>();
    const failedByRole = new Map<RoleType, number>();
    for (const r of roleStatus) {
      if (r.status === "SUCCEEDED") succeededByRole.set(r.roleType, r.count);
      if (r.status === "FAILED") failedByRole.set(r.roleType, r.count);
    }
    const roles: RoleSummary[] = roleTotals
      .map((r) => ({
        roleType: r.roleType,
        steps: r.steps,
        succeeded: succeededByRole.get(r.roleType) ?? 0,
        failed: failedByRole.get(r.roleType) ?? 0,
        avgLatencyMs: r.avgLatencyMs,
        cost: r.cost,
      }))
      .sort((a, b) => b.steps - a.steps);

    const toolMap = new Map<string, { calls: number; failed: number }>();
    for (const t of toolStatus) {
      const entry = toolMap.get(t.toolName) ?? { calls: 0, failed: 0 };
      entry.calls += t.count;
      if (t.status === "FAILED" || t.status === "TIMEOUT" || t.status === "DENIED") {
        entry.failed += t.count;
      }
      toolMap.set(t.toolName, entry);
    }
    const tools: ToolSummary[] = [...toolMap.entries()]
      .map(([toolName, v]) => ({ toolName, calls: v.calls, failed: v.failed }))
      .sort((a, b) => b.calls - a.calls)
      .slice(0, TOP_TOOLS);

    const verdicts: Record<string, number> = {};
    for (const { status, count } of evalVerdicts) verdicts[status] = count;
    const evalPassed = verdicts.PASS ?? 0;
    const evalFailed = verdicts.FAIL ?? 0;
    const evalUnscored = verdicts.UNSCORED ?? 0;

    return {
      runs: {
        total: totalRuns,
        active: activeRuns,
        last30d,
        completed,
        failed,
        successRate: ratio(completed, completed + failed),
        byStatus,
      },
      cost: {
        total: costTotal,
        byRole: roles
          .filter((r) => r.cost > 0)
          .map((r) => ({ roleType: r.roleType, cost: r.cost })),
      },
      roles,
      tools,
      evaluations: {
        total: evalPassed + evalFailed + evalUnscored,
        passed: evalPassed,
        failed: evalFailed,
        unscored: evalUnscored,
        passRate: ratio(evalPassed, evalPassed + evalFailed),
        avgScore: evalAvg,
      },
      approvals: { pending: pendingApprovals },
    };
  }

  private async assertProjectRole(userId: string, projectId: string): Promise<void> {
    const orgId = await this.repo.findProjectOrgId(projectId);
    if (!orgId) throw new AppError(ErrorCode.NOT_FOUND, "Project not found.");
    await assertRole(this.prisma, userId, orgId, MembershipRole.MEMBER);
  }
}

import { describe, expect, it } from "vitest";
import { type PrismaClient, RoleType, RunStatus, StepStatus, ToolCallStatus } from "@rudra/db";
import { ErrorCode } from "@rudra/shared";
import { DashboardService } from "./dashboard.service.js";
import type { DashboardRepository } from "./dashboard.repository.js";

const prisma = {
  membership: { findUnique: async () => ({ role: "MEMBER" }) },
} as unknown as PrismaClient;

function fakeRepo(overrides: Partial<DashboardRepository> = {}): DashboardRepository {
  const repo: Partial<DashboardRepository> = {
    async findProjectOrgId() {
      return "org1";
    },
    async runStatusCounts() {
      return [
        { status: RunStatus.COMPLETED, count: 6 },
        { status: RunStatus.FAILED, count: 2 },
        { status: RunStatus.RUNNING, count: 1 },
        { status: RunStatus.AWAITING_APPROVAL, count: 1 },
      ];
    },
    async runCostTotal() {
      return 1.25;
    },
    async runsSince() {
      return 4;
    },
    async roleTotals() {
      return [
        { roleType: RoleType.BACKEND, steps: 5, cost: 0.8, avgLatencyMs: 1200 },
        { roleType: RoleType.PLANNER, steps: 3, cost: 0, avgLatencyMs: 300 },
      ];
    },
    async roleStatusCounts() {
      return [
        { roleType: RoleType.BACKEND, status: StepStatus.SUCCEEDED, count: 4 },
        { roleType: RoleType.BACKEND, status: StepStatus.FAILED, count: 1 },
        { roleType: RoleType.PLANNER, status: StepStatus.SUCCEEDED, count: 3 },
      ];
    },
    async toolStatusCounts() {
      return [
        { toolName: "fs.write", status: ToolCallStatus.SUCCEEDED, count: 10 },
        { toolName: "fs.write", status: ToolCallStatus.FAILED, count: 2 },
        { toolName: "fs.read", status: ToolCallStatus.SUCCEEDED, count: 5 },
      ];
    },
    async evalVerdictCounts() {
      return [
        { status: "PASS", count: 3 },
        { status: "FAIL", count: 1 },
        { status: "UNSCORED", count: 2 },
      ];
    },
    async evalAvgScore() {
      return 3.75;
    },
    async pendingApprovals() {
      return 2;
    },
    ...overrides,
  };
  return repo as DashboardRepository;
}

describe("DashboardService", () => {
  it("folds aggregates into KPIs", async () => {
    const service = new DashboardService(fakeRepo(), prisma);
    const s = await service.getSummary("user1", "prj1");

    expect(s.runs.total).toBe(10);
    expect(s.runs.active).toBe(2); // RUNNING + AWAITING_APPROVAL
    expect(s.runs.last30d).toBe(4);
    expect(s.runs.successRate).toBeCloseTo(6 / 8);
    expect(s.runs.byStatus.COMPLETED).toBe(6);

    expect(s.cost.total).toBeCloseTo(1.25);
    // only roles with cost > 0 appear in the cost breakdown
    expect(s.cost.byRole).toEqual([{ roleType: RoleType.BACKEND, cost: 0.8 }]);

    // roles sorted by step count desc, with success/fail folded in
    expect(s.roles[0]).toMatchObject({
      roleType: RoleType.BACKEND,
      steps: 5,
      succeeded: 4,
      failed: 1,
      avgLatencyMs: 1200,
    });

    // top tools by calls; failures include FAILED/TIMEOUT/DENIED
    expect(s.tools[0]).toEqual({ toolName: "fs.write", calls: 12, failed: 2 });

    expect(s.evaluations).toMatchObject({ total: 6, passed: 3, failed: 1, unscored: 2 });
    expect(s.evaluations.passRate).toBeCloseTo(3 / 4);
    expect(s.evaluations.avgScore).toBeCloseTo(3.75);

    expect(s.approvals.pending).toBe(2);
  });

  it("returns null rates and empty tiles for a project with no activity", async () => {
    const empty = fakeRepo({
      async runStatusCounts() {
        return [];
      },
      async runCostTotal() {
        return 0;
      },
      async runsSince() {
        return 0;
      },
      async roleTotals() {
        return [];
      },
      async roleStatusCounts() {
        return [];
      },
      async toolStatusCounts() {
        return [];
      },
      async evalVerdictCounts() {
        return [];
      },
      async evalAvgScore() {
        return null;
      },
      async pendingApprovals() {
        return 0;
      },
    });
    const service = new DashboardService(empty, prisma);
    const s = await service.getSummary("user1", "prj1");

    expect(s.runs.total).toBe(0);
    expect(s.runs.successRate).toBeNull();
    expect(s.roles).toEqual([]);
    expect(s.tools).toEqual([]);
    expect(s.evaluations.passRate).toBeNull();
    expect(s.evaluations.avgScore).toBeNull();
  });

  it("404s when the project does not exist", async () => {
    const repo = fakeRepo({
      async findProjectOrgId() {
        return null;
      },
    });
    const service = new DashboardService(repo, prisma);
    await expect(service.getSummary("user1", "missing")).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });
});

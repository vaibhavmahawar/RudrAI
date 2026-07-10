import { type PrismaClient, type ToolCall } from "@rudra/db";

/** Read access to tool-call traces, plus the org anchor for authorizing a step. */
export class ToolCallsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Owning org of the step's run's project (null if step/project missing or project deleted). */
  async findStepOrgId(stepId: string): Promise<string | null> {
    const step = await this.prisma.runStep.findUnique({
      where: { id: stepId },
      select: { run: { select: { project: { select: { orgId: true, deletedAt: true } } } } },
    });
    const project = step?.run.project;
    if (!project || project.deletedAt) return null;
    return project.orgId;
  }

  listByStep(stepId: string): Promise<ToolCall[]> {
    return this.prisma.toolCall.findMany({
      where: { runStepId: stepId },
      orderBy: { createdAt: "asc" },
    });
  }
}

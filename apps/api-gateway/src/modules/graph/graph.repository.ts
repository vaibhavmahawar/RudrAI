import type { PrismaClient } from "@rudra/db";

/** Minimal data access for graph authz: resolve a live project's org for the membership check. */
export class GraphRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findProjectOrgId(projectId: string): Promise<string | null> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { orgId: true },
    });
    return project?.orgId ?? null;
  }
}

import {
  type Integration,
  type Prisma,
  type PrismaClient,
  type RepoProvider,
} from "@rudra/db";

export interface AuditEntry {
  action: string;
  targetType: string;
  targetId: string;
  actorUserId?: string;
  orgId?: string;
  ip?: string;
  meta?: Record<string, unknown>;
}

/** Data access only. NB: `encryptedToken` is ciphertext; never expose it beyond the service. */
export class IntegrationsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findProjectOrgId(projectId: string): Promise<string | null> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { orgId: true },
    });
    return project?.orgId ?? null;
  }

  listByProject(projectId: string): Promise<Integration[]> {
    return this.prisma.integration.findMany({
      where: { projectId },
      orderBy: { provider: "asc" },
    });
  }

  findByProjectProvider(projectId: string, provider: RepoProvider): Promise<Integration | null> {
    return this.prisma.integration.findUnique({
      where: { projectId_provider: { projectId, provider } },
    });
  }

  upsert(
    projectId: string,
    provider: RepoProvider,
    encryptedToken: string,
    meta: Record<string, unknown>,
  ): Promise<Integration> {
    return this.prisma.integration.upsert({
      where: { projectId_provider: { projectId, provider } },
      create: { projectId, provider, encryptedToken, meta: meta as Prisma.InputJsonValue },
      update: { encryptedToken, meta: meta as Prisma.InputJsonValue },
    });
  }

  async delete(projectId: string, provider: RepoProvider): Promise<void> {
    await this.prisma.integration.delete({
      where: { projectId_provider: { projectId, provider } },
    });
  }

  async writeAudit(entry: AuditEntry): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        actorUserId: entry.actorUserId ?? null,
        orgId: entry.orgId ?? null,
        ip: entry.ip ?? null,
        meta: (entry.meta ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }
}

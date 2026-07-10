import {
  type Prisma,
  type PrismaClient,
  type RepoProvider,
  type Repository,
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

export interface CreateRepositoryData {
  projectId: string;
  provider: RepoProvider;
  url: string;
  defaultBranch: string;
  externalId?: string | null;
}

/** Data access only. Read methods exclude soft-deleted rows (Milestone 4 §7). */
export class RepositoriesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** Owning org of a live project — the anchor for authorization. */
  async findProjectOrgId(projectId: string): Promise<string | null> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { orgId: true },
    });
    return project?.orgId ?? null;
  }

  listByProject(projectId: string): Promise<Repository[]> {
    return this.prisma.repository.findMany({
      where: { projectId, deletedAt: null },
      orderBy: { createdAt: "asc" },
    });
  }

  findById(repositoryId: string): Promise<Repository | null> {
    return this.prisma.repository.findFirst({ where: { id: repositoryId, deletedAt: null } });
  }

  async urlExists(projectId: string, url: string): Promise<boolean> {
    const found = await this.prisma.repository.findUnique({
      where: { projectId_url: { projectId, url } },
      select: { id: true },
    });
    return found !== null;
  }

  create(data: CreateRepositoryData): Promise<Repository> {
    return this.prisma.repository.create({ data });
  }

  softDelete(repositoryId: string): Promise<Repository> {
    return this.prisma.repository.update({
      where: { id: repositoryId },
      data: { deletedAt: new Date() },
    });
  }

  markValidated(
    repositoryId: string,
    defaultBranch: string,
    externalId: string,
  ): Promise<Repository> {
    return this.prisma.repository.update({
      where: { id: repositoryId },
      data: { defaultBranch, externalId, lastSyncedAt: new Date() },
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

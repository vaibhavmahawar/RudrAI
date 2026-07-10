import { type Prisma, type Project, type PrismaClient } from "@rudra/db";

export interface AuditEntry {
  action: string;
  targetType: string;
  targetId: string;
  actorUserId?: string;
  orgId?: string;
  ip?: string;
  meta?: Record<string, unknown>;
}

export interface CreateProjectData {
  orgId: string;
  name: string;
  slug: string;
  description?: string;
}

export interface UpdateProjectData {
  name?: string;
  description?: string | null;
}

/** Data access only. Read methods never return soft-deleted rows (Milestone 3 §7). */
export class ProjectsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  listByOrg(orgId: string): Promise<Project[]> {
    return this.prisma.project.findMany({
      where: { orgId, deletedAt: null },
      orderBy: { createdAt: "asc" },
    });
  }

  findById(projectId: string): Promise<Project | null> {
    return this.prisma.project.findFirst({ where: { id: projectId, deletedAt: null } });
  }

  /** Checks ALL rows (incl. soft-deleted) — the @@unique([orgId, slug]) constraint ignores deletedAt. */
  async slugExists(orgId: string, slug: string): Promise<boolean> {
    const found = await this.prisma.project.findUnique({
      where: { orgId_slug: { orgId, slug } },
      select: { id: true },
    });
    return found !== null;
  }

  create(data: CreateProjectData): Promise<Project> {
    return this.prisma.project.create({ data });
  }

  update(projectId: string, data: UpdateProjectData): Promise<Project> {
    return this.prisma.project.update({ where: { id: projectId }, data });
  }

  softDelete(projectId: string): Promise<Project> {
    return this.prisma.project.update({
      where: { id: projectId },
      data: { deletedAt: new Date() },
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

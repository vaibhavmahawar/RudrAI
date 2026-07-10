import { type Prisma, type Prompt, type PrismaClient, type RoleType } from "@rudra/db";

export interface AuditEntry {
  action: string;
  targetType: string;
  targetId: string;
  actorUserId?: string;
  orgId?: string;
  ip?: string;
  meta?: Record<string, unknown>;
}

export interface CreateVersionData {
  key: string;
  roleType?: RoleType | null;
  content: string;
  variables: string[];
}

/**
 * Data access for the append-only prompt registry (Milestone 6). Versioning + the "exactly one
 * active version per key" invariant are enforced in transactions here.
 */
export class PromptsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** All prompts, grouped-friendly order (key asc, newest version first). */
  listAll(): Promise<Prompt[]> {
    return this.prisma.prompt.findMany({ orderBy: [{ key: "asc" }, { version: "desc" }] });
  }

  listVersions(key: string): Promise<Prompt[]> {
    return this.prisma.prompt.findMany({ where: { key }, orderBy: { version: "desc" } });
  }

  findActive(key: string): Promise<Prompt | null> {
    return this.prisma.prompt.findFirst({ where: { key, isActive: true } });
  }

  findByKeyVersion(key: string, version: number): Promise<Prompt | null> {
    return this.prisma.prompt.findUnique({ where: { key_version: { key, version } } });
  }

  /** Create version max+1, activate it, deactivate prior versions — atomically. */
  createVersion(data: CreateVersionData): Promise<Prompt> {
    return this.prisma.$transaction(async (tx) => {
      const agg = await tx.prompt.aggregate({ where: { key: data.key }, _max: { version: true } });
      const nextVersion = (agg._max.version ?? 0) + 1;
      await tx.prompt.updateMany({ where: { key: data.key }, data: { isActive: false } });
      return tx.prompt.create({
        data: {
          key: data.key,
          version: nextVersion,
          roleType: data.roleType ?? null,
          content: data.content,
          variables: data.variables as unknown as Prisma.InputJsonValue,
          isActive: true,
        },
      });
    });
  }

  /** Make an existing version the active one; null if that version does not exist. */
  activate(key: string, version: number): Promise<Prompt | null> {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.prompt.findUnique({ where: { key_version: { key, version } } });
      if (!row) return null;
      await tx.prompt.updateMany({ where: { key }, data: { isActive: false } });
      return tx.prompt.update({
        where: { key_version: { key, version } },
        data: { isActive: true },
      });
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

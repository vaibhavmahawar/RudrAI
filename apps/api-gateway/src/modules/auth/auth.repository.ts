import {
  MembershipRole,
  type Membership,
  type Organization,
  type Prisma,
  type PrismaClient,
  type User,
} from "@rudra/db";
import { slugify } from "../../lib/slug.js";

export interface MembershipWithOrg extends Membership {
  org: Organization;
}

export interface AuditEntry {
  action: string;
  targetType: string;
  targetId: string;
  actorUserId?: string;
  orgId?: string;
  ip?: string;
  meta?: Record<string, unknown>;
}

/** Data access only — no business rules, no HTTP concerns (Level 4 §4). */
export class AuthRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findUserByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findUserById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  membershipsForUser(userId: string): Promise<MembershipWithOrg[]> {
    return this.prisma.membership.findMany({
      where: { userId },
      include: { org: true },
      orderBy: { createdAt: "asc" },
    });
  }

  /**
   * Creates the user, their first organization, and the OWNER membership atomically
   * (FR-1). A failure anywhere rolls back the whole tuple.
   */
  async createUserWithOrg(params: {
    email: string;
    passwordHash: string;
    name?: string;
    orgName: string;
  }): Promise<{ user: User; org: Organization; membership: MembershipWithOrg }> {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email: params.email, passwordHash: params.passwordHash, name: params.name ?? null },
      });
      const org = await tx.organization.create({
        data: { name: params.orgName, slug: slugify(params.orgName) },
      });
      const membership = await tx.membership.create({
        data: { userId: user.id, orgId: org.id, role: MembershipRole.OWNER },
        include: { org: true },
      });
      return { user, org, membership };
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

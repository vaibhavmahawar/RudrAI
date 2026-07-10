import {
  MembershipRole,
  type Membership,
  type Organization,
  type Prisma,
  type PrismaClient,
  type User,
} from "@rudra/db";

export interface MembershipWithOrg extends Membership {
  org: Organization;
}

export interface MembershipWithUser extends Membership {
  user: User;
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

/** Data access only for the organizations module (Level 4 §4). */
export class OrganizationsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  orgsForUser(userId: string): Promise<MembershipWithOrg[]> {
    return this.prisma.membership.findMany({
      where: { userId, org: { deletedAt: null } },
      include: { org: true },
      orderBy: { createdAt: "asc" },
    });
  }

  findOrgById(orgId: string): Promise<Organization | null> {
    return this.prisma.organization.findFirst({ where: { id: orgId, deletedAt: null } });
  }

  updateOrgName(orgId: string, name: string): Promise<Organization> {
    return this.prisma.organization.update({ where: { id: orgId }, data: { name } });
  }

  listMembers(orgId: string): Promise<MembershipWithUser[]> {
    return this.prisma.membership.findMany({
      where: { orgId },
      include: { user: true },
      orderBy: { createdAt: "asc" },
    });
  }

  findMembership(userId: string, orgId: string): Promise<Membership | null> {
    return this.prisma.membership.findUnique({ where: { userId_orgId: { userId, orgId } } });
  }

  findUserByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findFirst({ where: { email, deletedAt: null } });
  }

  createMembership(userId: string, orgId: string, role: MembershipRole): Promise<MembershipWithUser> {
    return this.prisma.membership.create({
      data: { userId, orgId, role },
      include: { user: true },
    });
  }

  updateMembershipRole(
    userId: string,
    orgId: string,
    role: MembershipRole,
  ): Promise<MembershipWithUser> {
    return this.prisma.membership.update({
      where: { userId_orgId: { userId, orgId } },
      data: { role },
      include: { user: true },
    });
  }

  async deleteMembership(userId: string, orgId: string): Promise<void> {
    await this.prisma.membership.delete({ where: { userId_orgId: { userId, orgId } } });
  }

  countOwners(orgId: string): Promise<number> {
    return this.prisma.membership.count({ where: { orgId, role: MembershipRole.OWNER } });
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

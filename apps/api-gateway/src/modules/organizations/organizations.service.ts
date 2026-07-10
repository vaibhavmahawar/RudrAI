import { MembershipRole, type PrismaClient } from "@rudra/db";
import { AuditAction } from "@rudra/events";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import type {
  MembershipWithOrg,
  MembershipWithUser,
  OrganizationsRepository,
} from "./organizations.repository.js";
import type { AddMemberRequest, ChangeRoleRequest, UpdateOrgRequest } from "./organizations.schema.js";

export interface OrgDto {
  id: string;
  name: string;
  slug: string;
  role: MembershipRole;
}

export interface MemberDto {
  userId: string;
  email: string;
  name: string | null;
  role: MembershipRole;
  joinedAt: string;
}

export interface RequestContext {
  ip?: string;
}

function toOrgDto(m: MembershipWithOrg): OrgDto {
  return { id: m.org.id, name: m.org.name, slug: m.org.slug, role: m.role };
}

function toMemberDto(m: MembershipWithUser): MemberDto {
  return {
    userId: m.userId,
    email: m.user.email,
    name: m.user.name,
    role: m.role,
    joinedAt: m.createdAt.toISOString(),
  };
}

export class OrganizationsService {
  constructor(
    private readonly repo: OrganizationsRepository,
    private readonly prisma: PrismaClient,
    private readonly log: Logger,
  ) {}

  /** FR-1: only the caller's own orgs. */
  async listMyOrgs(userId: string): Promise<OrgDto[]> {
    const memberships = await this.repo.orgsForUser(userId);
    return memberships.map(toOrgDto);
  }

  /** FR-2 (read): any member may view. */
  async getOrg(userId: string, orgId: string): Promise<OrgDto> {
    const membership = await assertRole(this.prisma, userId, orgId, MembershipRole.MEMBER);
    const org = await this.repo.findOrgById(orgId);
    if (!org) throw new AppError(ErrorCode.NOT_FOUND, "Organization not found.");
    return { id: org.id, name: org.name, slug: org.slug, role: membership.role };
  }

  /** FR-2 (update): ADMIN+. */
  async updateOrg(
    userId: string,
    orgId: string,
    input: UpdateOrgRequest,
    ctx: RequestContext,
  ): Promise<OrgDto> {
    const membership = await assertRole(this.prisma, userId, orgId, MembershipRole.ADMIN);
    const org = await this.repo.updateOrgName(orgId, input.name);
    await this.repo.writeAudit({
      action: AuditAction.OrgUpdated,
      targetType: "organization",
      targetId: orgId,
      actorUserId: userId,
      orgId,
      ip: ctx.ip,
      meta: { name: input.name },
    });
    this.log.info("org updated", { orgId, actorUserId: userId });
    return { id: org.id, name: org.name, slug: org.slug, role: membership.role };
  }

  /** FR-3: any member may list members. */
  async listMembers(userId: string, orgId: string): Promise<MemberDto[]> {
    await assertRole(this.prisma, userId, orgId, MembershipRole.MEMBER);
    const members = await this.repo.listMembers(orgId);
    return members.map(toMemberDto);
  }

  /** FR-4: ADMIN+ adds an EXISTING user by email as MEMBER. */
  async addMember(
    userId: string,
    orgId: string,
    input: AddMemberRequest,
    ctx: RequestContext,
  ): Promise<MemberDto> {
    await assertRole(this.prisma, userId, orgId, MembershipRole.ADMIN);

    const target = await this.repo.findUserByEmail(input.email);
    if (!target) {
      throw new AppError(ErrorCode.USER_NOT_FOUND, "No user with that email exists.");
    }
    const existing = await this.repo.findMembership(target.id, orgId);
    if (existing) {
      throw new AppError(ErrorCode.ALREADY_EXISTS, "That user is already a member.");
    }

    const membership = await this.repo.createMembership(target.id, orgId, MembershipRole.MEMBER);
    await this.repo.writeAudit({
      action: AuditAction.MemberAdded,
      targetType: "user",
      targetId: target.id,
      actorUserId: userId,
      orgId,
      ip: ctx.ip,
      meta: { email: input.email },
    });
    this.log.info("member added", { orgId, targetUserId: target.id, actorUserId: userId });
    return toMemberDto(membership);
  }

  /** FR-5: ADMIN+ changes a role; never drop the last OWNER. */
  async changeRole(
    userId: string,
    orgId: string,
    targetUserId: string,
    input: ChangeRoleRequest,
    ctx: RequestContext,
  ): Promise<MemberDto> {
    await assertRole(this.prisma, userId, orgId, MembershipRole.ADMIN);

    const target = await this.repo.findMembership(targetUserId, orgId);
    if (!target) throw new AppError(ErrorCode.NOT_FOUND, "That user is not a member.");

    const nextRole = input.role as MembershipRole;
    if (target.role === MembershipRole.OWNER && nextRole !== MembershipRole.OWNER) {
      await this.assertNotLastOwner(orgId);
    }

    const membership = await this.repo.updateMembershipRole(targetUserId, orgId, nextRole);
    await this.repo.writeAudit({
      action: AuditAction.MemberRoleChanged,
      targetType: "user",
      targetId: targetUserId,
      actorUserId: userId,
      orgId,
      ip: ctx.ip,
      meta: { from: target.role, to: nextRole },
    });
    this.log.info("member role changed", { orgId, targetUserId, to: nextRole, actorUserId: userId });
    return toMemberDto(membership);
  }

  /** FR-6: ADMIN+ removes a member; never remove the last OWNER. */
  async removeMember(
    userId: string,
    orgId: string,
    targetUserId: string,
    ctx: RequestContext,
  ): Promise<void> {
    await assertRole(this.prisma, userId, orgId, MembershipRole.ADMIN);

    const target = await this.repo.findMembership(targetUserId, orgId);
    if (!target) throw new AppError(ErrorCode.NOT_FOUND, "That user is not a member.");
    if (target.role === MembershipRole.OWNER) {
      await this.assertNotLastOwner(orgId);
    }

    await this.repo.deleteMembership(targetUserId, orgId);
    await this.repo.writeAudit({
      action: AuditAction.MemberRemoved,
      targetType: "user",
      targetId: targetUserId,
      actorUserId: userId,
      orgId,
      ip: ctx.ip,
    });
    this.log.info("member removed", { orgId, targetUserId, actorUserId: userId });
  }

  private async assertNotLastOwner(orgId: string): Promise<void> {
    const owners = await this.repo.countOwners(orgId);
    if (owners <= 1) {
      throw new AppError(ErrorCode.CONFLICT, "An organization must keep at least one owner.");
    }
  }
}

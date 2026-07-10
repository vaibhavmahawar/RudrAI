import { beforeEach, describe, expect, it } from "vitest";
import { createLogger, ErrorCode } from "@rudra/shared";
import { AuditAction } from "@rudra/events";
import { MembershipRole, type PrismaClient } from "@rudra/db";
import { OrganizationsService } from "./organizations.service.js";
import type {
  AuditEntry,
  MembershipWithOrg,
  MembershipWithUser,
  OrganizationsRepository,
} from "./organizations.repository.js";

const log = createLogger("test", "error");

interface Row {
  userId: string;
  orgId: string;
  role: MembershipRole;
  createdAt: Date;
}
interface UserRow {
  id: string;
  email: string;
  name: string | null;
}
interface OrgRow {
  id: string;
  name: string;
  slug: string;
}

/** Shared in-memory model backing both the fake repo and the fake prisma (for assertRole). */
class Model {
  memberships: Row[] = [];
  users: UserRow[] = [];
  orgs: OrgRow[] = [];
  audits: AuditEntry[] = [];
}

function fakeRepo(model: Model): OrganizationsRepository {
  const orgOf = (orgId: string): OrgRow =>
    model.orgs.find((o) => o.id === orgId) ?? { id: orgId, name: "Org", slug: "org" };
  const userOf = (userId: string): UserRow =>
    model.users.find((u) => u.id === userId) ?? { id: userId, email: "x@x.com", name: null };

  const repo: Partial<OrganizationsRepository> = {
    async orgsForUser(userId) {
      return model.memberships
        .filter((m) => m.userId === userId)
        .map((m) => ({ ...m, id: `m_${m.userId}_${m.orgId}`, org: orgOf(m.orgId) }) as MembershipWithOrg);
    },
    async findOrgById(orgId) {
      const o = model.orgs.find((x) => x.id === orgId);
      return o ? ({ ...o, createdAt: new Date(), updatedAt: new Date(), deletedAt: null } as never) : null;
    },
    async updateOrgName(orgId, name) {
      const o = orgOf(orgId);
      o.name = name;
      return { ...o, createdAt: new Date(), updatedAt: new Date(), deletedAt: null } as never;
    },
    async listMembers(orgId) {
      return model.memberships
        .filter((m) => m.orgId === orgId)
        .map((m) => ({ ...m, id: `m_${m.userId}_${m.orgId}`, user: userOf(m.userId) }) as MembershipWithUser);
    },
    async findMembership(userId, orgId) {
      const m = model.memberships.find((x) => x.userId === userId && x.orgId === orgId);
      return m ? ({ ...m, id: `m_${m.userId}_${m.orgId}` } as never) : null;
    },
    async findUserByEmail(email) {
      const u = model.users.find((x) => x.email === email);
      return u ? ({ ...u, deletedAt: null } as never) : null;
    },
    async createMembership(userId, orgId, role) {
      const row: Row = { userId, orgId, role, createdAt: new Date() };
      model.memberships.push(row);
      return { ...row, id: `m_${userId}_${orgId}`, user: userOf(userId) } as MembershipWithUser;
    },
    async updateMembershipRole(userId, orgId, role) {
      const m = model.memberships.find((x) => x.userId === userId && x.orgId === orgId)!;
      m.role = role;
      return { ...m, id: `m_${userId}_${orgId}`, user: userOf(userId) } as MembershipWithUser;
    },
    async deleteMembership(userId, orgId) {
      model.memberships = model.memberships.filter(
        (x) => !(x.userId === userId && x.orgId === orgId),
      );
    },
    async countOwners(orgId) {
      return model.memberships.filter((m) => m.orgId === orgId && m.role === MembershipRole.OWNER)
        .length;
    },
    async writeAudit(entry) {
      model.audits.push(entry);
    },
  };
  return repo as OrganizationsRepository;
}

function fakePrisma(model: Model): PrismaClient {
  return {
    membership: {
      findUnique: async ({ where }: { where: { userId_orgId: { userId: string; orgId: string } } }) => {
        const { userId, orgId } = where.userId_orgId;
        const m = model.memberships.find((x) => x.userId === userId && x.orgId === orgId);
        return m ? { ...m, id: `m_${userId}_${orgId}` } : null;
      },
    },
  } as unknown as PrismaClient;
}

function setup(): { model: Model; service: OrganizationsService } {
  const model = new Model();
  model.orgs.push({ id: "orgA", name: "Org A", slug: "org-a" });
  model.users.push({ id: "owner", email: "owner@x.com", name: "Owner" });
  model.users.push({ id: "bob", email: "bob@x.com", name: "Bob" });
  model.memberships.push({
    userId: "owner",
    orgId: "orgA",
    role: MembershipRole.OWNER,
    createdAt: new Date(),
  });
  const service = new OrganizationsService(fakeRepo(model), fakePrisma(model), log);
  return { model, service };
}

describe("OrganizationsService authorization", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("blocks access to an org the caller is not a member of (403 CROSS_TENANT)", async () => {
    await expect(ctx.service.getOrg("bob", "orgA")).rejects.toMatchObject({
      code: ErrorCode.CROSS_TENANT,
    });
  });

  it("blocks a MEMBER from updating the org (403 FORBIDDEN)", async () => {
    ctx.model.memberships.push({
      userId: "bob",
      orgId: "orgA",
      role: MembershipRole.MEMBER,
      createdAt: new Date(),
    });
    await expect(
      ctx.service.updateOrg("bob", "orgA", { name: "Nope" }, {}),
    ).rejects.toMatchObject({ code: ErrorCode.FORBIDDEN });
  });
});

describe("OrganizationsService.addMember", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("adds an existing user as MEMBER and audits it", async () => {
    const member = await ctx.service.addMember("owner", "orgA", { email: "bob@x.com" }, {});
    expect(member.role).toBe("MEMBER");
    expect(ctx.model.audits.map((a) => a.action)).toContain(AuditAction.MemberAdded);
  });

  it("returns 404 USER_NOT_FOUND for an unknown email", async () => {
    await expect(
      ctx.service.addMember("owner", "orgA", { email: "ghost@x.com" }, {}),
    ).rejects.toMatchObject({ code: ErrorCode.USER_NOT_FOUND });
  });

  it("returns 409 ALREADY_EXISTS when the user is already a member", async () => {
    await ctx.service.addMember("owner", "orgA", { email: "bob@x.com" }, {});
    await expect(
      ctx.service.addMember("owner", "orgA", { email: "bob@x.com" }, {}),
    ).rejects.toMatchObject({ code: ErrorCode.ALREADY_EXISTS });
  });
});

describe("OrganizationsService last-owner guard", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("blocks demoting the last OWNER (409 CONFLICT)", async () => {
    await expect(
      ctx.service.changeRole("owner", "orgA", "owner", { role: "MEMBER" }, {}),
    ).rejects.toMatchObject({ code: ErrorCode.CONFLICT });
  });

  it("blocks removing the last OWNER (409 CONFLICT)", async () => {
    await expect(ctx.service.removeMember("owner", "orgA", "owner", {})).rejects.toMatchObject({
      code: ErrorCode.CONFLICT,
    });
  });

  it("allows demoting an OWNER when another OWNER remains", async () => {
    ctx.model.memberships.push({
      userId: "bob",
      orgId: "orgA",
      role: MembershipRole.OWNER,
      createdAt: new Date(),
    });
    const member = await ctx.service.changeRole("owner", "orgA", "bob", { role: "MEMBER" }, {});
    expect(member.role).toBe("MEMBER");
    expect(ctx.model.audits.map((a) => a.action)).toContain(AuditAction.MemberRoleChanged);
  });
});

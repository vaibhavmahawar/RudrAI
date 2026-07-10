import { beforeEach, describe, expect, it } from "vitest";
import { createLogger, ErrorCode } from "@rudra/shared";
import { AuditAction } from "@rudra/events";
import { MembershipRole, RepoProvider, type Integration, type PrismaClient } from "@rudra/db";
import { SecretBox } from "../../lib/secret-box.js";
import { IntegrationsService } from "./integrations.service.js";
import type { AuditEntry, IntegrationsRepository } from "./integrations.repository.js";

const log = createLogger("test", "error");

interface MembershipRow {
  userId: string;
  orgId: string;
  role: MembershipRole;
}

class Model {
  memberships: MembershipRow[] = [];
  projectOrg: Record<string, string> = { proj1: "orgA" };
  integrations: Integration[] = [];
  audits: AuditEntry[] = [];
  private seq = 0;
  nextId(): string {
    this.seq += 1;
    return `i${this.seq}`;
  }
}

function fakeRepo(model: Model): IntegrationsRepository {
  const repo: Partial<IntegrationsRepository> = {
    async findProjectOrgId(projectId) {
      return model.projectOrg[projectId] ?? null;
    },
    async listByProject(projectId) {
      return model.integrations.filter((i) => i.projectId === projectId);
    },
    async findByProjectProvider(projectId, provider) {
      return (
        model.integrations.find((i) => i.projectId === projectId && i.provider === provider) ?? null
      );
    },
    async upsert(projectId, provider, encryptedToken, meta) {
      const now = new Date();
      let row = model.integrations.find((i) => i.projectId === projectId && i.provider === provider);
      if (row) {
        row.encryptedToken = encryptedToken;
        row.meta = meta as never;
        row.updatedAt = now;
      } else {
        row = {
          id: model.nextId(),
          projectId,
          provider,
          encryptedToken,
          meta: meta as never,
          createdAt: now,
          updatedAt: now,
        };
        model.integrations.push(row);
      }
      return row;
    },
    async delete(projectId, provider) {
      model.integrations = model.integrations.filter(
        (i) => !(i.projectId === projectId && i.provider === provider),
      );
    },
    async writeAudit(entry) {
      model.audits.push(entry);
    },
  };
  return repo as IntegrationsRepository;
}

function fakePrisma(model: Model): PrismaClient {
  return {
    membership: {
      findUnique: async ({ where }: { where: { userId_orgId: { userId: string; orgId: string } } }) => {
        const { userId, orgId } = where.userId_orgId;
        const m = model.memberships.find((x) => x.userId === userId && x.orgId === orgId);
        return m ? { ...m, id: "m" } : null;
      },
    },
  } as unknown as PrismaClient;
}

function setup() {
  const model = new Model();
  model.memberships.push({ userId: "member", orgId: "orgA", role: MembershipRole.MEMBER });
  model.memberships.push({ userId: "admin", orgId: "orgA", role: MembershipRole.ADMIN });
  const box = new SecretBox("unit-test-encryption-secret");
  const service = new IntegrationsService(fakeRepo(model), fakePrisma(model), box, log);
  return { model, service, box };
}

const TOKEN = "ghp_secrettoken_ABCD1234";

describe("IntegrationsService.setIntegration", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("stores the token encrypted (never plaintext) and returns a token-free view with last4", async () => {
    const dto = await ctx.service.setIntegration("admin", "proj1", RepoProvider.GITHUB, TOKEN, {});
    expect(dto).not.toHaveProperty("token");
    expect(dto.last4).toBe("1234");

    const stored = ctx.model.integrations[0]!;
    expect(stored.encryptedToken).not.toContain(TOKEN);
    expect(ctx.box.decrypt(stored.encryptedToken)).toBe(TOKEN);
  });

  it("never writes the plaintext token into the audit log", async () => {
    await ctx.service.setIntegration("admin", "proj1", RepoProvider.GITHUB, TOKEN, {});
    const audit = ctx.model.audits.find((a) => a.action === AuditAction.IntegrationSet)!;
    expect(JSON.stringify(audit)).not.toContain(TOKEN);
    expect(audit.meta).toMatchObject({ last4: "1234" });
  });

  it("requires ADMIN to set a token (403 FORBIDDEN for a MEMBER)", async () => {
    await expect(
      ctx.service.setIntegration("member", "proj1", RepoProvider.GITHUB, TOKEN, {}),
    ).rejects.toMatchObject({ code: ErrorCode.FORBIDDEN });
  });

  it("rotates the token on repeated set", async () => {
    await ctx.service.setIntegration("admin", "proj1", RepoProvider.GITHUB, TOKEN, {});
    await ctx.service.setIntegration("admin", "proj1", RepoProvider.GITHUB, "ghp_new_TOKEN_9999", {});
    expect(ctx.model.integrations).toHaveLength(1);
    expect(await ctx.service.getDecryptedToken("proj1", RepoProvider.GITHUB)).toBe("ghp_new_TOKEN_9999");
  });
});

describe("IntegrationsService reads & remove", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("lists a token-free view for any member", async () => {
    await ctx.service.setIntegration("admin", "proj1", RepoProvider.GITHUB, TOKEN, {});
    const list = await ctx.service.listIntegrations("member", "proj1");
    expect(list).toHaveLength(1);
    expect(list[0]!.last4).toBe("1234");
    expect(JSON.stringify(list)).not.toContain(TOKEN);
  });

  it("returns 404 removing a provider that isn't configured", async () => {
    await expect(
      ctx.service.removeIntegration("admin", "proj1", RepoProvider.GITHUB, {}),
    ).rejects.toMatchObject({ code: ErrorCode.NOT_FOUND });
  });

  it("removes an existing integration as ADMIN and audits it", async () => {
    await ctx.service.setIntegration("admin", "proj1", RepoProvider.GITHUB, TOKEN, {});
    await ctx.service.removeIntegration("admin", "proj1", RepoProvider.GITHUB, {});
    expect(ctx.model.integrations).toHaveLength(0);
    expect(ctx.model.audits.map((a) => a.action)).toContain(AuditAction.IntegrationRemoved);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { createLogger, ErrorCode } from "@rudra/shared";
import { AuditAction } from "@rudra/events";
import { MembershipRole, RepoProvider, type PrismaClient, type Repository } from "@rudra/db";
import { RepositoriesService, deriveExternalId } from "./repositories.service.js";
import type { CreateRepositoryData, RepositoriesRepository } from "./repositories.repository.js";
import { GitHubApiError, type GitHubClient } from "../../lib/github.js";
import type { AiEngineClient, GraphSyncResult } from "../../lib/ai-engine.client.js";
import type { EmitInput, EventsEmitter } from "../../lib/events.js";

const log = createLogger("test", "error");

interface MembershipRow {
  userId: string;
  orgId: string;
  role: MembershipRole;
}

class Model {
  memberships: MembershipRow[] = [];
  projectOrg: Record<string, string> = { proj1: "orgA" };
  repos: Repository[] = [];
  audits: string[] = [];
  private seq = 0;
  nextId(): string {
    this.seq += 1;
    return `r${this.seq}`;
  }
}

function fakeRepo(model: Model): RepositoriesRepository {
  const repo: Partial<RepositoriesRepository> = {
    async findProjectOrgId(projectId) {
      return model.projectOrg[projectId] ?? null;
    },
    async listByProject(projectId) {
      return model.repos.filter((r) => r.projectId === projectId && r.deletedAt === null);
    },
    async findById(id) {
      return model.repos.find((r) => r.id === id && r.deletedAt === null) ?? null;
    },
    async urlExists(projectId, url) {
      return model.repos.some((r) => r.projectId === projectId && r.url === url);
    },
    async create(data: CreateRepositoryData) {
      const now = new Date();
      const repository: Repository = {
        id: model.nextId(),
        projectId: data.projectId,
        provider: data.provider,
        url: data.url,
        defaultBranch: data.defaultBranch,
        externalId: data.externalId ?? null,
        lastSyncedAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      model.repos.push(repository);
      return repository;
    },
    async softDelete(id) {
      const r = model.repos.find((x) => x.id === id)!;
      r.deletedAt = new Date();
      return r;
    },
    async markValidated(id, defaultBranch, externalId) {
      const r = model.repos.find((x) => x.id === id)!;
      r.defaultBranch = defaultBranch;
      r.externalId = externalId;
      r.lastSyncedAt = new Date();
      return r;
    },
    async writeAudit(entry) {
      model.audits.push(entry.action);
    },
  };
  return repo as RepositoriesRepository;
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
  const service = new RepositoriesService(fakeRepo(model), fakePrisma(model), log);
  return { model, service };
}

describe("deriveExternalId", () => {
  it("extracts owner/repo from GitHub URLs", () => {
    expect(deriveExternalId("https://github.com/acme/api")).toBe("acme/api");
    expect(deriveExternalId("https://github.com/acme/api.git")).toBe("acme/api");
    expect(deriveExternalId("git@github.com:acme/api.git")).toBe("acme/api");
    expect(deriveExternalId("https://example.com/whatever")).toBeNull();
  });
});

describe("RepositoriesService", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("connects a repo, derives externalId, and audits", async () => {
    const r = await ctx.service.connectRepository(
      "member",
      "proj1",
      { provider: "GITHUB", url: "https://github.com/acme/api" },
      {},
    );
    expect(r.externalId).toBe("acme/api");
    expect(r.provider).toBe(RepoProvider.GITHUB);
    expect(ctx.model.audits).toContain(AuditAction.RepositoryConnected);
  });

  it("rejects a duplicate url (409)", async () => {
    await ctx.service.connectRepository("member", "proj1", { provider: "GITHUB", url: "https://github.com/acme/api" }, {});
    await expect(
      ctx.service.connectRepository("member", "proj1", { provider: "GITHUB", url: "https://github.com/acme/api" }, {}),
    ).rejects.toMatchObject({ code: ErrorCode.ALREADY_EXISTS });
  });

  it("blocks a non-member (403 CROSS_TENANT)", async () => {
    await expect(
      ctx.service.connectRepository("stranger", "proj1", { provider: "GITHUB", url: "https://github.com/x/y" }, {}),
    ).rejects.toMatchObject({ code: ErrorCode.CROSS_TENANT });
  });

  it("returns 404 for an unknown project", async () => {
    await expect(ctx.service.listRepositories("member", "ghost")).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });

  it("disconnect requires ADMIN and soft-deletes", async () => {
    const r = await ctx.service.connectRepository("member", "proj1", { provider: "GITHUB", url: "https://github.com/acme/api" }, {});
    await expect(ctx.service.removeRepository("member", r.id, {})).rejects.toMatchObject({
      code: ErrorCode.FORBIDDEN,
    });
    await ctx.service.removeRepository("admin", r.id, {});
    expect(ctx.model.repos[0]!.deletedAt).not.toBeNull();
    const list = await ctx.service.listRepositories("member", "proj1");
    expect(list).toHaveLength(0);
  });
});

/** github fake: returns metadata for acme/api, otherwise throws with the given status. */
function fakeGitHub(status = 404): GitHubClient {
  return {
    async getRepo(owner, repo, token) {
      if (!token) throw new GitHubApiError(401, "no token");
      if (owner === "acme" && repo === "api") {
        return { fullName: "acme/api", defaultBranch: "trunk", private: true, externalId: "12345" };
      }
      throw new GitHubApiError(status, `GitHub ${status}`);
    },
  };
}

describe("RepositoriesService.validateRepository", () => {
  function setupValidate(opts: { token: string | null; github?: GitHubClient }) {
    const model = new Model();
    model.memberships.push({ userId: "member", orgId: "orgA", role: MembershipRole.MEMBER });
    const service = new RepositoriesService(fakeRepo(model), fakePrisma(model), log, {
      github: opts.github ?? fakeGitHub(),
      resolveGithubToken: async () => opts.token,
    });
    return { model, service };
  }

  it("validates against GitHub, refreshes branch/externalId, stamps lastSyncedAt, audits", async () => {
    const { model, service } = setupValidate({ token: "ghp_x" });
    const r = await service.connectRepository("member", "proj1", { provider: "GITHUB", url: "https://github.com/acme/api" }, {});
    const res = await service.validateRepository("member", r.id, {});
    expect(res.github).toEqual({ fullName: "acme/api", defaultBranch: "trunk", private: true });
    expect(res.repository.defaultBranch).toBe("trunk");
    expect(res.repository.externalId).toBe("12345");
    expect(res.repository.lastSyncedAt).not.toBeNull();
    expect(model.audits).toContain(AuditAction.RepositoryValidated);
  });

  it("returns 409 CONFLICT when no token is configured", async () => {
    const { service } = setupValidate({ token: null });
    const r = await service.connectRepository("member", "proj1", { provider: "GITHUB", url: "https://github.com/acme/api" }, {});
    await expect(service.validateRepository("member", r.id, {})).rejects.toMatchObject({
      code: ErrorCode.CONFLICT,
    });
  });

  it("maps GitHub 404 to NOT_FOUND", async () => {
    const { service } = setupValidate({ token: "ghp_x" });
    const r = await service.connectRepository("member", "proj1", { provider: "GITHUB", url: "https://github.com/ghost/repo" }, {});
    await expect(service.validateRepository("member", r.id, {})).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });

  it("maps GitHub 401/403 to UPSTREAM_ERROR", async () => {
    const { service } = setupValidate({ token: "ghp_x", github: fakeGitHub(401) });
    const r = await service.connectRepository("member", "proj1", { provider: "GITHUB", url: "https://github.com/ghost/repo" }, {});
    await expect(service.validateRepository("member", r.id, {})).rejects.toMatchObject({
      code: ErrorCode.UPSTREAM_ERROR,
    });
  });
});

const SUMMARY: GraphSyncResult = {
  filesScanned: 3,
  filesChanged: 2,
  filesDeleted: 1,
  functionsUpserted: 5,
};

function fakeEvents(sink: EmitInput[]): EventsEmitter {
  return {
    async emit(input) {
      sink.push(input);
    },
    async publishLive() {},
  };
}

function fakeAiEngine(result: GraphSyncResult | null): AiEngineClient {
  return {
    async models() {
      return null;
    },
    async renderPrompt() {
      return { ok: false, kind: "upstream" };
    },
    async complete() {
      return null;
    },
    async embed() {
      return null;
    },
    async runStep() {
      return null;
    },
    async syncGraph() {
      return result;
    },
    async graphSearch() {
      return null;
    },
    async graphCallers() {
      return null;
    },
    async graphCallees() {
      return null;
    },
    async graphImpact() {
      return null;
    },
    async graphOverview() {
      return null;
    },
    async listStacks() {
      return null;
    },
    async classifyStack() {
      return null;
    },
    async judge() {
      return null;
    },
  };
}

describe("RepositoriesService.syncGraph", () => {
  function setupSync(opts: { result: GraphSyncResult | null; aiEngine?: AiEngineClient }) {
    const model = new Model();
    model.memberships.push({ userId: "member", orgId: "orgA", role: MembershipRole.MEMBER });
    const events: EmitInput[] = [];
    const deps = {
      aiEngine: opts.aiEngine ?? fakeAiEngine(opts.result),
      events: fakeEvents(events),
    };
    const service = new RepositoriesService(fakeRepo(model), fakePrisma(model), log, deps);
    return { model, service, events };
  }

  it("syncs, emits GraphUpdated with the summary, and returns it", async () => {
    const { service, events } = setupSync({ result: SUMMARY });
    const r = await service.connectRepository("member", "proj1", { provider: "GITHUB", url: "https://github.com/acme/api" }, {});
    const summary = await service.syncGraph("member", r.id, {});
    expect(summary).toEqual(SUMMARY);
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe("GraphUpdated");
    expect(events[0]!.projectId).toBe("proj1");
    expect(events[0]!.payload).toMatchObject({ repositoryId: r.id, filesChanged: 2 });
  });

  it("blocks a non-member (403)", async () => {
    const { service } = setupSync({ result: SUMMARY });
    const r = await service.connectRepository("member", "proj1", { provider: "GITHUB", url: "https://github.com/acme/api" }, {});
    await expect(service.syncGraph("stranger", r.id, {})).rejects.toMatchObject({
      code: ErrorCode.CROSS_TENANT,
    });
  });

  it("returns UPSTREAM_ERROR when ai-engine is unreachable", async () => {
    const { service } = setupSync({ result: null });
    const r = await service.connectRepository("member", "proj1", { provider: "GITHUB", url: "https://github.com/acme/api" }, {});
    await expect(service.syncGraph("member", r.id, {})).rejects.toMatchObject({
      code: ErrorCode.UPSTREAM_ERROR,
    });
  });

  it("errors when graph sync is not configured (no aiEngine)", async () => {
    const model = new Model();
    model.memberships.push({ userId: "member", orgId: "orgA", role: MembershipRole.MEMBER });
    const service = new RepositoriesService(fakeRepo(model), fakePrisma(model), log);
    const r = await service.connectRepository("member", "proj1", { provider: "GITHUB", url: "https://github.com/acme/api" }, {});
    await expect(service.syncGraph("member", r.id, {})).rejects.toMatchObject({
      code: ErrorCode.INTERNAL,
    });
  });
});

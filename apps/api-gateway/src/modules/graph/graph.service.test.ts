import { beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorCode } from "@rudra/shared";
import { MembershipRole, type PrismaClient } from "@rudra/db";
import type { AiEngineClient, GraphOverview } from "../../lib/ai-engine.client.js";
import type { GraphCache } from "../../lib/graph-cache.js";
import { GraphService } from "./graph.service.js";
import type { GraphRepository } from "./graph.repository.js";

const OVERVIEW: GraphOverview = {
  files: 3,
  functions: 12,
  calls: 20,
  topFunctions: [{ signatureId: "sig1", name: "handler", callers: 5 }],
};

/** Passthrough cache: exercises the service (authz, mapping, UPSTREAM) without Redis. */
function passthroughCache(): GraphCache {
  return {
    async wrap<T>(_projectId: string, _suffix: string, compute: () => Promise<T>): Promise<T> {
      return compute();
    },
    async bump() {},
    async version() {
      return 0;
    },
  } as unknown as GraphCache;
}

function fakeRepo(orgByProject: Record<string, string>): GraphRepository {
  return {
    async findProjectOrgId(projectId: string) {
      return orgByProject[projectId] ?? null;
    },
  } as unknown as GraphRepository;
}

function fakePrisma(role: MembershipRole | null): PrismaClient {
  return {
    membership: {
      findUnique: async () => (role ? { id: "m", role } : null),
    },
  } as unknown as PrismaClient;
}

function fakeAiEngine(overrides: Partial<AiEngineClient>): AiEngineClient {
  const base: AiEngineClient = {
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
      return null;
    },
    async graphSearch() {
      return { results: [] };
    },
    async graphCallers() {
      return { functions: [] };
    },
    async graphCallees() {
      return { functions: [] };
    },
    async graphImpact() {
      return { functions: [] };
    },
    async graphOverview() {
      return OVERVIEW;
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
  return { ...base, ...overrides };
}

function makeService(opts: {
  role?: MembershipRole | null;
  aiEngine?: AiEngineClient;
}): GraphService {
  return new GraphService(
    fakeRepo({ proj1: "orgA" }),
    fakePrisma(opts.role === undefined ? MembershipRole.MEMBER : opts.role),
    opts.aiEngine ?? fakeAiEngine({}),
    passthroughCache(),
  );
}

describe("GraphService", () => {
  let service: GraphService;
  beforeEach(() => {
    service = makeService({});
  });

  it("returns the overview for a member", async () => {
    const res = await service.overview("member", "proj1");
    expect(res).toEqual(OVERVIEW);
  });

  it("passes q and limit through to ai-engine on search", async () => {
    const graphSearch = vi.fn(async () => ({ results: [{ kind: "function", id: "s", name: "f", path: null }] }));
    const svc = makeService({ aiEngine: fakeAiEngine({ graphSearch }) });
    await svc.search("member", "proj1", "handler", 25);
    expect(graphSearch).toHaveBeenCalledWith("proj1", "handler", 25);
  });

  it("blocks a non-member (403 CROSS_TENANT)", async () => {
    const svc = makeService({ role: null });
    await expect(svc.overview("stranger", "proj1")).rejects.toMatchObject({
      code: ErrorCode.CROSS_TENANT,
    });
  });

  it("returns 404 for an unknown project", async () => {
    await expect(service.overview("member", "ghost")).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });

  it("maps an unreachable ai-engine to UPSTREAM_ERROR", async () => {
    const svc = makeService({ aiEngine: fakeAiEngine({ async graphOverview() { return null; } }) });
    await expect(svc.overview("member", "proj1")).rejects.toMatchObject({
      code: ErrorCode.UPSTREAM_ERROR,
    });
  });
});

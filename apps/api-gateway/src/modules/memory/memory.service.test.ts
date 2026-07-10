import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient, SourceType } from "@rudra/db";
import { createLogger, ErrorCode } from "@rudra/shared";
import type { AiEngineClient } from "../../lib/ai-engine.client.js";
import { MemoryService } from "./memory.service.js";
import type { MemoryRepository, SearchRow, UpsertVectorData } from "./memory.repository.js";

const log = createLogger("test", "error");

function sha(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

interface Store {
  hashes: Map<string, string>; // natural key → contentHash
  upserts: UpsertVectorData[];
  searchRows: SearchRow[];
}

function key(projectId: string, sourceType: SourceType, sourceId: string, model: string): string {
  return `${projectId}|${sourceType}|${sourceId}|${model}`;
}

function fakeRepo(store: Store): MemoryRepository {
  const repo: Partial<MemoryRepository> = {
    async findProjectOrgId(projectId) {
      return projectId === "prj1" ? "org1" : null;
    },
    async findExistingHash(projectId, sourceType, sourceId, model) {
      return store.hashes.get(key(projectId, sourceType, sourceId, model)) ?? null;
    },
    async upsertVector(data) {
      store.upserts.push(data);
      store.hashes.set(key(data.projectId, data.sourceType, data.sourceId, data.model), data.contentHash);
    },
    async search() {
      return store.searchRows;
    },
  };
  return repo as MemoryRepository;
}

function fakePrisma(role: string | null): PrismaClient {
  return {
    membership: { findUnique: async () => (role ? { role } : null) },
  } as unknown as PrismaClient;
}

function fakeAiEngine(embed: AiEngineClient["embed"]): AiEngineClient {
  return {
    async models() {
      return { providers: ["mock"], default: "mock" };
    },
    async renderPrompt() {
      return { ok: false, kind: "upstream" };
    },
    async complete() {
      return null;
    },
    embed,
    async runStep() {
      return null;
    },
    async syncGraph() {
      return null;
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

function newStore(): Store {
  return { hashes: new Map(), upserts: [], searchRows: [] };
}

describe("MemoryService.index", () => {
  it("embeds and upserts new items", async () => {
    const store = newStore();
    const embed = vi.fn(async (input: { texts: string[] }) => ({
      model: "mock",
      provider: "mock",
      dim: 3,
      vectors: input.texts.map(() => [0.1, 0.2, 0.3]),
    }));
    const service = new MemoryService(fakeRepo(store), fakePrisma("MEMBER"), fakeAiEngine(embed), log, "mock");

    const res = await service.index("user1", "prj1", {
      items: [
        { sourceType: "DOC", sourceId: "readme", content: "hello world" },
        { sourceType: "CODE", sourceId: "a.ts", content: "export const x = 1" },
      ],
    });

    expect(res).toEqual({ indexed: 2, skipped: 0 });
    expect(store.upserts).toHaveLength(2);
    expect(embed).toHaveBeenCalledTimes(1);
  });

  it("skips unchanged content (contentHash match) without re-embedding", async () => {
    const store = newStore();
    store.hashes.set(key("prj1", "DOC" as SourceType, "readme", "mock"), sha("hello world"));
    const embed = vi.fn(async () => ({ model: "mock", provider: "mock", dim: 3, vectors: [[0, 0, 0]] }));
    const service = new MemoryService(fakeRepo(store), fakePrisma("MEMBER"), fakeAiEngine(embed), log, "mock");

    const res = await service.index("user1", "prj1", {
      items: [{ sourceType: "DOC", sourceId: "readme", content: "hello world" }],
    });

    expect(res).toEqual({ indexed: 0, skipped: 1 });
    expect(embed).not.toHaveBeenCalled();
    expect(store.upserts).toHaveLength(0);
  });

  it("re-embeds when content changes", async () => {
    const store = newStore();
    store.hashes.set(key("prj1", "DOC" as SourceType, "readme", "mock"), sha("old content"));
    const embed = vi.fn(async () => ({ model: "mock", provider: "mock", dim: 3, vectors: [[1, 1, 1]] }));
    const service = new MemoryService(fakeRepo(store), fakePrisma("MEMBER"), fakeAiEngine(embed), log, "mock");

    const res = await service.index("user1", "prj1", {
      items: [{ sourceType: "DOC", sourceId: "readme", content: "new content" }],
    });

    expect(res).toEqual({ indexed: 1, skipped: 0 });
    expect(embed).toHaveBeenCalledTimes(1);
  });

  it("throws UPSTREAM_ERROR when ai-engine is unavailable", async () => {
    const store = newStore();
    const service = new MemoryService(
      fakeRepo(store),
      fakePrisma("MEMBER"),
      fakeAiEngine(async () => null),
      log,
      "mock",
    );

    await expect(
      service.index("user1", "prj1", {
        items: [{ sourceType: "DOC", sourceId: "readme", content: "x" }],
      }),
    ).rejects.toMatchObject({ code: ErrorCode.UPSTREAM_ERROR });
  });

  it("blocks a non-member (cross-tenant)", async () => {
    const store = newStore();
    const service = new MemoryService(
      fakeRepo(store),
      fakePrisma(null),
      fakeAiEngine(async () => null),
      log,
      "mock",
    );

    await expect(
      service.index("intruder", "prj1", {
        items: [{ sourceType: "DOC", sourceId: "readme", content: "x" }],
      }),
    ).rejects.toMatchObject({ code: ErrorCode.CROSS_TENANT });
  });
});

describe("MemoryService.search", () => {
  it("embeds the query and maps rows to hits with snippets", async () => {
    const store = newStore();
    store.searchRows = [
      { sourceType: "DOC" as SourceType, sourceId: "readme", content: "a".repeat(500), score: 0.91 },
    ];
    const embed = vi.fn(async () => ({ model: "mock", provider: "mock", dim: 3, vectors: [[0, 0, 0]] }));
    const service = new MemoryService(fakeRepo(store), fakePrisma("MEMBER"), fakeAiEngine(embed), log, "mock");

    const res = await service.search("user1", "prj1", { q: "hello", limit: 10 });

    expect(res.nextCursor).toBeNull();
    expect(res.data).toHaveLength(1);
    expect(res.data[0]!.score).toBeCloseTo(0.91);
    expect(res.data[0]!.snippet.length).toBe(200);
    expect(embed).toHaveBeenCalledTimes(1);
  });
});

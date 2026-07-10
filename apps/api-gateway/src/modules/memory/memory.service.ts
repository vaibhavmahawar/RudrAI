import { createHash } from "node:crypto";
import { MembershipRole, type PrismaClient, type SourceType } from "@rudra/db";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import type { AiEngineClient } from "../../lib/ai-engine.client.js";
import type { MemoryRepository } from "./memory.repository.js";
import type { IndexMemoryRequest, SearchQuery } from "./memory.schema.js";

export interface IndexResult {
  indexed: number;
  skipped: number;
}

export interface SearchHit {
  sourceType: SourceType;
  sourceId: string;
  score: number;
  snippet: string;
}

export interface SearchResult {
  data: SearchHit[];
  nextCursor: null;
}

const SNIPPET_LEN = 200;

function contentHash(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

/**
 * Semantic memory (Level 8 §5). Vectors are produced by ai-engine (Mock offline) and stored by the
 * gateway (Prisma owns Postgres — M8 §2/D1). Indexing is idempotent via contentHash: unchanged
 * content is never re-embedded. Retrieval is project-scoped HNSW cosine ANN.
 */
export class MemoryService {
  constructor(
    private readonly repo: MemoryRepository,
    private readonly prisma: PrismaClient,
    private readonly aiEngine: AiEngineClient,
    private readonly log: Logger,
    /** Embedding model id; `mock` yields deterministic 1536-dim vectors with no network (M8 §D4). */
    private readonly model = "mock",
  ) {}

  /** FR-3: upsert embeddings, skipping items whose content is unchanged (contentHash match). */
  async index(userId: string, projectId: string, input: IndexMemoryRequest): Promise<IndexResult> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);

    const hashed = input.items.map((item) => ({ ...item, hash: contentHash(item.content) }));

    const toEmbed: typeof hashed = [];
    for (const item of hashed) {
      const existing = await this.repo.findExistingHash(
        projectId,
        item.sourceType,
        item.sourceId,
        this.model,
      );
      if (existing === item.hash) continue; // unchanged — skip re-embedding
      toEmbed.push(item);
    }

    if (toEmbed.length === 0) {
      return { indexed: 0, skipped: hashed.length };
    }

    const embedding = await this.aiEngine.embed({
      model: this.model,
      texts: toEmbed.map((item) => item.content),
    });
    if (!embedding) {
      throw new AppError(ErrorCode.UPSTREAM_ERROR, "The AI engine is unavailable.");
    }

    for (const [i, item] of toEmbed.entries()) {
      const vector = embedding.vectors[i];
      if (!vector) {
        throw new AppError(ErrorCode.UPSTREAM_ERROR, "Embedding count did not match input.");
      }
      await this.repo.upsertVector({
        projectId,
        sourceType: item.sourceType,
        sourceId: item.sourceId,
        model: this.model,
        dim: embedding.dim || vector.length,
        contentHash: item.hash,
        content: item.content,
        vector,
      });
    }

    this.log.info("memory indexed", {
      projectId,
      actorUserId: userId,
      indexed: toEmbed.length,
      skipped: hashed.length - toEmbed.length,
    });
    return { indexed: toEmbed.length, skipped: hashed.length - toEmbed.length };
  }

  /** FR-4: embed the query, then HNSW cosine ANN scoped to the project. */
  async search(userId: string, projectId: string, query: SearchQuery): Promise<SearchResult> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);

    const embedding = await this.aiEngine.embed({ model: this.model, texts: [query.q] });
    const vector = embedding?.vectors[0];
    if (!vector) {
      throw new AppError(ErrorCode.UPSTREAM_ERROR, "The AI engine is unavailable.");
    }

    const rows = await this.repo.search({
      projectId,
      vector,
      sourceType: query.sourceType,
      limit: query.limit,
    });

    const data: SearchHit[] = rows.map((row) => ({
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      score: Number(row.score),
      snippet: row.content.slice(0, SNIPPET_LEN),
    }));
    return { data, nextCursor: null };
  }

  private async assertProjectRole(
    userId: string,
    projectId: string,
    minRole: MembershipRole,
  ): Promise<string> {
    const orgId = await this.repo.findProjectOrgId(projectId);
    if (!orgId) throw new AppError(ErrorCode.NOT_FOUND, "Project not found.");
    await assertRole(this.prisma, userId, orgId, minRole);
    return orgId;
  }
}

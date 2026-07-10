import { randomUUID } from "node:crypto";
import { type PrismaClient, type SourceType } from "@rudra/db";

export interface UpsertVectorData {
  projectId: string;
  sourceType: SourceType;
  sourceId: string;
  model: string;
  dim: number;
  contentHash: string;
  content: string;
  vector: number[];
}

export interface SearchParams {
  projectId: string;
  vector: number[];
  sourceType?: SourceType;
  limit: number;
}

export interface SearchRow {
  sourceType: SourceType;
  sourceId: string;
  content: string;
  score: number;
}

/** pgvector literal: `[1,2,3]`. Values are finite numbers (from the embedder), never user text. */
function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

/**
 * Data access for semantic memory. The `embedding` column is `Unsupported("vector(1536)")`, so
 * Prisma Client can't read/write it — inserts and ANN search use parameterized raw SQL. All
 * user-supplied values are bound as parameters; only the clamped integer `limit` is interpolated.
 */
export class MemoryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findProjectOrgId(projectId: string): Promise<string | null> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { orgId: true },
    });
    return project?.orgId ?? null;
  }

  /** contentHash of the stored row for the natural key, or null if not embedded yet. */
  async findExistingHash(
    projectId: string,
    sourceType: SourceType,
    sourceId: string,
    model: string,
  ): Promise<string | null> {
    const row = await this.prisma.embedding.findUnique({
      where: {
        projectId_sourceType_sourceId_model: { projectId, sourceType, sourceId, model },
      },
      select: { contentHash: true },
    });
    return row?.contentHash ?? null;
  }

  async upsertVector(data: UpsertVectorData): Promise<void> {
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO "Embedding"
         ("id","projectId","sourceType","sourceId","model","dim","contentHash","content","embedding","createdAt","updatedAt")
       VALUES ($1,$2,$3::"SourceType",$4,$5,$6,$7,$8,$9::vector, now(), now())
       ON CONFLICT ("projectId","sourceType","sourceId","model")
       DO UPDATE SET
         "dim" = EXCLUDED."dim",
         "contentHash" = EXCLUDED."contentHash",
         "content" = EXCLUDED."content",
         "embedding" = EXCLUDED."embedding",
         "updatedAt" = now()`,
      randomUUID(),
      data.projectId,
      data.sourceType,
      data.sourceId,
      data.model,
      data.dim,
      data.contentHash,
      data.content,
      toVectorLiteral(data.vector),
    );
  }

  async search(params: SearchParams): Promise<SearchRow[]> {
    const limit = Math.min(Math.max(Math.trunc(params.limit), 1), 50);
    const filter = params.sourceType ? `AND "sourceType" = $3::"SourceType"` : "";
    const sql = `SELECT "sourceType", "sourceId", "content", 1 - ("embedding" <=> $1::vector) AS score
       FROM "Embedding"
       WHERE "projectId" = $2 ${filter}
       ORDER BY "embedding" <=> $1::vector
       LIMIT ${limit}`;
    const vec = toVectorLiteral(params.vector);
    const rows = params.sourceType
      ? await this.prisma.$queryRawUnsafe<SearchRow[]>(sql, vec, params.projectId, params.sourceType)
      : await this.prisma.$queryRawUnsafe<SearchRow[]>(sql, vec, params.projectId);
    return rows;
  }
}

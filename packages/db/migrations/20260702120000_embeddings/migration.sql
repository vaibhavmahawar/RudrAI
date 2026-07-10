-- Ensure pgvector is present (idempotent; init SQL runs it on first DB init, this covers
-- pre-existing volumes so `migrate deploy` is safe). See infra/db/001-extensions.sql.
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "SourceType" AS ENUM ('CODE', 'DOC', 'MESSAGE', 'APISPEC');

-- CreateTable
CREATE TABLE "Embedding" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "sourceType" "SourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "dim" INTEGER NOT NULL,
    "contentHash" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" vector(1536) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Embedding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Embedding_projectId_sourceType_idx" ON "Embedding"("projectId", "sourceType");

-- CreateIndex
CREATE UNIQUE INDEX "Embedding_projectId_sourceType_sourceId_model_key" ON "Embedding"("projectId", "sourceType", "sourceId", "model");

-- CreateIndex (HNSW cosine ANN — raw SQL, Prisma has no vector index type; Level 5 §7)
CREATE INDEX "Embedding_embedding_hnsw" ON "Embedding" USING hnsw ("embedding" vector_cosine_ops) WITH (m = 16, ef_construction = 64);

-- AddForeignKey
ALTER TABLE "Embedding" ADD CONSTRAINT "Embedding_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

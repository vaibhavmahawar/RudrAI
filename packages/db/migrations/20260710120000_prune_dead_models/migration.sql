-- Prune dead models left over from removed features (repositories, integrations, prompts registry,
-- semantic memory/embeddings, evaluations). The Prompt registry is superseded by the ai-engine
-- prompt library; RunStep.promptId was never bound.

-- DropForeignKey
ALTER TABLE "Embedding" DROP CONSTRAINT "Embedding_projectId_fkey";

-- DropForeignKey
ALTER TABLE "EvalResult" DROP CONSTRAINT "EvalResult_runId_fkey";

-- DropForeignKey
ALTER TABLE "EvalResult" DROP CONSTRAINT "EvalResult_suiteId_fkey";

-- DropForeignKey
ALTER TABLE "EvalSuite" DROP CONSTRAINT "EvalSuite_projectId_fkey";

-- DropForeignKey
ALTER TABLE "Integration" DROP CONSTRAINT "Integration_projectId_fkey";

-- DropForeignKey
ALTER TABLE "Repository" DROP CONSTRAINT "Repository_projectId_fkey";

-- DropForeignKey
ALTER TABLE "RunStep" DROP CONSTRAINT "RunStep_promptId_fkey";

-- AlterTable
ALTER TABLE "RunStep" DROP COLUMN "promptId";

-- DropTable
DROP TABLE "Embedding";

-- DropTable
DROP TABLE "EvalResult";

-- DropTable
DROP TABLE "EvalSuite";

-- DropTable
DROP TABLE "Integration";

-- DropTable
DROP TABLE "Prompt";

-- DropTable
DROP TABLE "Repository";

-- DropEnum
DROP TYPE "RepoProvider";

-- DropEnum
DROP TYPE "SourceType";

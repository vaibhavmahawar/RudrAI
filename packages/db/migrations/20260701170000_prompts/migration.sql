-- CreateEnum
CREATE TYPE "RoleType" AS ENUM ('PLANNER', 'ARCHITECT', 'BACKEND', 'FRONTEND', 'QA', 'SECURITY', 'DOCS', 'DEVOPS');

-- CreateTable
CREATE TABLE "Prompt" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "roleType" "RoleType",
    "content" TEXT NOT NULL,
    "variables" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Prompt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Prompt_key_idx" ON "Prompt"("key");

-- CreateIndex
CREATE UNIQUE INDEX "Prompt_key_version_key" ON "Prompt"("key", "version");

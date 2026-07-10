-- Enable required Postgres extensions before the first Prisma migration.
-- pgvector powers semantic memory (ADR-0005 / Level 5 §7). Runs on first DB init.
CREATE EXTENSION IF NOT EXISTS vector;

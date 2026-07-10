// Re-exports the generated Prisma client + a lazily-instantiated singleton.
// Run `pnpm --filter @rudra/db generate` to produce ./generated/client.
export * from "../generated/client/index.js";
import { PrismaClient } from "../generated/client/index.js";

let prisma: PrismaClient | undefined;

/** Shared PrismaClient singleton (avoids exhausting connections in dev/hot-reload). */
export function getPrisma(): PrismaClient {
  if (!prisma) {
    prisma = new PrismaClient();
  }
  return prisma;
}

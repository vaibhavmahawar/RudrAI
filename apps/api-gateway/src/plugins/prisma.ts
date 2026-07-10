import type { FastifyInstance } from "fastify";
import { getPrisma, type PrismaClient } from "@rudra/db";

declare module "fastify" {
  interface FastifyInstance {
    prisma: PrismaClient;
  }
}

/**
 * Decorates the app with a Prisma client. Tests may pass their own client; otherwise the
 * shared singleton is used (Level 4 §4 repository layer talks to this).
 */
export function registerPrisma(app: FastifyInstance, prisma?: PrismaClient): PrismaClient {
  const client = prisma ?? getPrisma();
  app.decorate("prisma", client);
  return client;
}

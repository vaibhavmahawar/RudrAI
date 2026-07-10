import type { FastifyInstance } from "fastify";
import type { Logger } from "@rudra/shared";

/**
 * Perf-budget observability (Milestone 29). Logs a warning when a request's handling time exceeds
 * the budget. Never blocks — it just surfaces latency regressions in the logs so budgets (Level 13)
 * can be tracked over time.
 */
export function registerPerfBudget(app: FastifyInstance, budgetMs: number, log: Logger): void {
  app.addHook("onResponse", async (request, reply) => {
    const ms = reply.elapsedTime;
    if (ms > budgetMs) {
      log.warn("perf budget exceeded", {
        method: request.method,
        url: request.url,
        ms: Math.round(ms),
        budgetMs,
        statusCode: reply.statusCode,
      });
    }
  });
}

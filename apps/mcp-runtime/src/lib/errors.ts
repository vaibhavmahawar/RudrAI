import type { FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";

/**
 * Canonical error envelope for the internal API (mirrors api-gateway). mcp-runtime is internal-only,
 * so messages may be slightly more descriptive, but never leak secrets or stack traces.
 */
export function registerErrorHandler(app: FastifyInstance, log: Logger): void {
  app.setErrorHandler((err, request, reply) => {
    const requestId = request.id;

    if (err instanceof AppError) {
      return reply.status(err.httpStatus).send(err.toEnvelope(requestId));
    }
    if (err instanceof ZodError) {
      const details = err.issues.map((issue) => ({
        field: issue.path.join("."),
        issue: issue.message,
      }));
      const mapped = new AppError(ErrorCode.VALIDATION_FAILED, "Validation failed", details);
      return reply.status(mapped.httpStatus).send(mapped.toEnvelope(requestId));
    }

    log.error("unhandled error", { requestId, err: err.message });
    const mapped = new AppError(ErrorCode.INTERNAL, "Internal server error.");
    return reply.status(mapped.httpStatus).send(mapped.toEnvelope(requestId));
  });
}

import type { FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";

interface HttpishError {
  statusCode?: number;
  code?: string;
}

/**
 * Single place that turns thrown errors into the canonical error envelope (Level 6 §2).
 * Clients switch on `code`, never on `message`. Passwords/secrets are never echoed here.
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

    const status = (err as HttpishError).statusCode;
    if (status === 429) {
      const mapped = new AppError(ErrorCode.RATE_LIMITED, "Too many requests, slow down.");
      return reply.status(429).send(mapped.toEnvelope(requestId));
    }
    if (status === 413) {
      // Body-size limit (Milestone 29). Keep the 413 status but a canonical envelope.
      const mapped = new AppError(ErrorCode.BAD_REQUEST, "Request body too large.");
      return reply.status(413).send(mapped.toEnvelope(requestId));
    }
    if (status === 400) {
      const mapped = new AppError(ErrorCode.BAD_REQUEST, "Malformed request.");
      return reply.status(400).send(mapped.toEnvelope(requestId));
    }

    log.error("unhandled error", { requestId, err: err.message });
    const mapped = new AppError(ErrorCode.INTERNAL, "Internal server error.");
    return reply.status(mapped.httpStatus).send(mapped.toEnvelope(requestId));
  });

  // Unknown routes get the same canonical envelope (Level 6 §2) instead of Fastify's default shape.
  app.setNotFoundHandler((request, reply) => {
    const mapped = new AppError(ErrorCode.NOT_FOUND, "Route not found.");
    return reply.status(mapped.httpStatus).send(mapped.toEnvelope(request.id));
  });
}

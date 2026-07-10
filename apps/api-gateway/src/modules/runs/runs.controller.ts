import type { FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@rudra/db";
import type Redis from "ioredis";
import type { Logger } from "@rudra/shared";
import { streamRun } from "../../lib/sse.js";
import type { RunsService } from "./runs.service.js";
import { approvalDecisionSchema, approvalsQuerySchema, startRunSchema } from "./runs.schema.js";

interface ProjectParams {
  projectId: string;
}
interface RunParams {
  runId: string;
}
interface StepParams {
  runId: string;
  stepId: string;
}
interface PreviewRepairParams {
  projectId: string;
  runId: string;
}
interface ApprovalParams {
  approvalId: string;
}

export interface StreamDeps {
  redis: Redis;
  prisma: PrismaClient;
  log: Logger;
}

function parseLastEventId(header: string | string[] | undefined): number | undefined {
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export function makeRunsController(service: RunsService, stream: StreamDeps) {
  return {
    async start(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const input = startRunSchema.parse(request.body);
      const result = await service.startRun(request.session!.userId, projectId, input);
      await reply.status(202).send(result);
    },

    async list(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const runs = await service.listRuns(request.session!.userId, projectId);
      await reply.status(200).send({ runs });
    },

    async get(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { runId } = request.params as RunParams;
      const run = await service.getRun(request.session!.userId, runId);
      await reply.status(200).send(run);
    },

    async steps(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { runId } = request.params as RunParams;
      const steps = await service.listSteps(request.session!.userId, runId);
      await reply.status(200).send({ steps });
    },

    async step(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { runId, stepId } = request.params as StepParams;
      const step = await service.getStep(request.session!.userId, runId, stepId);
      await reply.status(200).send(step);
    },

    async cancel(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { runId } = request.params as RunParams;
      const run = await service.cancelRun(request.session!.userId, runId);
      await reply.status(200).send(run);
    },

    async repairPreview(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId, runId } = request.params as PreviewRepairParams;
      const preview = await service.repairPreview(request.session!.userId, projectId, runId);
      await reply.status(200).send(preview);
    },

    async listApprovals(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const { status } = approvalsQuerySchema.parse(request.query);
      const approvals = await service.listApprovals(request.session!.userId, projectId, status);
      await reply.status(200).send({ approvals });
    },

    async decideApproval(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { approvalId } = request.params as ApprovalParams;
      const input = approvalDecisionSchema.parse(request.body);
      const approval = await service.decideApproval(request.session!.userId, approvalId, input);
      await reply.status(200).send(approval);
    },

    async streamRun(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { runId } = request.params as RunParams;
      // Access check runs before we hijack the reply, so failures use the normal error envelope.
      await service.assertRunAccess(request.session!.userId, runId);

      reply.hijack();
      const raw = reply.raw;
      raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      raw.write(": connected\n\n");

      await streamRun({
        raw,
        redis: stream.redis,
        prisma: stream.prisma,
        runId,
        lastEventId: parseLastEventId(request.headers["last-event-id"]),
        log: stream.log,
      });
    },
  };
}

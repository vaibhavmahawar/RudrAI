import type { FastifyReply, FastifyRequest } from "fastify";
import type { GraphService } from "./graph.service.js";
import { graphImpactQuerySchema, graphSearchQuerySchema } from "./graph.schema.js";

interface ProjectParams {
  projectId: string;
}
interface FunctionParams {
  projectId: string;
  signatureId: string;
}

export function makeGraphController(service: GraphService) {
  return {
    async search(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const { q, limit } = graphSearchQuerySchema.parse(request.query);
      const result = await service.search(request.session!.userId, projectId, q, limit);
      await reply.status(200).send(result);
    },

    async callers(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId, signatureId } = request.params as FunctionParams;
      const result = await service.callers(request.session!.userId, projectId, signatureId);
      await reply.status(200).send(result);
    },

    async callees(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId, signatureId } = request.params as FunctionParams;
      const result = await service.callees(request.session!.userId, projectId, signatureId);
      await reply.status(200).send(result);
    },

    async impact(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId, signatureId } = request.params as FunctionParams;
      const { depth } = graphImpactQuerySchema.parse(request.query);
      const result = await service.impact(request.session!.userId, projectId, signatureId, depth);
      await reply.status(200).send(result);
    },

    async overview(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const result = await service.overview(request.session!.userId, projectId);
      await reply.status(200).send(result);
    },
  };
}

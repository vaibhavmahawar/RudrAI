import type { FastifyReply, FastifyRequest } from "fastify";
import type { MemoryService } from "./memory.service.js";
import { indexMemorySchema, searchQuerySchema } from "./memory.schema.js";

interface ProjectParams {
  projectId: string;
}

export function makeMemoryController(service: MemoryService) {
  return {
    async index(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const input = indexMemorySchema.parse(request.body);
      const result = await service.index(request.session!.userId, projectId, input);
      await reply.status(200).send(result);
    },

    async search(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const query = searchQuerySchema.parse(request.query);
      const result = await service.search(request.session!.userId, projectId, query);
      await reply.status(200).send(result);
    },
  };
}

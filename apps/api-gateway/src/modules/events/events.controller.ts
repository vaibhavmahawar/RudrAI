import type { FastifyReply, FastifyRequest } from "fastify";
import type { EventsService } from "./events.service.js";
import { listEventsQuerySchema } from "./events.schema.js";

interface ProjectParams {
  projectId: string;
}

export function makeEventsController(service: EventsService) {
  return {
    async list(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const query = listEventsQuerySchema.parse(request.query);
      const feed = await service.listForProject(request.session!.userId, projectId, query);
      await reply.status(200).send(feed);
    },
  };
}

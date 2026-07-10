import type { FastifyReply, FastifyRequest } from "fastify";
import type { DashboardService } from "./dashboard.service.js";

interface ProjectParams {
  projectId: string;
}

/** Thin HTTP layer for the project Dashboard (M27); membership is enforced in the service. */
export function makeDashboardController(service: DashboardService) {
  return {
    async summary(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const result = await service.getSummary(request.session!.userId, projectId);
      await reply.status(200).send(result);
    },
  };
}

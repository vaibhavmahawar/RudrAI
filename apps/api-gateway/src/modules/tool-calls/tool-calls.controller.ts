import type { FastifyReply, FastifyRequest } from "fastify";
import type { ToolCallsService } from "./tool-calls.service.js";

interface StepParams {
  stepId: string;
}

export function makeToolCallsController(service: ToolCallsService) {
  return {
    async list(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { stepId } = request.params as StepParams;
      const toolCalls = await service.listForStep(request.session!.userId, stepId);
      await reply.status(200).send({ toolCalls });
    },
  };
}

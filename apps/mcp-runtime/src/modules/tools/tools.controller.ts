import type { FastifyReply, FastifyRequest } from "fastify";
import type { ToolExecutor } from "../../execution/executor.js";
import type { ToolRegistry } from "../../registry/index.js";
import { toToolInfo } from "../../registry/types.js";
import { runToolSchema } from "./tools.schema.js";

export function makeToolsController(registry: ToolRegistry, executor: ToolExecutor) {
  return {
    async list(_request: FastifyRequest, reply: FastifyReply): Promise<void> {
      await reply.status(200).send({ tools: registry.list().map(toToolInfo) });
    },

    async run(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const input = runToolSchema.parse(request.body);
      const result = await executor.run(input);
      await reply.status(200).send(result);
    },
  };
}

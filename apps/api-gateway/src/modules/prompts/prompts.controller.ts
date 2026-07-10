import type { FastifyReply, FastifyRequest } from "fastify";
import { AppError, ErrorCode } from "@rudra/shared";
import type { PromptsService } from "./prompts.service.js";
import { createPromptSchema, renderPromptSchema } from "./prompts.schema.js";

interface KeyParams {
  key: string;
}
interface KeyVersionParams {
  key: string;
  version: string;
}

/** Thin HTTP layer; the registry is global (no org scoping) so routes only require a session. */
export function makePromptsController(service: PromptsService) {
  return {
    async list(_request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const prompts = await service.listKeys();
      await reply.status(200).send({ prompts });
    },

    async versions(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { key } = request.params as KeyParams;
      const versions = await service.listVersions(key);
      await reply.status(200).send({ versions });
    },

    async getActive(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { key } = request.params as KeyParams;
      const prompt = await service.getActive(key);
      await reply.status(200).send(prompt);
    },

    async create(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const input = createPromptSchema.parse(request.body);
      const prompt = await service.createVersion(request.session!.userId, input, { ip: request.ip });
      await reply.status(201).send(prompt);
    },

    async activate(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { key, version } = request.params as KeyVersionParams;
      const parsed = Number(version);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new AppError(ErrorCode.BAD_REQUEST, "Version must be a positive integer.");
      }
      const prompt = await service.activate(request.session!.userId, key, parsed, {
        ip: request.ip,
      });
      await reply.status(200).send(prompt);
    },

    async render(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { key } = request.params as KeyParams;
      const input = renderPromptSchema.parse(request.body ?? {});
      const result = await service.render(key, input);
      await reply.status(200).send(result);
    },
  };
}

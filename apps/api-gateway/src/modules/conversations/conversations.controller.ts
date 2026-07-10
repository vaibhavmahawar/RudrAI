import type { FastifyReply, FastifyRequest } from "fastify";
import type { ConversationsService } from "./conversations.service.js";
import { createConversationSchema } from "./conversations.schema.js";

interface ProjectParams {
  projectId: string;
}
interface ConversationParams {
  conversationId: string;
}

export function makeConversationsController(service: ConversationsService) {
  return {
    async list(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const conversations = await service.listConversations(request.session!.userId, projectId);
      await reply.status(200).send({ conversations });
    },

    async create(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const input = createConversationSchema.parse(request.body ?? {});
      const conversation = await service.createConversation(
        request.session!.userId,
        projectId,
        input,
      );
      await reply.status(201).send(conversation);
    },

    async messages(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { conversationId } = request.params as ConversationParams;
      const messages = await service.listMessages(request.session!.userId, conversationId);
      await reply.status(200).send({ messages });
    },
  };
}

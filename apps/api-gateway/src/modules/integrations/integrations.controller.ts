import type { FastifyReply, FastifyRequest } from "fastify";
import type { RepoProvider } from "@rudra/db";
import type { IntegrationsService } from "./integrations.service.js";
import { providerSchema, setIntegrationSchema } from "./integrations.schema.js";

interface ProjectParams {
  projectId: string;
}
interface ProviderParams {
  projectId: string;
  provider: string;
}

export function makeIntegrationsController(service: IntegrationsService) {
  return {
    async list(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const integrations = await service.listIntegrations(request.session!.userId, projectId);
      await reply.status(200).send({ integrations });
    },

    async set(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId, provider } = request.params as ProviderParams;
      const providerValue = providerSchema.parse(provider) as RepoProvider;
      const { token } = setIntegrationSchema.parse(request.body);
      const integration = await service.setIntegration(
        request.session!.userId,
        projectId,
        providerValue,
        token,
        { ip: request.ip },
      );
      await reply.status(200).send(integration);
    },

    async remove(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId, provider } = request.params as ProviderParams;
      const providerValue = providerSchema.parse(provider) as RepoProvider;
      await service.removeIntegration(request.session!.userId, projectId, providerValue, {
        ip: request.ip,
      });
      await reply.status(204).send();
    },
  };
}

import type { FastifyReply, FastifyRequest } from "fastify";
import type { RepositoriesService } from "./repositories.service.js";
import { connectRepositorySchema } from "./repositories.schema.js";

interface ProjectParams {
  projectId: string;
}
interface RepoParams {
  repositoryId: string;
}

export function makeRepositoriesController(service: RepositoriesService) {
  return {
    async list(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const repositories = await service.listRepositories(request.session!.userId, projectId);
      await reply.status(200).send({ repositories });
    },

    async connect(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const input = connectRepositorySchema.parse(request.body);
      const repository = await service.connectRepository(request.session!.userId, projectId, input, {
        ip: request.ip,
      });
      await reply.status(201).send(repository);
    },

    async remove(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { repositoryId } = request.params as RepoParams;
      await service.removeRepository(request.session!.userId, repositoryId, { ip: request.ip });
      await reply.status(204).send();
    },

    async validate(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { repositoryId } = request.params as RepoParams;
      const result = await service.validateRepository(request.session!.userId, repositoryId, {
        ip: request.ip,
      });
      await reply.status(200).send(result);
    },

    async sync(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { repositoryId } = request.params as RepoParams;
      const summary = await service.syncGraph(request.session!.userId, repositoryId, {
        ip: request.ip,
      });
      await reply.status(200).send(summary);
    },
  };
}

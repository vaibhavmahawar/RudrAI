import type { FastifyReply, FastifyRequest } from "fastify";
import type { ProjectsService } from "./projects.service.js";
import { createProjectSchema, updateProjectSchema } from "./projects.schema.js";

interface OrgParams {
  orgId: string;
}
interface ProjectParams {
  projectId: string;
}

/** Thin HTTP layer; all authorization/tenancy lives in the service (Milestone 3 §3). */
export function makeProjectsController(service: ProjectsService) {
  return {
    async list(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { orgId } = request.params as OrgParams;
      const projects = await service.listProjects(request.session!.userId, orgId);
      await reply.status(200).send({ projects });
    },

    async create(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { orgId } = request.params as OrgParams;
      const input = createProjectSchema.parse(request.body);
      const project = await service.createProject(request.session!.userId, orgId, input, {
        ip: request.ip,
      });
      await reply.status(201).send(project);
    },

    async get(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const project = await service.getProject(request.session!.userId, projectId);
      await reply.status(200).send(project);
    },

    async update(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const input = updateProjectSchema.parse(request.body);
      const project = await service.updateProject(request.session!.userId, projectId, input, {
        ip: request.ip,
      });
      await reply.status(200).send(project);
    },

    async remove(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      await service.deleteProject(request.session!.userId, projectId, { ip: request.ip });
      await reply.status(204).send();
    },
  };
}

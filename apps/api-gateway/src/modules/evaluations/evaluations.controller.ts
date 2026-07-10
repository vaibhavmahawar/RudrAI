import type { FastifyReply, FastifyRequest } from "fastify";
import type { EvaluationsService } from "./evaluations.service.js";
import { createSuiteSchema, evaluateRunSchema, updateSuiteSchema } from "./evaluations.schema.js";

interface ProjectParams {
  projectId: string;
}
interface SuiteParams {
  suiteId: string;
}
interface RunParams {
  runId: string;
}

/** Thin HTTP layer; suites are project-scoped (membership enforced in the service). */
export function makeEvaluationsController(service: EvaluationsService) {
  return {
    async createSuite(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const input = createSuiteSchema.parse(request.body);
      const suite = await service.createSuite(request.session!.userId, projectId, input);
      await reply.status(201).send(suite);
    },

    async listSuites(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const suites = await service.listSuites(request.session!.userId, projectId);
      await reply.status(200).send({ suites });
    },

    async getSuite(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { suiteId } = request.params as SuiteParams;
      const suite = await service.getSuite(request.session!.userId, suiteId);
      await reply.status(200).send(suite);
    },

    async updateSuite(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { suiteId } = request.params as SuiteParams;
      const input = updateSuiteSchema.parse(request.body);
      const suite = await service.updateSuite(request.session!.userId, suiteId, input);
      await reply.status(200).send(suite);
    },

    async evaluateRun(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { runId } = request.params as RunParams;
      const input = evaluateRunSchema.parse(request.body);
      const result = await service.evaluateRun(request.session!.userId, runId, input);
      await reply.status(201).send(result);
    },

    async listRunEvaluations(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { runId } = request.params as RunParams;
      const results = await service.listRunEvaluations(request.session!.userId, runId);
      await reply.status(200).send({ results });
    },

    async listProjectEvaluations(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { projectId } = request.params as ProjectParams;
      const results = await service.listProjectEvaluations(request.session!.userId, projectId);
      await reply.status(200).send({ results });
    },
  };
}

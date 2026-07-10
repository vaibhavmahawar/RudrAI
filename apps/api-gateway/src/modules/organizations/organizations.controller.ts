import type { FastifyReply, FastifyRequest } from "fastify";
import type { OrganizationsService } from "./organizations.service.js";
import { addMemberSchema, changeRoleSchema, updateOrgSchema } from "./organizations.schema.js";

interface OrgParams {
  orgId: string;
}
interface MemberParams {
  orgId: string;
  userId: string;
}

/** Thin HTTP layer; all authorization lives in the service (Milestone 2 §3). */
export function makeOrganizationsController(service: OrganizationsService) {
  return {
    async listMyOrgs(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const orgs = await service.listMyOrgs(request.session!.userId);
      await reply.status(200).send({ organizations: orgs });
    },

    async getOrg(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { orgId } = request.params as OrgParams;
      const org = await service.getOrg(request.session!.userId, orgId);
      await reply.status(200).send(org);
    },

    async updateOrg(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { orgId } = request.params as OrgParams;
      const input = updateOrgSchema.parse(request.body);
      const org = await service.updateOrg(request.session!.userId, orgId, input, { ip: request.ip });
      await reply.status(200).send(org);
    },

    async listMembers(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { orgId } = request.params as OrgParams;
      const members = await service.listMembers(request.session!.userId, orgId);
      await reply.status(200).send({ members });
    },

    async addMember(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { orgId } = request.params as OrgParams;
      const input = addMemberSchema.parse(request.body);
      const member = await service.addMember(request.session!.userId, orgId, input, {
        ip: request.ip,
      });
      await reply.status(201).send(member);
    },

    async changeRole(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { orgId, userId } = request.params as MemberParams;
      const input = changeRoleSchema.parse(request.body);
      const member = await service.changeRole(request.session!.userId, orgId, userId, input, {
        ip: request.ip,
      });
      await reply.status(200).send(member);
    },

    async removeMember(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const { orgId, userId } = request.params as MemberParams;
      await service.removeMember(request.session!.userId, orgId, userId, { ip: request.ip });
      await reply.status(204).send();
    },
  };
}

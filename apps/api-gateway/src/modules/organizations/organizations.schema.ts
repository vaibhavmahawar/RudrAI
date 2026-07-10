import { z } from "zod";

/** PATCH /orgs/:orgId */
export const updateOrgSchema = z.object({
  name: z.string().min(1).max(120),
});
export type UpdateOrgRequest = z.infer<typeof updateOrgSchema>;

/** POST /orgs/:orgId/members — add an existing user by email (invites deferred, §2 scope note). */
export const addMemberSchema = z.object({
  email: z.string().email(),
});
export type AddMemberRequest = z.infer<typeof addMemberSchema>;

/** PATCH /orgs/:orgId/members/:userId */
export const changeRoleSchema = z.object({
  role: z.enum(["OWNER", "ADMIN", "MEMBER"]),
});
export type ChangeRoleRequest = z.infer<typeof changeRoleSchema>;

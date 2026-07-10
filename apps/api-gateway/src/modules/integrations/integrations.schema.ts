import { z } from "zod";

/** PUT /projects/:projectId/integrations/:provider */
export const setIntegrationSchema = z.object({
  token: z.string().min(1, "Token is required").max(500),
});
export type SetIntegrationRequest = z.infer<typeof setIntegrationSchema>;

/** Path param — only GITHUB is supported in v1. */
export const providerSchema = z.enum(["GITHUB"]);

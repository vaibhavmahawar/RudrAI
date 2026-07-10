import { z } from "zod";

/** POST /projects/:projectId/repositories */
export const connectRepositorySchema = z.object({
  provider: z.enum(["GITHUB"]).default("GITHUB"),
  url: z.string().url().max(500),
  defaultBranch: z.string().min(1).max(120).optional(),
});
export type ConnectRepositoryRequest = z.infer<typeof connectRepositorySchema>;

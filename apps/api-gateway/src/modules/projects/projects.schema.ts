import { z } from "zod";

/** POST /orgs/:orgId/projects. `slug` is optional; if supplied it must be unique (else 409). */
export const createProjectSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters").max(64),
  description: z.string().max(500).optional(),
  slug: z
    .string()
    .min(1)
    .max(48)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase alphanumeric with dashes")
    .optional(),
});
export type CreateProjectRequest = z.infer<typeof createProjectSchema>;

/** PATCH /projects/:projectId — at least one field. */
export const updateProjectSchema = z
  .object({
    name: z.string().min(2).max(64).optional(),
    description: z.string().max(500).nullable().optional(),
  })
  .refine((v) => v.name !== undefined || v.description !== undefined, {
    message: "Provide at least one field to update",
  });
export type UpdateProjectRequest = z.infer<typeof updateProjectSchema>;

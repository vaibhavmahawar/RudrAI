import { z } from "zod";

/** Role charters use lower-case dotted keys, e.g. `backend.implement` (Level 11 §4). */
export const promptKeyRegex = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;

export const roleTypes = [
  "PLANNER",
  "ARCHITECT",
  "BACKEND",
  "FRONTEND",
  "QA",
  "SECURITY",
  "DOCS",
  "DEVOPS",
] as const;

/** POST /prompts — creates the next version of `key` (append-only). */
export const createPromptSchema = z.object({
  key: z
    .string()
    .min(1)
    .max(120)
    .regex(promptKeyRegex, "Key must be lower-case dotted, e.g. backend.implement"),
  roleType: z.enum(roleTypes).optional(),
  content: z.string().min(1).max(20000),
});
export type CreatePromptRequest = z.infer<typeof createPromptSchema>;

/** POST /prompts/:key/render — variables are a flat string map; optional pinned version. */
export const renderPromptSchema = z.object({
  variables: z.record(z.string()).default({}),
  version: z.number().int().positive().optional(),
});
export type RenderPromptRequest = z.infer<typeof renderPromptSchema>;

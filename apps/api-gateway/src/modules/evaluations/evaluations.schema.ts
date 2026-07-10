import { z } from "zod";

/** Criterion keys are lower-case dotted (like prompt keys) so judge scores map back stably. */
export const criterionKeyRegex = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;

const criterionSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(criterionKeyRegex, "Key must be lower-case dotted, e.g. correctness or api.design"),
  description: z.string().trim().max(500).optional().default(""),
  weight: z.number().positive().max(100).optional().default(1),
});

/** POST /projects/:projectId/eval-suites — author a weighted rubric + pass threshold (0–5). */
export const createSuiteSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  criteria: z.array(criterionSchema).min(1).max(20),
  passThreshold: z.number().min(0).max(5).optional().default(3),
});
// `input` (not `infer`): the default-bearing fields are optional for callers; parse applies them.
export type CreateSuiteRequest = z.input<typeof createSuiteSchema>;
/** Parsed shape the service consumes (defaults applied). */
export type CreateSuiteParsed = z.output<typeof createSuiteSchema>;

/** PATCH /eval-suites/:id — partial update; any provided field replaces the stored one. */
export const updateSuiteSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    criteria: z.array(criterionSchema).min(1).max(20).optional(),
    passThreshold: z.number().min(0).max(5).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "At least one field is required.");
export type UpdateSuiteParsed = z.output<typeof updateSuiteSchema>;

/** POST /runs/:runId/evaluate — score a completed run against a suite. */
export const evaluateRunSchema = z.object({
  suiteId: z.string().min(1),
});
export type EvaluateRunRequest = z.infer<typeof evaluateRunSchema>;

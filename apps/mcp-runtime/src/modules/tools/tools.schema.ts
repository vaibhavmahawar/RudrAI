import { z } from "zod";

export const runToolSchema = z.object({
  runStepId: z.string().min(1),
  toolName: z.string().min(1),
  input: z.record(z.unknown()).default({}),
  permissions: z.array(z.string()).default([]),
});
export type RunToolRequest = z.infer<typeof runToolSchema>;

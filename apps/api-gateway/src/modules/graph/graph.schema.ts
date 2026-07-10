import { z } from "zod";

/** `?q=&limit=` for graph search. Limit is clamped server-side too (the store enforces 1..50). */
export const graphSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/** `?depth=` for blast-radius; bounded to keep traversals cheap (Level 10 §6). */
export const graphImpactQuerySchema = z.object({
  depth: z.coerce.number().int().min(1).max(5).default(3),
});

export type GraphSearchQuery = z.infer<typeof graphSearchQuerySchema>;
export type GraphImpactQuery = z.infer<typeof graphImpactQuerySchema>;

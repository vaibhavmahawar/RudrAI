import { z } from "zod";

export const sourceTypeSchema = z.enum(["CODE", "DOC", "MESSAGE", "APISPEC"]);

export const indexMemorySchema = z.object({
  items: z
    .array(
      z.object({
        sourceType: sourceTypeSchema,
        sourceId: z.string().trim().min(1).max(1024),
        content: z.string().min(1).max(100000),
      }),
    )
    .min(1)
    .max(100),
});
export type IndexMemoryRequest = z.infer<typeof indexMemorySchema>;

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(2000),
  sourceType: sourceTypeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;

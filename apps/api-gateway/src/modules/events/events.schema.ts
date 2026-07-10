import { z } from "zod";
import { EventType } from "@rudra/events";

const eventTypeValues = Object.values(EventType) as [string, ...string[]];

/**
 * Activity feed query (Level 13 §1). Keyset pagination on the append-only event id (BigInt),
 * descending so newest is first; `cursor` is the last id already seen.
 */
export const listEventsQuerySchema = z.object({
  type: z.enum(eventTypeValues).optional(),
  runId: z.string().trim().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z
    .string()
    .regex(/^\d+$/, "cursor must be a numeric event id")
    .optional(),
});
export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;

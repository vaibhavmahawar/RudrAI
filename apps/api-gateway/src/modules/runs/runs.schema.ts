import { z } from "zod";
import { RoleType } from "@rudra/db";

/**
 * `roleFlow` (Level 11 §3) optionally overrides the Planner's decomposition with an explicit,
 * ordered list of roles. PLANNER is not allowed in the flow (it always runs first).
 */
export const startRunSchema = z.object({
  requirement: z.string().trim().min(1).max(8000),
  conversationId: z.string().min(1).optional(),
  /** Target-stack id (Preview/Run stage). Free-form id validated by ai-engine; unknown ⇒ Auto. */
  stack: z.string().trim().min(1).max(64).optional(),
  roleFlow: z
    .array(z.nativeEnum(RoleType).refine((r) => r !== RoleType.PLANNER, "PLANNER is implicit"))
    .min(1)
    .max(12)
    .optional(),
  /** Gate the Planner's plan behind a human approval before any building role runs (M24). */
  requireApproval: z.boolean().optional().default(false),
});

// `input` (not `infer`): `requireApproval` is optional for callers; the parse applies the default.
export type StartRunRequest = z.input<typeof startRunSchema>;

export const approvalDecisionSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reason: z.string().trim().max(2000).optional(),
  /** Optional stack override chosen at the stack-approval gate; falls back to the proposed stack. */
  stack: z.string().trim().min(1).max(64).optional(),
});

export type ApprovalDecisionRequest = z.infer<typeof approvalDecisionSchema>;

export const approvalsQuerySchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
});

export type ApprovalsQuery = z.infer<typeof approvalsQuerySchema>;

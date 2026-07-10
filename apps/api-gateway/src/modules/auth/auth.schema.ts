import { z } from "zod";

/** POST /auth/register body (Level 6 §4.1). Password policy: min 12 chars (Milestone 1 NFRs). */
export const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(12, "Password must be at least 12 characters").max(200),
  name: z.string().min(1).max(120).optional(),
  orgName: z.string().min(1).max(120).optional(),
});

export type RegisterRequest = z.infer<typeof registerSchema>;

/** POST /auth/login body. Kept permissive on password length (policy enforced at register). */
export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export type LoginRequest = z.infer<typeof loginSchema>;

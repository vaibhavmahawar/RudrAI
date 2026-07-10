import { MembershipRole, type Membership, type PrismaClient } from "@rudra/db";
import { AppError, ErrorCode } from "@rudra/shared";

/** Ordered role hierarchy. Higher rank ⇒ strictly more capability (Milestone 2 §3). */
export const ROLE_RANK: Record<MembershipRole, number> = {
  [MembershipRole.MEMBER]: 1,
  [MembershipRole.ADMIN]: 2,
  [MembershipRole.OWNER]: 3,
};

export function hasRole(role: MembershipRole, min: MembershipRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[min];
}

/**
 * The single authorization gate for org-scoped actions (Milestone 2 §7). Loads the caller's
 * membership for the target org and enforces the minimum role. Never trust a client-supplied
 * orgId for access — this is always derived from the session user.
 *   - not a member  → 403 CROSS_TENANT (don't reveal the org exists)
 *   - below minRole → 403 FORBIDDEN
 */
export async function assertRole(
  prisma: PrismaClient,
  userId: string,
  orgId: string,
  minRole: MembershipRole,
): Promise<Membership> {
  const membership = await prisma.membership.findUnique({
    where: { userId_orgId: { userId, orgId } },
  });
  if (!membership) {
    throw new AppError(ErrorCode.CROSS_TENANT, "You do not have access to this organization.");
  }
  if (!hasRole(membership.role, minRole)) {
    throw new AppError(ErrorCode.FORBIDDEN, "You do not have permission to perform this action.");
  }
  return membership;
}

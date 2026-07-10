import { AuditAction } from "@rudra/events";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import type { Membership, Organization, User } from "@rudra/db";
import type { SessionApi } from "../../plugins/session.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { generateCsrfToken } from "../../lib/csrf.js";
import type { AuthRepository, MembershipWithOrg } from "./auth.repository.js";
import type { LoginRequest, RegisterRequest } from "./auth.schema.js";

export interface UserDto {
  id: string;
  email: string;
  name: string | null;
}

export interface MembershipDto {
  orgId: string;
  role: Membership["role"];
  org: { id: string; name: string; slug: string };
}

export interface AuthResult {
  user: UserDto;
  memberships: MembershipDto[];
  sessionId: string;
}

export interface RequestContext {
  ip?: string;
}

function toUserDto(user: User): UserDto {
  return { id: user.id, email: user.email, name: user.name };
}

function toMembershipDto(m: MembershipWithOrg): MembershipDto {
  return { orgId: m.orgId, role: m.role, org: pickOrg(m.org) };
}

function pickOrg(org: Organization): { id: string; name: string; slug: string } {
  return { id: org.id, name: org.name, slug: org.slug };
}

export class AuthService {
  constructor(
    private readonly repo: AuthRepository,
    private readonly sessions: SessionApi,
    private readonly log: Logger,
  ) {}

  /** FR-1: create user + first org + OWNER membership atomically, then start a session. */
  async register(input: RegisterRequest, ctx: RequestContext): Promise<AuthResult> {
    const existing = await this.repo.findUserByEmail(input.email);
    if (existing) {
      throw new AppError(ErrorCode.ALREADY_EXISTS, "An account with this email already exists.");
    }

    const passwordHash = await hashPassword(input.password);
    const orgName = input.orgName ?? defaultOrgName(input);
    const { user, org, membership } = await this.repo.createUserWithOrg({
      email: input.email,
      passwordHash,
      name: input.name,
      orgName,
    });

    await this.repo.writeAudit({
      action: AuditAction.UserRegistered,
      targetType: "user",
      targetId: user.id,
      actorUserId: user.id,
      orgId: org.id,
      ip: ctx.ip,
    });
    this.log.info("user registered", { userId: user.id, orgId: org.id });

    const sessionId = await this.sessions.create(user.id);
    return { user: toUserDto(user), memberships: [toMembershipDto(membership)], sessionId };
  }

  /**
   * FR-2: verify credentials and start a session. Unknown email and wrong password return the
   * SAME generic 401 (no enumeration); a throwaway hash on the miss path keeps timing similar.
   */
  async login(input: LoginRequest, ctx: RequestContext): Promise<AuthResult> {
    const user = await this.repo.findUserByEmail(input.email);

    if (!user || user.deletedAt) {
      await hashPassword(input.password).catch(() => undefined);
      await this.recordLoginFailure(input.email, ctx);
      throw invalidCredentials();
    }

    const ok = await verifyPassword(user.passwordHash, input.password);
    if (!ok) {
      await this.recordLoginFailure(input.email, ctx, user.id);
      throw invalidCredentials();
    }

    const memberships = await this.repo.membershipsForUser(user.id);
    await this.repo.writeAudit({
      action: AuditAction.UserLogin,
      targetType: "user",
      targetId: user.id,
      actorUserId: user.id,
      orgId: memberships[0]?.orgId,
      ip: ctx.ip,
    });
    this.log.info("user login", { userId: user.id });

    const sessionId = await this.sessions.create(user.id);
    return { user: toUserDto(user), memberships: memberships.map(toMembershipDto), sessionId };
  }

  /** FR-4: current user + memberships for the frontend guard. */
  async me(userId: string): Promise<{ user: UserDto; memberships: MembershipDto[] }> {
    const user = await this.repo.findUserById(userId);
    if (!user || user.deletedAt) {
      throw new AppError(ErrorCode.UNAUTHENTICATED, "Authentication required.");
    }
    const memberships = await this.repo.membershipsForUser(userId);
    return { user: toUserDto(user), memberships: memberships.map(toMembershipDto) };
  }

  /** FR-3: end the session and audit it. */
  async logout(sessionId: string, userId: string, ctx: RequestContext): Promise<void> {
    await this.sessions.destroy(sessionId);
    await this.repo.writeAudit({
      action: AuditAction.UserLogout,
      targetType: "user",
      targetId: userId,
      actorUserId: userId,
      ip: ctx.ip,
    });
    this.log.info("user logout", { userId });
  }

  /** FR-5: issue a CSRF token bound to the session (double-submit). */
  async issueCsrf(sessionId: string): Promise<string> {
    const token = generateCsrfToken();
    await this.sessions.update(sessionId, { csrfToken: token });
    return token;
  }

  private async recordLoginFailure(email: string, ctx: RequestContext, userId?: string): Promise<void> {
    await this.repo.writeAudit({
      action: AuditAction.UserLoginFailed,
      targetType: "user",
      targetId: userId ?? email,
      actorUserId: userId,
      ip: ctx.ip,
      meta: { email },
    });
    this.log.warn("login failed", { email });
  }
}

function invalidCredentials(): AppError {
  return new AppError(ErrorCode.UNAUTHENTICATED, "Invalid email or password.");
}

function defaultOrgName(input: RegisterRequest): string {
  if (input.name) return `${input.name}'s Organization`;
  const localPart = input.email.split("@")[0] ?? "My";
  return `${localPart}'s Organization`;
}

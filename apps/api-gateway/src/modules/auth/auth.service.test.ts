import { describe, expect, it, beforeEach } from "vitest";
import { AppError, ErrorCode, createLogger } from "@rudra/shared";
import { AuditAction } from "@rudra/events";
import type { User } from "@rudra/db";
import type { SessionApi, SessionRecord } from "../../plugins/session.js";
import { hashPassword } from "../../lib/password.js";
import { AuthService } from "./auth.service.js";
import type { AuditEntry, AuthRepository, MembershipWithOrg } from "./auth.repository.js";

const log = createLogger("test", "error");

function makeUser(overrides: Partial<User> = {}): User {
  const now = new Date();
  return {
    id: "u_1",
    email: "ada@example.com",
    passwordHash: "",
    name: "Ada",
    emailVerifiedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  };
}

function membershipFor(user: User): MembershipWithOrg {
  const now = new Date();
  return {
    id: "m_1",
    userId: user.id,
    orgId: "o_1",
    role: "OWNER",
    createdAt: now,
    org: {
      id: "o_1",
      name: "Ada's Organization",
      slug: "adas-organization-abc123",
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
  };
}

class FakeRepo {
  users: User[] = [];
  audits: AuditEntry[] = [];

  async findUserByEmail(email: string): Promise<User | null> {
    return this.users.find((u) => u.email === email) ?? null;
  }
  async findUserById(id: string): Promise<User | null> {
    return this.users.find((u) => u.id === id) ?? null;
  }
  async membershipsForUser(userId: string): Promise<MembershipWithOrg[]> {
    const user = this.users.find((u) => u.id === userId);
    return user ? [membershipFor(user)] : [];
  }
  async createUserWithOrg(params: {
    email: string;
    passwordHash: string;
    name?: string;
    orgName: string;
  }): Promise<{ user: User; org: MembershipWithOrg["org"]; membership: MembershipWithOrg }> {
    const user = makeUser({
      id: `u_${this.users.length + 1}`,
      email: params.email,
      passwordHash: params.passwordHash,
      name: params.name ?? null,
    });
    this.users.push(user);
    const membership = membershipFor(user);
    return { user, org: membership.org, membership };
  }
  async writeAudit(entry: AuditEntry): Promise<void> {
    this.audits.push(entry);
  }
}

class FakeSessions implements SessionApi {
  store = new Map<string, SessionRecord>();
  private counter = 0;
  async create(userId: string): Promise<string> {
    const id = `sess_${++this.counter}`;
    this.store.set(id, { userId, createdAt: new Date().toISOString() });
    return id;
  }
  async get(id: string): Promise<SessionRecord | null> {
    return this.store.get(id) ?? null;
  }
  async update(id: string, patch: Partial<SessionRecord>): Promise<void> {
    const rec = this.store.get(id);
    if (rec) this.store.set(id, { ...rec, ...patch });
  }
  async destroy(id: string): Promise<void> {
    this.store.delete(id);
  }
}

function makeService(): { service: AuthService; repo: FakeRepo; sessions: FakeSessions } {
  const repo = new FakeRepo();
  const sessions = new FakeSessions();
  const service = new AuthService(repo as unknown as AuthRepository, sessions, log);
  return { service, repo, sessions };
}

describe("AuthService.register", () => {
  let ctx: { service: AuthService; repo: FakeRepo; sessions: FakeSessions };
  beforeEach(() => {
    ctx = makeService();
  });

  it("creates a user + OWNER membership and starts a session", async () => {
    const result = await ctx.service.register(
      { email: "ada@example.com", password: "correct-horse-battery", name: "Ada" },
      {},
    );
    expect(result.user.email).toBe("ada@example.com");
    expect(result.memberships[0]?.role).toBe("OWNER");
    expect(ctx.sessions.store.has(result.sessionId)).toBe(true);
    expect(ctx.repo.audits.map((a) => a.action)).toContain(AuditAction.UserRegistered);
  });

  it("rejects a duplicate email with ALREADY_EXISTS", async () => {
    ctx.repo.users.push(makeUser());
    await expect(
      ctx.service.register({ email: "ada@example.com", password: "correct-horse-battery" }, {}),
    ).rejects.toMatchObject({ code: ErrorCode.ALREADY_EXISTS });
  });
});

describe("AuthService.login", () => {
  let ctx: { service: AuthService; repo: FakeRepo; sessions: FakeSessions };
  beforeEach(() => {
    ctx = makeService();
  });

  it("logs in with correct credentials and audits the login", async () => {
    const passwordHash = await hashPassword("correct-horse-battery");
    ctx.repo.users.push(makeUser({ passwordHash }));

    const result = await ctx.service.login(
      { email: "ada@example.com", password: "correct-horse-battery" },
      {},
    );
    expect(result.user.email).toBe("ada@example.com");
    expect(ctx.sessions.store.has(result.sessionId)).toBe(true);
    expect(ctx.repo.audits.map((a) => a.action)).toContain(AuditAction.UserLogin);
  });

  it("returns a generic 401 for a wrong password (no enumeration) and audits the failure", async () => {
    const passwordHash = await hashPassword("correct-horse-battery");
    ctx.repo.users.push(makeUser({ passwordHash }));

    await expect(
      ctx.service.login({ email: "ada@example.com", password: "wrong-password-xx" }, {}),
    ).rejects.toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    expect(ctx.repo.audits.map((a) => a.action)).toContain(AuditAction.UserLoginFailed);
  });

  it("returns the same generic 401 for an unknown email", async () => {
    const error = await ctx.service
      .login({ email: "nobody@example.com", password: "whatever-secret" }, {})
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(ErrorCode.UNAUTHENTICATED);
  });
});

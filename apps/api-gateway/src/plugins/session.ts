import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import type { Env } from "../config/env.js";

/** Opaque server-side session record. The cookie only carries the id (ADR-0003). */
export interface SessionRecord {
  userId: string;
  csrfToken?: string;
  createdAt: string;
}

export interface SessionApi {
  create(userId: string): Promise<string>;
  get(sessionId: string): Promise<SessionRecord | null>;
  update(sessionId: string, patch: Partial<SessionRecord>): Promise<void>;
  destroy(sessionId: string): Promise<void>;
}

declare module "fastify" {
  interface FastifyInstance {
    sessions: SessionApi;
  }
  interface FastifyRequest {
    /** Populated by the `requireAuth` guard once a valid session is loaded. */
    session?: { id: string } & SessionRecord;
  }
}

const redisKey = (id: string): string => `sess:${id}`;

/**
 * Redis-backed session store with a rolling TTL (Level 3 §4, Milestone 1 NFRs). Sessions are
 * never persisted to Postgres; flushing the `sess:*` keyspace safely forces re-login.
 */
export function registerSession(app: FastifyInstance, env: Env, redis: Redis): void {
  const ttl = env.SESSION_TTL_SECONDS;

  const api: SessionApi = {
    async create(userId) {
      const id = randomBytes(32).toString("hex");
      const record: SessionRecord = { userId, createdAt: new Date().toISOString() };
      await redis.set(redisKey(id), JSON.stringify(record), "EX", ttl);
      return id;
    },
    async get(id) {
      const raw = await redis.get(redisKey(id));
      if (!raw) return null;
      await redis.expire(redisKey(id), ttl);
      return JSON.parse(raw) as SessionRecord;
    },
    async update(id, patch) {
      const raw = await redis.get(redisKey(id));
      if (!raw) return;
      const next: SessionRecord = { ...(JSON.parse(raw) as SessionRecord), ...patch };
      await redis.set(redisKey(id), JSON.stringify(next), "EX", ttl);
    },
    async destroy(id) {
      await redis.del(redisKey(id));
    },
  };

  app.decorate("sessions", api);
}

export function setSessionCookie(reply: FastifyReply, env: Env, sessionId: string): void {
  reply.setCookie(env.SESSION_COOKIE_NAME, sessionId, {
    signed: true,
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: env.SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(reply: FastifyReply, env: Env): void {
  reply.clearCookie(env.SESSION_COOKIE_NAME, { path: "/" });
}

/** Returns the verified session id from the signed cookie, or null if absent/tampered. */
export function readSessionId(request: FastifyRequest, env: Env): string | null {
  const raw = request.cookies[env.SESSION_COOKIE_NAME];
  if (!raw) return null;
  const unsigned = request.unsignCookie(raw);
  return unsigned.valid && unsigned.value ? unsigned.value : null;
}

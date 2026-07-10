import type { FastifyReply, FastifyRequest } from "fastify";
import type { Env } from "../../config/env.js";
import {
  clearSessionCookie,
  setSessionCookie,
} from "../../plugins/session.js";
import type { AuthService } from "./auth.service.js";
import { loginSchema, registerSchema } from "./auth.schema.js";

/** Thin HTTP layer: parse/validate, call the service, shape the response (Level 4 §4). */
export function makeAuthController(service: AuthService, env: Env) {
  return {
    async register(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const input = registerSchema.parse(request.body);
      const result = await service.register(input, { ip: request.ip });
      setSessionCookie(reply, env, result.sessionId);
      await reply.status(201).send({ user: result.user, memberships: result.memberships });
    },

    async login(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const input = loginSchema.parse(request.body);
      const result = await service.login(input, { ip: request.ip });
      setSessionCookie(reply, env, result.sessionId);
      await reply.status(200).send({ user: result.user, memberships: result.memberships });
    },

    async logout(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const session = request.session;
      if (session) {
        await service.logout(session.id, session.userId, { ip: request.ip });
      }
      clearSessionCookie(reply, env);
      await reply.status(204).send();
    },

    async me(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const session = request.session!;
      const result = await service.me(session.userId);
      await reply.status(200).send(result);
    },

    async csrf(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const session = request.session!;
      const token = await service.issueCsrf(session.id);
      // Readable (non-httpOnly) companion cookie so the SPA can echo it in X-CSRF-Token.
      reply.setCookie("rudra_csrf", token, {
        httpOnly: false,
        secure: env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: env.SESSION_TTL_SECONDS,
      });
      await reply.status(200).send({ csrfToken: token });
    },
  };
}

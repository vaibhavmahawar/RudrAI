import Redis from "ioredis";
import type { FastifyInstance } from "fastify";
import type { Env } from "../config/env.js";

declare module "fastify" {
  interface FastifyInstance {
    redis: Redis;
  }
}

/**
 * Single shared ioredis client per process (Level 3 §4). `lazyConnect` keeps `buildApp`
 * side-effect free for unit tests that never touch Redis. When the caller supplies a client
 * (tests), we do not own its lifecycle and leave it open on close.
 */
export function registerRedis(app: FastifyInstance, env: Env, redis?: Redis): Redis {
  const owned = redis === undefined;
  const client = redis ?? new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 3 });
  app.decorate("redis", client);
  if (owned) {
    app.addHook("onClose", async () => {
      // Only a live connection warrants a graceful QUIT; an unused lazy client is torn down
      // synchronously so unit tests never open a socket.
      if (client.status === "ready") {
        try {
          await client.quit();
        } catch {
          client.disconnect();
        }
      } else {
        client.disconnect();
      }
    });
  }
  return client;
}

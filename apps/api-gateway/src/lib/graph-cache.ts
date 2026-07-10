import type Redis from "ioredis";
import type { Logger } from "@rudra/shared";

/**
 * Redis cache for graph traversals (Level 10 §7). Keys embed a per-project version watermark
 * (`graph:ver:{projectId}`) that `bump()` increments on every successful sync — so a bump orphans
 * all prior entries, which then expire via TTL. The cache is derived/rebuildable (Level 3 §4): any
 * Redis error degrades to a live query, never an error.
 */
export class GraphCache {
  constructor(
    private readonly redis: Redis,
    private readonly log: Logger,
    private readonly ttlSeconds = 60,
  ) {}

  private versionKey(projectId: string): string {
    return `graph:ver:${projectId}`;
  }

  async version(projectId: string): Promise<number> {
    try {
      const v = await this.redis.get(this.versionKey(projectId));
      return v ? Number(v) : 0;
    } catch {
      return 0;
    }
  }

  /** Invalidate a project's cached traversals (called after a sync emits GraphUpdated). */
  async bump(projectId: string): Promise<void> {
    try {
      await this.redis.incr(this.versionKey(projectId));
    } catch (err) {
      this.log.warn("graph cache bump failed", { projectId, err: String(err) });
    }
  }

  /** Return the cached value for `suffix`, or compute + store it. Best-effort on Redis failure. */
  async wrap<T>(projectId: string, suffix: string, compute: () => Promise<T>): Promise<T> {
    const version = await this.version(projectId);
    const key = `graph:${projectId}:v${version}:${suffix}`;
    try {
      const hit = await this.redis.get(key);
      if (hit !== null) return JSON.parse(hit) as T;
    } catch {
      // fall through to compute
    }

    const value = await compute();
    try {
      await this.redis.set(key, JSON.stringify(value), "EX", this.ttlSeconds);
    } catch (err) {
      this.log.warn("graph cache set failed", { key, err: String(err) });
    }
    return value;
  }
}

import { describe, expect, it, vi } from "vitest";
import type Redis from "ioredis";
import { createLogger } from "@rudra/shared";
import { GraphCache } from "./graph-cache.js";

const log = createLogger("test", "error");

class FakeRedis {
  store = new Map<string, string>();
  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }
  async set(key: string, val: string): Promise<"OK"> {
    this.store.set(key, val);
    return "OK";
  }
  async incr(key: string): Promise<number> {
    const n = Number(this.store.get(key) ?? "0") + 1;
    this.store.set(key, String(n));
    return n;
  }
}

function makeCache(redis: unknown) {
  return new GraphCache(redis as unknown as Redis, log);
}

describe("GraphCache", () => {
  it("computes on miss and serves from cache on the second identical call", async () => {
    const cache = makeCache(new FakeRedis());
    const compute = vi.fn(async () => ({ n: 1 }));

    const a = await cache.wrap("p1", "overview", compute);
    const b = await cache.wrap("p1", "overview", compute);

    expect(a).toEqual({ n: 1 });
    expect(b).toEqual({ n: 1 });
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("bump() invalidates cached entries (version watermark changes the key)", async () => {
    const cache = makeCache(new FakeRedis());
    const compute = vi.fn(async () => ({ n: Math.random() }));

    await cache.wrap("p1", "overview", compute);
    await cache.bump("p1");
    await cache.wrap("p1", "overview", compute);

    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("scopes cache keys per project", async () => {
    const cache = makeCache(new FakeRedis());
    const compute = vi.fn(async () => ({ n: 1 }));

    await cache.wrap("p1", "overview", compute);
    await cache.wrap("p2", "overview", compute);

    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("degrades to a live compute when Redis errors", async () => {
    const brokenRedis = {
      async get() {
        throw new Error("redis down");
      },
      async set() {
        throw new Error("redis down");
      },
      async incr() {
        throw new Error("redis down");
      },
    };
    const cache = makeCache(brokenRedis);
    const compute = vi.fn(async () => ({ ok: true }));

    const res = await cache.wrap("p1", "overview", compute);
    expect(res).toEqual({ ok: true });
    expect(compute).toHaveBeenCalledTimes(1);
  });
});

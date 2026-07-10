import type { ServerResponse } from "node:http";
import type { PrismaClient } from "@rudra/db";
import type Redis from "ioredis";
import type { Logger } from "@rudra/shared";
import { runChannel, sseEventName, type StreamFrame } from "./events.js";

function writeFrame(raw: ServerResponse, frame: StreamFrame): void {
  if (frame.id) raw.write(`id: ${frame.id}\n`);
  raw.write(`event: ${frame.event}\n`);
  raw.write(`data: ${JSON.stringify(frame.data)}\n\n`);
}

export interface StreamRunOptions {
  raw: ServerResponse;
  redis: Redis;
  prisma: PrismaClient;
  runId: string;
  /** From the `Last-Event-ID` header — only replay durable events newer than this. */
  lastEventId?: number;
  log: Logger;
}

const HEARTBEAT_MS = 25000;

/**
 * Streams a run's timeline over SSE (Level 6 §5). Ordering is durability-first (Level 13 §1):
 *   1. subscribe live first, buffering frames while we backfill;
 *   2. replay persisted `events` (id > lastEventId) from Postgres — the durable truth;
 *   3. flush buffered live frames, skipping ids already replayed (dedupe);
 *   4. forward live frames as they arrive.
 * A dedicated (duplicated) Redis connection is used because SUBSCRIBE monopolizes a connection.
 */
export async function streamRun(opts: StreamRunOptions): Promise<void> {
  const { raw, redis, prisma, runId, log } = opts;
  const sub = redis.duplicate();

  let replaying = true;
  let maxReplayedId = opts.lastEventId ?? 0;
  const buffer: { id: number; frame: StreamFrame }[] = [];
  let closed = false;

  const forward = (payload: string): void => {
    let frame: StreamFrame;
    try {
      frame = JSON.parse(payload) as StreamFrame;
    } catch {
      return;
    }
    const idNum = frame.id ? Number(frame.id) : 0;
    if (replaying) {
      buffer.push({ id: idNum, frame });
      return;
    }
    if (idNum && idNum <= maxReplayedId) return; // already replayed from Postgres
    writeFrame(raw, frame);
  };

  const heartbeat = setInterval(() => {
    try {
      raw.write(": ping\n\n");
    } catch {
      /* connection gone */
    }
  }, HEARTBEAT_MS);

  const cleanup = (): void => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    sub.removeAllListeners();
    sub.disconnect();
    try {
      raw.end();
    } catch {
      /* already ended */
    }
  };

  raw.on("close", cleanup);
  sub.on("message", (_channel, payload: string) => forward(payload));

  try {
    await sub.subscribe(runChannel(runId));

    const rows = await prisma.event.findMany({
      where: {
        runId,
        ...(opts.lastEventId ? { id: { gt: BigInt(opts.lastEventId) } } : {}),
      },
      orderBy: { id: "asc" },
      select: { id: true, type: true, payload: true },
    });
    for (const row of rows) {
      const event = sseEventName(row.type);
      if (!event) continue;
      writeFrame(raw, { id: row.id.toString(), event, data: row.payload });
      const idNum = Number(row.id);
      if (idNum > maxReplayedId) maxReplayedId = idNum;
    }

    replaying = false;
    for (const b of buffer) {
      if (b.id && b.id <= maxReplayedId) continue;
      writeFrame(raw, b.frame);
    }
    buffer.length = 0;
  } catch (err) {
    log.warn("sse stream setup failed", { runId, err: String(err) });
    try {
      writeFrame(raw, { event: "error", data: { code: "INTERNAL", message: "stream unavailable" } });
    } catch {
      /* ignore */
    }
    cleanup();
  }
}

import { ActorType, type Prisma, type PrismaClient } from "@rudra/db";
import { EventType } from "@rudra/events";
import type Redis from "ioredis";
import type { Logger } from "@rudra/shared";

/** Redis pub/sub channel a run streams on (must match api-gateway lib/events.ts). */
const runChannel = (runId: string): string => `stream:run:${runId}`;

/** Durable tool event `type` → SSE `event:` name (api-gateway maps the same for backfill). */
const SSE_EVENT: Partial<Record<EventType, string>> = {
  [EventType.ToolCalled]: "tool.called",
  [EventType.ToolResult]: "tool.result",
  [EventType.PermissionDenied]: "tool.denied",
};

export interface ToolEventInput {
  type: EventType;
  projectId: string;
  runId: string;
  runStepId: string;
  payload: Record<string, unknown>;
}

export interface ToolEventsEmitter {
  emit(input: ToolEventInput): Promise<void>;
}

/**
 * Emit-then-publish for tool events (Level 13 §1). Written first to the durable `events` table
 * (so the timeline reconstructs even if Redis is down), then best-effort published to the run's
 * Redis channel for live SSE. A failed publish is logged, never thrown.
 */
export class ToolEvents implements ToolEventsEmitter {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly redis: Redis,
    private readonly log: Logger,
  ) {}

  async emit(input: ToolEventInput): Promise<void> {
    const row = await this.prisma.event.create({
      data: {
        type: input.type,
        actorType: ActorType.SYSTEM,
        projectId: input.projectId,
        runId: input.runId,
        runStepId: input.runStepId,
        payload: input.payload as Prisma.InputJsonValue,
      },
      select: { id: true },
    });

    const sseName = SSE_EVENT[input.type];
    if (!sseName) return;
    try {
      await this.redis.publish(
        runChannel(input.runId),
        JSON.stringify({ id: row.id.toString(), event: sseName, data: input.payload }),
      );
    } catch (err) {
      this.log.warn("tool event publish failed (row persisted)", {
        runId: input.runId,
        err: String(err),
      });
    }
  }
}

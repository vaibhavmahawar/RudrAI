import { type ActorType, type Prisma, type PrismaClient } from "@rudra/db";
import type { EventType } from "@rudra/events";
import type Redis from "ioredis";
import type { Logger } from "@rudra/shared";

/** Redis pub/sub channel a run streams on (Level 3 §6, ADR-0003). */
export const runChannel = (runId: string): string => `stream:run:${runId}`;

/**
 * Map durable event types → the SSE `event:` names the web client listens for (Level 6 §5).
 * Events without a mapping are still persisted (durable truth) but not forwarded live.
 */
const SSE_EVENT: Partial<Record<EventType, string>> = {
  RunStarted: "run.started",
  AgentStarted: "step.started",
  AgentFinished: "step.finished",
  RunFinished: "run.finished",
  RunFailed: "error",
  // Tool activity (Milestone 9). Emitted by mcp-runtime, replayed on backfill and forwarded live.
  ToolCalled: "tool.called",
  ToolResult: "tool.result",
  PermissionDenied: "tool.denied",
  // Human approval gate (Milestone 24).
  ApprovalRequired: "approval.required",
  HumanApproved: "approval.approved",
  HumanRejected: "approval.rejected",
};

/** Durable event `type` → SSE `event:` name (for Postgres backfill replay). */
export function sseEventName(type: string): string | undefined {
  return SSE_EVENT[type as EventType];
}

export interface EmitInput {
  type: EventType;
  actorType: ActorType;
  actorId?: string | null;
  orgId?: string | null;
  projectId?: string | null;
  runId?: string | null;
  runStepId?: string | null;
  payload?: Record<string, unknown>;
}

/** One SSE frame as published on Redis. `id` (durable events only) becomes the SSE Last-Event-ID. */
export interface StreamFrame {
  id?: string;
  event: string;
  data: unknown;
}

export interface EventsEmitter {
  /** Durable: write the `events` row first, then publish live (Level 13 §1 emit-then-publish). */
  emit(input: EmitInput): Promise<void>;
  /** Ephemeral: publish a live-only frame (e.g. streamed tokens); never persisted. */
  publishLive(runId: string, event: string, data: unknown): Promise<void>;
}

/**
 * The event store + live channel. Every durable event is written to Postgres (the timeline
 * reconstructs from it even if Redis is down), then best-effort published to `stream:run:{runId}`
 * for SSE. A failed publish is logged, never thrown — durability already holds.
 */
export class DomainEvents implements EventsEmitter {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly redis: Redis,
    private readonly log: Logger,
  ) {}

  async emit(input: EmitInput): Promise<void> {
    const row = await this.prisma.event.create({
      data: {
        type: input.type,
        actorType: input.actorType,
        actorId: input.actorId ?? null,
        orgId: input.orgId ?? null,
        projectId: input.projectId ?? null,
        runId: input.runId ?? null,
        runStepId: input.runStepId ?? null,
        payload: (input.payload ?? {}) as Prisma.InputJsonValue,
      },
      select: { id: true },
    });

    const sseName = SSE_EVENT[input.type];
    if (input.runId && sseName) {
      await this.publishRaw(input.runId, {
        id: row.id.toString(),
        event: sseName,
        data: input.payload ?? {},
      });
    }
  }

  async publishLive(runId: string, event: string, data: unknown): Promise<void> {
    await this.publishRaw(runId, { event, data });
  }

  private async publishRaw(runId: string, frame: StreamFrame): Promise<void> {
    try {
      await this.redis.publish(runChannel(runId), JSON.stringify(frame));
    } catch (err) {
      // Durable row is already written; the timeline still replays from Postgres.
      this.log.warn("event publish failed (row persisted)", { runId, err: String(err) });
    }
  }
}

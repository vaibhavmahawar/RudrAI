import { type ActorType, type Event, MembershipRole, type PrismaClient } from "@rudra/db";
import { AppError, ErrorCode } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import type { EventsRepository } from "./events.repository.js";
import type { ListEventsQuery } from "./events.schema.js";

export interface EventDto {
  /** Append-only event id (BigInt serialized as string) — also the SSE Last-Event-ID. */
  id: string;
  type: string;
  actorType: ActorType;
  actorId: string | null;
  runId: string | null;
  runStepId: string | null;
  payload: unknown;
  createdAt: string;
}

export interface EventFeed {
  events: EventDto[];
  /** Pass back as `cursor` to fetch the next (older) page; null when exhausted. */
  nextCursor: string | null;
}

function toDto(e: Event): EventDto {
  return {
    id: e.id.toString(),
    type: e.type,
    actorType: e.actorType,
    actorId: e.actorId,
    runId: e.runId,
    runStepId: e.runStepId,
    payload: e.payload ?? null,
    createdAt: e.createdAt.toISOString(),
  };
}

/**
 * Project activity feed (Level 13 §1). Read-only view over the append-only event store, scoped by
 * membership like runs. Keyset-paginated by event id so it aligns with the SSE Last-Event-ID.
 */
export class EventsService {
  constructor(
    private readonly repo: EventsRepository,
    private readonly prisma: PrismaClient,
  ) {}

  async listForProject(
    userId: string,
    projectId: string,
    query: ListEventsQuery,
  ): Promise<EventFeed> {
    const orgId = await this.repo.findProjectOrgId(projectId);
    if (!orgId) throw new AppError(ErrorCode.NOT_FOUND, "Project not found.");
    await assertRole(this.prisma, userId, orgId, MembershipRole.MEMBER);

    const rows = await this.repo.listByProject({
      projectId,
      type: query.type,
      runId: query.runId,
      limit: query.limit,
      cursor: query.cursor ? BigInt(query.cursor) : undefined,
    });

    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    const nextCursor = hasMore ? page[page.length - 1]!.id.toString() : null;
    return { events: page.map(toDto), nextCursor };
  }
}

import { type Event, type PrismaClient } from "@rudra/db";

export interface ListEventsParams {
  projectId: string;
  type?: string;
  runId?: string;
  limit: number;
  /** Return only events older than this id (keyset pagination). */
  cursor?: bigint;
}

/** Read access to the append-only event store, plus the org anchor for authorizing a project. */
export class EventsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findProjectOrgId(projectId: string): Promise<string | null> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { orgId: true },
    });
    return project?.orgId ?? null;
  }

  /** Newest-first page, fetching one extra row so the service can compute `nextCursor`. */
  listByProject(params: ListEventsParams): Promise<Event[]> {
    return this.prisma.event.findMany({
      where: {
        projectId: params.projectId,
        ...(params.type ? { type: params.type } : {}),
        ...(params.runId ? { runId: params.runId } : {}),
        ...(params.cursor !== undefined ? { id: { lt: params.cursor } } : {}),
      },
      orderBy: { id: "desc" },
      take: params.limit + 1,
    });
  }
}

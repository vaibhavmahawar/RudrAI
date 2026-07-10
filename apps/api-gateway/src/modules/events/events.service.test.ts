import { describe, expect, it } from "vitest";
import { type Event, type PrismaClient } from "@rudra/db";
import { ErrorCode } from "@rudra/shared";
import { EventsService } from "./events.service.js";
import type { EventsRepository, ListEventsParams } from "./events.repository.js";

function makeEvent(id: bigint, overrides: Partial<Event> = {}): Event {
  return {
    id,
    type: "RunStarted",
    actorType: "SYSTEM",
    actorId: null,
    orgId: "org1",
    projectId: "p1",
    runId: "run1",
    runStepId: null,
    payload: { runId: "run1" },
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  } as Event;
}

function fakeRepo(orgId: string | null, events: Event[]): EventsRepository {
  return {
    async findProjectOrgId() {
      return orgId;
    },
    async listByProject(params: ListEventsParams) {
      let rows = events;
      if (params.type) rows = rows.filter((e) => e.type === params.type);
      if (params.runId) rows = rows.filter((e) => e.runId === params.runId);
      if (params.cursor !== undefined) rows = rows.filter((e) => e.id < params.cursor!);
      return rows.slice(0, params.limit + 1);
    },
  } as unknown as EventsRepository;
}

function fakePrisma(role: string | null): PrismaClient {
  return {
    membership: { findUnique: async () => (role ? { role } : null) },
  } as unknown as PrismaClient;
}

const DESC = [makeEvent(3n), makeEvent(2n, { type: "RunFinished" }), makeEvent(1n)];

describe("EventsService", () => {
  it("returns a project's events newest-first with id serialized as string", async () => {
    const service = new EventsService(fakeRepo("org1", DESC), fakePrisma("MEMBER"));
    const feed = await service.listForProject("u1", "p1", { limit: 50 });
    expect(feed.events.map((e) => e.id)).toEqual(["3", "2", "1"]);
    expect(feed.nextCursor).toBeNull();
  });

  it("paginates: returns nextCursor when more rows exist", async () => {
    const service = new EventsService(fakeRepo("org1", DESC), fakePrisma("MEMBER"));
    const feed = await service.listForProject("u1", "p1", { limit: 2 });
    expect(feed.events.map((e) => e.id)).toEqual(["3", "2"]);
    expect(feed.nextCursor).toBe("2");
  });

  it("filters by type", async () => {
    const service = new EventsService(fakeRepo("org1", DESC), fakePrisma("MEMBER"));
    const feed = await service.listForProject("u1", "p1", { limit: 50, type: "RunFinished" });
    expect(feed.events).toHaveLength(1);
    expect(feed.events[0]!.type).toBe("RunFinished");
  });

  it("404s when the project is unknown", async () => {
    const service = new EventsService(fakeRepo(null, []), fakePrisma("MEMBER"));
    await expect(service.listForProject("u1", "missing", { limit: 50 })).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });

  it("blocks a non-member (cross-tenant)", async () => {
    const service = new EventsService(fakeRepo("org1", DESC), fakePrisma(null));
    await expect(service.listForProject("intruder", "p1", { limit: 50 })).rejects.toMatchObject({
      code: ErrorCode.CROSS_TENANT,
    });
  });
});

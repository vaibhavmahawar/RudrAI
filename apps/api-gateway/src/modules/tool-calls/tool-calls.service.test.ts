import { describe, expect, it } from "vitest";
import { type PrismaClient, type ToolCall } from "@rudra/db";
import { ErrorCode } from "@rudra/shared";
import { ToolCallsService } from "./tool-calls.service.js";
import type { ToolCallsRepository } from "./tool-calls.repository.js";

function makeCall(overrides: Partial<ToolCall> = {}): ToolCall {
  return {
    id: "tc1",
    runStepId: "s1",
    toolName: "mock.echo",
    input: { text: "hi" },
    output: { echoed: "hi" },
    status: "SUCCEEDED",
    permissionGranted: true,
    latencyMs: 3,
    error: null,
    startedAt: new Date("2026-01-01T00:00:00Z"),
    finishedAt: new Date("2026-01-01T00:00:01Z"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  } as ToolCall;
}

function fakeRepo(orgId: string | null, calls: ToolCall[]): ToolCallsRepository {
  return {
    async findStepOrgId() {
      return orgId;
    },
    async listByStep() {
      return calls;
    },
  } as unknown as ToolCallsRepository;
}

function fakePrisma(role: string | null): PrismaClient {
  return {
    membership: { findUnique: async () => (role ? { role } : null) },
  } as unknown as PrismaClient;
}

describe("ToolCallsService", () => {
  it("returns a step's tool calls for a member", async () => {
    const service = new ToolCallsService(fakeRepo("org1", [makeCall()]), fakePrisma("MEMBER"));
    const list = await service.listForStep("user1", "s1");
    expect(list).toHaveLength(1);
    expect(list[0]!.toolName).toBe("mock.echo");
    expect(list[0]!.status).toBe("SUCCEEDED");
  });

  it("404s when the step is unknown", async () => {
    const service = new ToolCallsService(fakeRepo(null, []), fakePrisma("MEMBER"));
    await expect(service.listForStep("user1", "missing")).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });

  it("blocks a non-member (cross-tenant)", async () => {
    const service = new ToolCallsService(fakeRepo("org1", []), fakePrisma(null));
    await expect(service.listForStep("intruder", "s1")).rejects.toMatchObject({
      code: ErrorCode.CROSS_TENANT,
    });
  });
});

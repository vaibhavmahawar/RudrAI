import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createLogger } from "@rudra/shared";
import { EventType } from "@rudra/events";
import { ToolRegistry } from "../registry/index.js";
import type { ToolDescriptor } from "../registry/types.js";
import type { ToolCallsRepository } from "../repository/tool-calls.repository.js";
import type { ToolEventInput, ToolEventsEmitter } from "../lib/tracing.js";
import { ToolExecutor } from "./executor.js";

const log = createLogger("test", "error");

interface Harness {
  registry: ToolRegistry;
  events: ToolEventInput[];
  updates: { id: string; data: Record<string, unknown> }[];
  created: number;
  executor: ToolExecutor;
}

function harness(opts: { step?: { runId: string; projectId: string } | null } = {}): Harness {
  const registry = new ToolRegistry();
  const events: ToolEventInput[] = [];
  const updates: { id: string; data: Record<string, unknown> }[] = [];
  let created = 0;

  const repo: Partial<ToolCallsRepository> = {
    async resolveStep() {
      return opts.step === undefined ? { runId: "run1", projectId: "prj1" } : opts.step;
    },
    async create() {
      created += 1;
      return "tc1";
    },
    async update(id, data) {
      updates.push({ id, data: data as unknown as Record<string, unknown> });
    },
  };
  const emitter: ToolEventsEmitter = {
    async emit(input) {
      events.push(input);
    },
  };
  const executor = new ToolExecutor(
    registry,
    repo as ToolCallsRepository,
    emitter,
    log,
  );
  return {
    registry,
    events,
    updates,
    get created() {
      return created;
    },
    executor,
  };
}

function tool(overrides: Partial<ToolDescriptor>): ToolDescriptor {
  return {
    name: "t",
    title: "T",
    description: "",
    inputSchema: z.object({}),
    inputJsonSchema: { type: "object" },
    idempotent: false,
    requiredPermissions: [],
    timeoutMs: 1000,
    maxRetries: 0,
    dangerLevel: "low",
    handler: async () => ({ ok: true }),
    ...overrides,
  } as ToolDescriptor;
}

describe("ToolExecutor", () => {
  it("runs a permitted tool and emits ToolCalled + ToolResult", async () => {
    const h = harness();
    h.registry.register(
      tool({
        name: "mock.echo",
        requiredPermissions: ["mock:echo"],
        inputSchema: z.object({ text: z.string() }),
        handler: async (input) => ({ echoed: (input as { text: string }).text }),
      }),
    );

    const res = await h.executor.run({
      runStepId: "s1",
      toolName: "mock.echo",
      input: { text: "hi" },
      permissions: ["mock:echo"],
    });

    expect(res.status).toBe("SUCCEEDED");
    expect(res.output).toEqual({ echoed: "hi" });
    expect(h.events.map((e) => e.type)).toEqual([EventType.ToolCalled, EventType.ToolResult]);
    expect(h.updates[0]!.data.status).toBe("SUCCEEDED");
  });

  it("denies when a required scope is missing and emits PermissionDenied", async () => {
    const h = harness();
    h.registry.register(tool({ name: "mock.echo", requiredPermissions: ["mock:echo"] }));

    const res = await h.executor.run({
      runStepId: "s1",
      toolName: "mock.echo",
      input: {},
      permissions: [],
    });

    expect(res.status).toBe("DENIED");
    expect(h.events.map((e) => e.type)).toEqual([
      EventType.ToolCalled,
      EventType.PermissionDenied,
      EventType.ToolResult,
    ]);
    expect(h.updates[0]!.data.status).toBe("DENIED");
  });

  it("returns TIMEOUT when the handler exceeds timeoutMs", async () => {
    const h = harness();
    h.registry.register(
      tool({
        name: "mock.sleep",
        timeoutMs: 20,
        handler: () => new Promise((resolve) => setTimeout(resolve, 200)),
      }),
    );

    const res = await h.executor.run({
      runStepId: "s1",
      toolName: "mock.sleep",
      input: {},
      permissions: [],
    });

    expect(res.status).toBe("TIMEOUT");
    expect(h.updates[0]!.data.status).toBe("TIMEOUT");
  });

  it("retries an idempotent tool then finishes FAILED", async () => {
    const h = harness();
    const handler = vi.fn(async () => {
      throw new Error("boom");
    });
    h.registry.register(tool({ name: "mock.boom", idempotent: true, maxRetries: 2, handler }));

    const res = await h.executor.run({
      runStepId: "s1",
      toolName: "mock.boom",
      input: {},
      permissions: [],
    });

    expect(res.status).toBe("FAILED");
    expect(handler).toHaveBeenCalledTimes(3); // 1 + 2 retries
  });

  it("does not retry a non-idempotent tool", async () => {
    const h = harness();
    const handler = vi.fn(async () => {
      throw new Error("nope");
    });
    h.registry.register(tool({ name: "write", idempotent: false, maxRetries: 5, handler }));

    const res = await h.executor.run({
      runStepId: "s1",
      toolName: "write",
      input: {},
      permissions: [],
    });

    expect(res.status).toBe("FAILED");
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("FAILED on unknown tool (no registry entry)", async () => {
    const h = harness();
    const res = await h.executor.run({
      runStepId: "s1",
      toolName: "ghost",
      input: {},
      permissions: [],
    });
    expect(res.status).toBe("FAILED");
    expect(res.error).toBe("unknown_tool");
  });

  it("FAILED on input that fails the schema", async () => {
    const h = harness();
    h.registry.register(
      tool({ name: "mock.echo", inputSchema: z.object({ text: z.string() }) }),
    );
    const res = await h.executor.run({
      runStepId: "s1",
      toolName: "mock.echo",
      input: { text: 123 },
      permissions: [],
    });
    expect(res.status).toBe("FAILED");
    expect(res.error).toContain("validation");
  });

  it("throws NOT_FOUND when the step does not exist", async () => {
    const h = harness({ step: null });
    await expect(
      h.executor.run({ runStepId: "missing", toolName: "x", input: {}, permissions: [] }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

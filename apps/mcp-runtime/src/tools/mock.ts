import { z } from "zod";
import type { ToolRegistry } from "../registry/index.js";
import type { ToolContext, ToolDescriptor } from "../registry/types.js";

/** Sleep that rejects promptly when the executor's timeout aborts it. */
function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new Error("aborted"));
      },
      { once: true },
    );
  });
}

/**
 * Built-in mock tools (Milestone 9). They exercise every branch of the execution pipeline —
 * success, permission denial, timeout, failure/retry — with no filesystem or network. Real tools
 * (`fs.*`, `github.*`) arrive in M10/M11 and register the same way.
 */
const echo: ToolDescriptor<{ text: string }, { echoed: string }> = {
  name: "mock.echo",
  title: "Echo",
  description: "Returns the input text unchanged. Test tool.",
  inputSchema: z.object({ text: z.string().max(10000) }),
  inputJsonSchema: {
    type: "object",
    required: ["text"],
    properties: { text: { type: "string" } },
  },
  idempotent: true,
  requiredPermissions: ["mock:echo"],
  timeoutMs: 5000,
  maxRetries: 0,
  dangerLevel: "low",
  handler: async (input) => ({ echoed: input.text }),
};

const sleep: ToolDescriptor<{ ms: number }, { slept: number }> = {
  name: "mock.sleep",
  title: "Sleep",
  description: "Sleeps for the given milliseconds. Used to exercise timeouts.",
  inputSchema: z.object({ ms: z.number().int().min(0).max(60000) }),
  inputJsonSchema: {
    type: "object",
    required: ["ms"],
    properties: { ms: { type: "integer" } },
  },
  idempotent: true,
  requiredPermissions: ["mock:sleep"],
  timeoutMs: 100,
  maxRetries: 0,
  dangerLevel: "low",
  handler: async (input, ctx: ToolContext) => {
    await abortableSleep(input.ms, ctx.signal);
    return { slept: input.ms };
  },
};

const boom: ToolDescriptor<Record<string, never>, never> = {
  name: "mock.boom",
  title: "Boom",
  description: "Always throws. Idempotent, so it exercises retry then FAILED.",
  inputSchema: z.object({}),
  inputJsonSchema: { type: "object", properties: {} },
  idempotent: true,
  requiredPermissions: ["mock:boom"],
  timeoutMs: 5000,
  maxRetries: 2,
  dangerLevel: "low",
  handler: async () => {
    throw new Error("boom");
  },
};

export function registerMockTools(registry: ToolRegistry): void {
  registry.register(echo as ToolDescriptor);
  registry.register(sleep as ToolDescriptor);
  registry.register(boom as ToolDescriptor);
}

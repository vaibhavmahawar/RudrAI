import { type ToolCallStatus } from "@rudra/db";
import { EventType } from "@rudra/events";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import type { ToolRegistry } from "../registry/index.js";
import type { ToolDescriptor } from "../registry/types.js";
import type { ToolCallsRepository } from "../repository/tool-calls.repository.js";
import type { ToolEventsEmitter } from "../lib/tracing.js";

export interface RunToolInput {
  runStepId: string;
  toolName: string;
  input: Record<string, unknown>;
  permissions: string[];
}

export interface RunToolResult {
  status: ToolCallStatus;
  output: unknown;
  latencyMs: number;
  error?: string;
}

const OUTPUT_CAP = 8192;

/** Truncate large payloads before persistence/streaming (Level 9 §6). */
function capOutput(output: unknown): unknown {
  const json = JSON.stringify(output ?? null);
  if (json.length <= OUTPUT_CAP) return output;
  return { truncated: true, preview: json.slice(0, OUTPUT_CAP) };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class ToolTimeout extends Error {}

/**
 * The Level 9 §2 pipeline: resolve step → registry → validate → permission → execute (timeout +
 * idempotent retry) → trace → return. Every call with a valid step writes a `tool_calls` row and
 * emits `ToolCalled` then `ToolResult` (plus `PermissionDenied` on a denied scope check).
 */
export class ToolExecutor {
  constructor(
    private readonly registry: ToolRegistry,
    private readonly repo: ToolCallsRepository,
    private readonly events: ToolEventsEmitter,
    private readonly log: Logger,
  ) {}

  async run(req: RunToolInput): Promise<RunToolResult> {
    const step = await this.repo.resolveStep(req.runStepId);
    if (!step) {
      throw new AppError(ErrorCode.NOT_FOUND, "runStepId not found.");
    }

    const tool = this.registry.get(req.toolName);
    const granted = tool
      ? tool.requiredPermissions.every((scope) => req.permissions.includes(scope))
      : false;

    const toolCallId = await this.repo.create({
      runStepId: req.runStepId,
      toolName: req.toolName,
      input: req.input,
      permissionGranted: granted,
    });

    await this.events.emit({
      type: EventType.ToolCalled,
      projectId: step.projectId,
      runId: step.runId,
      runStepId: req.runStepId,
      payload: { toolCallId, toolName: req.toolName },
    });

    const startedMs = Date.now();
    const result = await this.resolve(tool, granted, req, {
      runStepId: req.runStepId,
      runId: step.runId,
      projectId: step.projectId,
    });
    const latencyMs = Date.now() - startedMs;

    await this.repo.update(toolCallId, {
      status: result.status,
      output: result.status === "SUCCEEDED" ? capOutput(result.output) : undefined,
      latencyMs,
      error: result.error ?? null,
    });

    if (result.status === "DENIED") {
      await this.events.emit({
        type: EventType.PermissionDenied,
        projectId: step.projectId,
        runId: step.runId,
        runStepId: req.runStepId,
        payload: {
          toolCallId,
          toolName: req.toolName,
          missingScopes: tool
            ? tool.requiredPermissions.filter((s) => !req.permissions.includes(s))
            : [],
        },
      });
    }

    await this.events.emit({
      type: EventType.ToolResult,
      projectId: step.projectId,
      runId: step.runId,
      runStepId: req.runStepId,
      payload: { toolCallId, toolName: req.toolName, status: result.status, latencyMs },
    });

    return { ...result, latencyMs };
  }

  /** Stages 2–6: registry/validate/permission/execute; produces the terminal status + output. */
  private async resolve(
    tool: ToolDescriptor | undefined,
    granted: boolean,
    req: RunToolInput,
    ctx: { runStepId: string; runId: string; projectId: string },
  ): Promise<Omit<RunToolResult, "latencyMs">> {
    if (!tool) {
      return { status: "FAILED", output: null, error: "unknown_tool" };
    }

    const parsed = tool.inputSchema.safeParse(req.input);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      return { status: "FAILED", output: null, error: `validation: ${issues}` };
    }

    if (!granted) {
      return { status: "DENIED", output: null, error: "permission_denied" };
    }

    return this.execute(tool, parsed.data, ctx);
  }

  /** Stage 5–6: timeout via abort race; bounded retry only for idempotent tools (Level 9 §5). */
  private async execute(
    tool: ToolDescriptor,
    input: unknown,
    ctx: { runStepId: string; runId: string; projectId: string },
  ): Promise<Omit<RunToolResult, "latencyMs">> {
    const maxAttempts = tool.idempotent ? tool.maxRetries + 1 : 1;

    for (let attempt = 1; ; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), tool.timeoutMs);
      try {
        const output = await Promise.race([
          tool.handler(input, { ...ctx, signal: controller.signal }),
          new Promise<never>((_, reject) => {
            controller.signal.addEventListener(
              "abort",
              () => reject(new ToolTimeout("timeout")),
              { once: true },
            );
          }),
        ]);
        return { status: "SUCCEEDED", output };
      } catch (err) {
        if (err instanceof ToolTimeout) {
          return { status: "TIMEOUT", output: null, error: "timeout" };
        }
        const message = err instanceof Error ? err.message : String(err);
        if (attempt < maxAttempts) {
          this.log.warn("tool attempt failed, retrying", {
            toolName: tool.name,
            attempt,
            err: message,
          });
          await delay(Math.min(2 ** (attempt - 1) * 10, 100));
          continue;
        }
        return { status: "FAILED", output: null, error: message };
      } finally {
        clearTimeout(timer);
      }
    }
  }
}

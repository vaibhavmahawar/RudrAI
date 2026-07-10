import type { ZodType } from "zod";

export type DangerLevel = "low" | "medium" | "high";

/** Execution context handed to a tool handler; `signal` aborts when the per-tool timeout fires. */
export interface ToolContext {
  runStepId: string;
  runId: string;
  projectId: string;
  signal: AbortSignal;
}

/**
 * A registered tool (Level 9 §3). `inputSchema` (zod) validates the call; `inputJsonSchema` is the
 * plain JSON-Schema shape returned by discovery so ai-engine can present the tool to the model
 * (Level 8 §6) without pulling zod into the seam.
 */
export interface ToolDescriptor<I = unknown, O = unknown> {
  name: string;
  title: string;
  description: string;
  inputSchema: ZodType<I>;
  inputJsonSchema: Record<string, unknown>;
  idempotent: boolean;
  requiredPermissions: string[];
  timeoutMs: number;
  maxRetries: number;
  dangerLevel: DangerLevel;
  handler: (input: I, ctx: ToolContext) => Promise<O>;
}

/** Discovery view of a descriptor (no handler / internal zod object). */
export interface ToolInfo {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  idempotent: boolean;
  requiredPermissions: string[];
  timeoutMs: number;
  dangerLevel: DangerLevel;
}

export function toToolInfo(tool: ToolDescriptor): ToolInfo {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputJsonSchema,
    idempotent: tool.idempotent,
    requiredPermissions: tool.requiredPermissions,
    timeoutMs: tool.timeoutMs,
    dangerLevel: tool.dangerLevel,
  };
}

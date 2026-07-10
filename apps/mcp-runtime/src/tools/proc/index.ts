import { spawn } from "node:child_process";
import { z } from "zod";
import type { ToolRegistry } from "../../registry/index.js";
import type { ToolContext, ToolDescriptor } from "../../registry/types.js";
import { projectRoot, resolveInWorkspace, workspaceKey } from "../filesystem/sandbox.js";

const OUTPUT_CAP = 16 * 1024; // per-stream stdout/stderr cap (bytes of captured text)
const PROC_TIMEOUT_MS = 30_000;

interface ProcInput {
  command: string;
  args?: string[];
  cwd?: string;
}

interface ProcOutput {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

function cap(text: string): string {
  return text.length > OUTPUT_CAP ? `${text.slice(0, OUTPUT_CAP)}…(truncated)` : text;
}

/**
 * Constrained command execution (Milestone 18). Runs `command` + `args` as an argv (no shell, so no
 * `;`/`|`/`$()` injection) in the project sandbox, only if `command` is on the allowlist. The
 * executor supplies the abort signal (timeout) that kills the child; cwd is jailed to
 * `WORKSPACE_ROOT/{projectId}`. This is the safe subset of "run tests" — not a hostile-code sandbox
 * (OS/container isolation is deferred, Level 9 MCP1).
 */
export function registerProcTools(
  registry: ToolRegistry,
  workspaceRoot: string,
  allowlist: string[],
): void {
  const allowed = new Set(allowlist.map((c) => c.trim()).filter(Boolean));

  const run: ToolDescriptor<ProcInput, ProcOutput> = {
    name: "proc.run",
    title: "Run command",
    description:
      "Run an allowlisted command (e.g. a test runner) as an argv in the project workspace. " +
      "No shell; cwd is sandboxed. Returns exit code, stdout, and stderr.",
    inputSchema: z.object({
      command: z.string().min(1).max(256),
      args: z.array(z.string().max(4096)).max(64).optional(),
      cwd: z.string().min(1).max(1024).optional(),
    }),
    inputJsonSchema: {
      type: "object",
      required: ["command"],
      properties: {
        command: { type: "string", description: "Allowlisted executable (no shell)" },
        args: { type: "array", items: { type: "string" } },
        cwd: { type: "string", description: "Workspace-relative working directory (default root)" },
      },
    },
    idempotent: false,
    requiredPermissions: ["proc:exec"],
    timeoutMs: PROC_TIMEOUT_MS,
    maxRetries: 0,
    dangerLevel: "high",
    handler: async (input, ctx) => runCommand(input, ctx, workspaceRoot, allowed),
  };

  registry.register(run as ToolDescriptor);
}

function runCommand(
  input: ProcInput,
  ctx: ToolContext,
  workspaceRoot: string,
  allowed: Set<string>,
): Promise<ProcOutput> {
  if (!allowed.has(input.command)) {
    // Do not echo the requested command back verbatim beyond its name; it is caller-controlled.
    throw new Error(`command not allowed: ${input.command}`);
  }

  return (async () => {
    const key = workspaceKey(ctx.projectId, ctx.runId);
    const cwd = input.cwd
      ? await resolveInWorkspace(workspaceRoot, key, input.cwd)
      : projectRoot(workspaceRoot, key);

    return await new Promise<ProcOutput>((resolve, reject) => {
      const child = spawn(input.command, input.args ?? [], {
        cwd,
        shell: false,
        signal: ctx.signal,
        env: { PATH: process.env.PATH ?? "" },
      });

      let stdout = "";
      let stderr = "";
      let timedOut = false;
      child.stdout.on("data", (chunk: Buffer) => {
        if (stdout.length < OUTPUT_CAP) stdout += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk: Buffer) => {
        if (stderr.length < OUTPUT_CAP) stderr += chunk.toString("utf8");
      });

      child.on("error", (err: NodeJS.ErrnoException) => {
        // AbortError => executor timeout killed the child; surface as TIMEOUT upstream.
        if (err.name === "AbortError" || ctx.signal.aborted) {
          timedOut = true;
          reject(new Error("timeout"));
          return;
        }
        reject(err);
      });

      child.on("close", (code) => {
        resolve({ exitCode: code, stdout: cap(stdout), stderr: cap(stderr), timedOut });
      });
    });
  })();
}

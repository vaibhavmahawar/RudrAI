import os from "node:os";
import path from "node:path";
import { mkdtemp, mkdir } from "node:fs/promises";
import { beforeEach, describe, expect, it } from "vitest";
import { ToolRegistry } from "../../registry/index.js";
import type { ToolContext, ToolDescriptor } from "../../registry/types.js";
import { projectRoot } from "../filesystem/sandbox.js";
import { registerProcTools } from "./index.js";

const PROJECT = "prj1";
const ALLOWLIST = ["node"];
let workspaceRoot: string;
let registry: ToolRegistry;

function ctx(): ToolContext {
  return { runStepId: "s1", runId: "r1", projectId: PROJECT, signal: new AbortController().signal };
}

async function call<O = unknown>(input: unknown): Promise<O> {
  const tool = registry.get("proc.run") as ToolDescriptor<unknown, O>;
  return tool.handler(input, ctx());
}

beforeEach(async () => {
  workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "rudra-proc-"));
  await mkdir(projectRoot(workspaceRoot, PROJECT), { recursive: true });
  registry = new ToolRegistry();
  registerProcTools(registry, workspaceRoot, ALLOWLIST);
});

describe("proc.run tool", () => {
  it("registers with proc:exec, high danger, non-idempotent", () => {
    const tool = registry.get("proc.run")!;
    expect(tool.requiredPermissions).toEqual(["proc:exec"]);
    expect(tool.dangerLevel).toBe("high");
    expect(tool.idempotent).toBe(false);
  });

  it("runs an allowlisted command and captures stdout + exit 0", async () => {
    const res = await call<{ exitCode: number; stdout: string; stderr: string }>({
      command: "node",
      args: ["-e", "process.stdout.write('hi')"],
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).toBe("hi");
  });

  it("returns a non-zero exit code without throwing (command ran)", async () => {
    const res = await call<{ exitCode: number }>({
      command: "node",
      args: ["-e", "process.exit(3)"],
    });
    expect(res.exitCode).toBe(3);
  });

  it("captures stderr", async () => {
    const res = await call<{ stderr: string }>({
      command: "node",
      args: ["-e", "process.stderr.write('boom')"],
    });
    expect(res.stderr).toBe("boom");
  });

  it("refuses a non-allowlisted command without executing", async () => {
    await expect(call({ command: "rm", args: ["-rf", "/"] })).rejects.toThrow("command not allowed");
  });

  it("rejects a cwd that escapes the workspace", async () => {
    await expect(call({ command: "node", args: ["-v"], cwd: "../.." })).rejects.toThrow(
      "path escapes the project workspace",
    );
  });
});

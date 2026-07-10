import os from "node:os";
import path from "node:path";
import { mkdtemp, mkdir } from "node:fs/promises";
import { beforeEach, describe, expect, it } from "vitest";
import { ToolRegistry } from "../../registry/index.js";
import type { ToolContext, ToolDescriptor } from "../../registry/types.js";
import { projectRoot } from "./sandbox.js";
import { registerFilesystemTools } from "./index.js";

const PROJECT = "prj1";
let workspaceRoot: string;
let registry: ToolRegistry;

function ctx(): ToolContext {
  return {
    runStepId: "s1",
    runId: "r1",
    projectId: PROJECT,
    signal: new AbortController().signal,
  };
}

// Invoke a tool handler directly (the M9 executor path is covered by executor.test.ts).
async function call<O = unknown>(name: string, input: unknown): Promise<O> {
  const tool = registry.get(name) as ToolDescriptor<unknown, O>;
  return tool.handler(input, ctx());
}

beforeEach(async () => {
  workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "rudra-fs-"));
  await mkdir(projectRoot(workspaceRoot, PROJECT), { recursive: true });
  registry = new ToolRegistry();
  registerFilesystemTools(registry, workspaceRoot);
});

describe("filesystem tools", () => {
  it("registers the four fs tools with fs:* scopes", () => {
    const names = registry.list().map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining(["fs.read", "fs.write", "fs.list", "fs.search"]),
    );
    expect(registry.get("fs.write")!.requiredPermissions).toEqual(["fs:write"]);
    expect(registry.get("fs.read")!.requiredPermissions).toEqual(["fs:read"]);
    expect(registry.get("fs.write")!.idempotent).toBe(false);
    expect(registry.get("fs.read")!.idempotent).toBe(true);
  });

  it("write then read round-trips content and creates parent dirs", async () => {
    const w = await call<{ path: string; bytes: number }>("fs.write", {
      path: "docs/a.txt",
      content: "hello",
    });
    expect(w.bytes).toBe(5);

    const r = await call<{ path: string; content: string }>("fs.read", { path: "docs/a.txt" });
    expect(r.content).toBe("hello");
  });

  it("lists directory entries sorted and typed", async () => {
    await call("fs.write", { path: "z.txt", content: "z" });
    await call("fs.write", { path: "sub/a.txt", content: "a" });

    const res = await call<{ entries: { name: string; type: string; size: number }[] }>("fs.list", {
      path: ".",
    });
    expect(res.entries.map((e) => e.name)).toEqual(["sub", "z.txt"]);
    expect(res.entries.find((e) => e.name === "sub")!.type).toBe("dir");
    expect(res.entries.find((e) => e.name === "z.txt")!.type).toBe("file");
  });

  it("searches for a substring and returns path + line + text", async () => {
    await call("fs.write", { path: "a.txt", content: "one\nneedle here\nthree" });
    await call("fs.write", { path: "sub/b.txt", content: "no match" });

    const res = await call<{ matches: { path: string; line: number; text: string }[] }>(
      "fs.search",
      { query: "needle" },
    );
    expect(res.matches).toHaveLength(1);
    expect(res.matches[0]!.path).toBe("a.txt");
    expect(res.matches[0]!.line).toBe(2);
    expect(res.matches[0]!.text).toContain("needle");
  });

  it("fails to read a missing file", async () => {
    await expect(call("fs.read", { path: "nope.txt" })).rejects.toThrow();
  });

  it("fails to read a directory", async () => {
    await call("fs.write", { path: "d/x.txt", content: "x" });
    await expect(call("fs.read", { path: "d" })).rejects.toThrow("directory");
  });

  it("rejects a traversal path with a safe message and writes nothing outside root", async () => {
    await expect(
      call("fs.write", { path: "../escape.txt", content: "x" }),
    ).rejects.toThrow("path escapes the project workspace");
  });
});

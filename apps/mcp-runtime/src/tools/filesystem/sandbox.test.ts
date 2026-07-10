import os from "node:os";
import path from "node:path";
import { mkdtemp, mkdir, writeFile, symlink } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PathEscapeError, projectRoot, resolveInWorkspace } from "./sandbox.js";

const PROJECT = "prj1";
let workspaceRoot: string;

beforeEach(async () => {
  workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "rudra-sbx-"));
  await mkdir(projectRoot(workspaceRoot, PROJECT), { recursive: true });
});

afterEach(async () => {
  // tmp dirs are reaped by the OS; nothing to clean deterministically.
});

describe("resolveInWorkspace", () => {
  it("resolves a nested relative path inside the project root", async () => {
    const abs = await resolveInWorkspace(workspaceRoot, PROJECT, "a/b/c.txt");
    expect(abs).toBe(path.join(projectRoot(workspaceRoot, PROJECT), "a/b/c.txt"));
  });

  it("resolves the root itself for '.'", async () => {
    const abs = await resolveInWorkspace(workspaceRoot, PROJECT, ".");
    expect(abs).toBe(projectRoot(workspaceRoot, PROJECT));
  });

  it("rejects a parent-traversal escape", async () => {
    await expect(
      resolveInWorkspace(workspaceRoot, PROJECT, "../../etc/passwd"),
    ).rejects.toBeInstanceOf(PathEscapeError);
  });

  it("normalizes a leading-slash path to workspace-relative (stays jailed)", async () => {
    const abs = await resolveInWorkspace(workspaceRoot, PROJECT, "/etc/passwd");
    // Treated as root-relative — resolves INSIDE the sandbox, never the host's /etc/passwd.
    expect(abs).toBe(path.join(projectRoot(workspaceRoot, PROJECT), "etc/passwd"));
  });

  it("rejects a symlink that points outside the project root", async () => {
    const outside = await mkdtemp(path.join(os.tmpdir(), "rudra-out-"));
    await writeFile(path.join(outside, "secret.txt"), "top secret");
    const link = path.join(projectRoot(workspaceRoot, PROJECT), "escape");
    await symlink(outside, link);

    await expect(
      resolveInWorkspace(workspaceRoot, PROJECT, "escape/secret.txt"),
    ).rejects.toBeInstanceOf(PathEscapeError);
  });

  it("never leaks an absolute path in the error message", async () => {
    await expect(
      resolveInWorkspace(workspaceRoot, PROJECT, "../../../etc/passwd"),
    ).rejects.toThrowError("path escapes the project workspace");
  });
});

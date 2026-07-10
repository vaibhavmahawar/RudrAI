import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hasTemplate, seedWorkspace } from "./templates.js";

function tempRoot(): string {
  return mkdtempSync(path.join(tmpdir(), "rudra-tpl-"));
}

describe("seedWorkspace", () => {
  it("seeds a react_vite skeleton with a runnable, visible root", () => {
    const root = tempRoot();
    const res = seedWorkspace(root, "proj", "run1", "react_vite");
    expect(res.seeded).toBe(true);
    expect(res.fileCount).toBeGreaterThan(0);

    const ws = path.join(root, "proj", "run1");
    expect(existsSync(path.join(ws, "package.json"))).toBe(true);
    expect(existsSync(path.join(ws, "index.html"))).toBe(true);
    expect(existsSync(path.join(ws, "src", "main.jsx"))).toBe(true);
    const pkg = JSON.parse(readFileSync(path.join(ws, "package.json"), "utf8"));
    expect(pkg.scripts.dev).toBe("vite");
  });

  it("seeds full-stack react_express under client/ and server/ with a root route", () => {
    const root = tempRoot();
    seedWorkspace(root, "proj", "run2", "react_express");
    const ws = path.join(root, "proj", "run2");
    expect(existsSync(path.join(ws, "client", "package.json"))).toBe(true);
    expect(existsSync(path.join(ws, "server", "src", "server.js"))).toBe(true);
    const server = readFileSync(path.join(ws, "server", "src", "server.js"), "utf8");
    expect(server).toContain("app.get('/'");
  });

  it("is non-destructive: never overwrites a file a role already wrote", () => {
    const root = tempRoot();
    const ws = path.join(root, "proj", "run3");
    seedWorkspace(root, "proj", "run3", "node_api");
    const server = path.join(ws, "src", "server.js");
    writeFileSync(server, "// role edit\n");
    const res = seedWorkspace(root, "proj", "run3", "node_api");
    expect(res.fileCount).toBe(0);
    expect(readFileSync(server, "utf8")).toBe("// role edit\n");
  });

  it("no-ops for unknown or absent stacks", () => {
    const root = tempRoot();
    expect(seedWorkspace(root, "p", "r", "auto")).toEqual({ seeded: false, fileCount: 0 });
    expect(seedWorkspace(root, "p", "r", undefined)).toEqual({ seeded: false, fileCount: 0 });
    expect(hasTemplate("react_vite")).toBe(true);
    expect(hasTemplate("auto")).toBe(false);
  });
});

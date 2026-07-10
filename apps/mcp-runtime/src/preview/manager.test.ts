import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  collectExternalImports,
  collectMissingStyleImports,
  hasReactSource,
  PreviewManager,
  undeclaredImports,
} from "./manager.js";

let workspaceRoot: string;
const managers: PreviewManager[] = [];

async function makeWorkspace(
  projectId: string,
  runId: string,
  files: Record<string, string>,
): Promise<void> {
  workspaceRoot = await mkdtemp(path.join(tmpdir(), "rudra-preview-"));
  const root = path.join(workspaceRoot, projectId, runId);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content, "utf8");
  }
}

afterEach(async () => {
  await Promise.all(managers.map((m) => m.stopAll()));
  managers.length = 0;
  if (workspaceRoot) await rm(workspaceRoot, { recursive: true, force: true });
});

describe("PreviewManager", () => {
  it("serves a root index.html as an app and reports kind=app", async () => {
    await makeWorkspace("p1", "r1", {
      "index.html": "<!doctype html><title>hi</title><h1>Calc</h1>",
      "app.js": "console.log('x')",
    });
    const manager = new PreviewManager(workspaceRoot);
    managers.push(manager);

    const info = await manager.start("p1", "r1");
    expect(info.runId).toBe("r1");
    expect(info.kind).toBe("app");
    expect(info.fileCount).toBe(2);

    const res = await fetch(info.url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toContain("<h1>Calc</h1>");

    const js = await fetch(`${info.url}/app.js`);
    expect(js.headers.get("content-type")).toContain("javascript");
  });

  it("falls back to a file browser when there is no root index.html", async () => {
    await makeWorkspace("p2", "r2", { "calculator.js": "module.exports = {}" });
    const manager = new PreviewManager(workspaceRoot);
    managers.push(manager);

    const info = await manager.start("p2", "r2");
    expect(info.kind).toBe("browser");

    const res = await fetch(info.url);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("calculator.js");

    const file = await fetch(`${info.url}/calculator.js`);
    expect(await file.text()).toContain("module.exports");
  });

  it("reflects an index.html written after the server started (kind flips to app)", async () => {
    await makeWorkspace("p5", "r5", { "notes.txt": "wip" });
    const manager = new PreviewManager(workspaceRoot);
    managers.push(manager);

    const info = await manager.start("p5", "r5");
    expect(info.kind).toBe("browser");

    // A later step writes the entry point into the live workspace.
    await writeFile(
      path.join(workspaceRoot, "p5", "r5", "index.html"),
      "<h1>Now an app</h1>",
      "utf8",
    );

    const refreshed = await manager.status("p5", "r5");
    expect(refreshed?.kind).toBe("app");
    expect(refreshed?.fileCount).toBe(2);

    const res = await fetch(info.url);
    expect(await res.text()).toContain("Now an app");
  });

  it("blocks path traversal outside the workspace", async () => {
    await makeWorkspace("p3", "r3", { "index.html": "<h1>ok</h1>" });
    const manager = new PreviewManager(workspaceRoot);
    managers.push(manager);
    const info = await manager.start("p3", "r3");

    const res = await fetch(`${info.url}/../../etc/hosts`, { redirect: "manual" });
    // The server never serves anything outside the project root (403 or 404, never 200 + file).
    expect(res.status).not.toBe(200);
  });

  it("is idempotent and stoppable", async () => {
    await makeWorkspace("p4", "r4", { "index.html": "<h1>ok</h1>" });
    const manager = new PreviewManager(workspaceRoot);
    managers.push(manager);

    const first = await manager.start("p4", "r4");
    const second = await manager.start("p4", "r4");
    expect(second.port).toBe(first.port);
    expect((await manager.status("p4", "r4"))?.port).toBe(first.port);

    expect(await manager.stop("p4", "r4")).toBe(true);
    expect(await manager.status("p4", "r4")).toBeNull();
    expect(await manager.stop("p4", "r4")).toBe(false);
  });
});

describe("scaffold detection", () => {
  it("detects React source and its external (non-relative, non-builtin) imports", async () => {
    await makeWorkspace("s1", "r1", {
      "client/src/App.jsx":
        "import React from 'react';\n" +
        "import axios from 'axios';\n" +
        "import Clock from './components/Clock';\n" +
        "import fs from 'fs';\n" +
        "import { format } from 'date-fns/fp';\n",
      "client/src/components/Clock.jsx": "export default () => null;\n",
    });
    const client = path.join(workspaceRoot, "s1", "r1", "client");

    expect(hasReactSource(client)).toBe(true);
    const deps = collectExternalImports(client);
    expect(deps.has("axios")).toBe(true);
    expect(deps.has("date-fns")).toBe(true); // subpath collapses to the package name
    expect(deps.has("react")).toBe(true);
    expect(deps.has("./components/Clock")).toBe(false); // relative import ignored
    expect(deps.has("fs")).toBe(false); // node builtin ignored
  });

  it("reports no React source for a plain (non-JSX) directory", async () => {
    await makeWorkspace("s2", "r2", { "server/index.js": "console.log(1);\n" });
    expect(hasReactSource(path.join(workspaceRoot, "s2", "r2", "server"))).toBe(false);
  });

  it("ignores node:-prefixed builtins when collecting imports", async () => {
    await makeWorkspace("s3", "r3", {
      "src/server.js":
        "const http = require('node:http');\n" +
        "const express = require('express');\n" +
        "const axios = require('axios');\n",
    });
    const deps = collectExternalImports(path.join(workspaceRoot, "s3", "r3"));
    expect(deps.has("express")).toBe(true);
    expect(deps.has("axios")).toBe(true);
    expect(deps.has("node:http")).toBe(false);
  });
});

describe("collectMissingStyleImports", () => {
  it("finds relative stylesheet imports (with and without `from`) that don't exist", async () => {
    await makeWorkspace("st1", "r1", {
      "src/App.jsx": "import './App.css';\nimport styles from './theme.scss';\n",
      "src/App.css": "body{}\n", // exists → not reported
      "src/Missing.jsx": "import './Missing.css';\n", // missing → reported
    });
    const root = path.join(workspaceRoot, "st1", "r1");
    expect(collectMissingStyleImports(root)).toEqual([
      path.join("src", "Missing.css"),
      path.join("src", "theme.scss"),
    ]);
  });

  it("ignores bare-package style imports and matched files", async () => {
    await makeWorkspace("st2", "r2", {
      "src/main.jsx": "import 'normalize.css';\nimport './index.css';\n",
      "src/index.css": "*{}\n",
    });
    expect(collectMissingStyleImports(path.join(workspaceRoot, "st2", "r2"))).toEqual([]);
  });
});

describe("undeclaredImports", () => {
  it("returns imports missing from every dependency field, sorted", () => {
    const pkg = {
      dependencies: { express: "^4.19.2" },
      devDependencies: { vitest: "^2.0.0" },
    };
    const imports = new Set(["express", "axios", "vitest", "dotenv"]);
    expect(undeclaredImports(pkg, imports)).toEqual(["axios", "dotenv"]);
  });

  it("returns nothing when all imports are already declared", () => {
    const pkg = { dependencies: { express: "^4.19.2", axios: "^1.7.0" } };
    expect(undeclaredImports(pkg, new Set(["express", "axios"]))).toEqual([]);
  });
});

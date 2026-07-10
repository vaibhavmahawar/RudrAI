import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { planFor } from "./recipes.js";

let root: string;

async function scaffold(files: Record<string, string>): Promise<void> {
  root = await mkdtemp(path.join(tmpdir(), "rudra-recipes-"));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, content, "utf8");
  }
}

afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

describe("planFor", () => {
  it("maps an explicit stack id to its recipe (react_vite ⇒ one node service)", async () => {
    await scaffold({ "package.json": "{}" });
    const plan = planFor("react_vite", root);
    expect(plan.kind).toBe("process");
    if (plan.kind === "process") {
      expect(plan.services).toHaveLength(1);
      expect(plan.services[0]!.runtime).toBe("node");
      expect(plan.services[0]!.start(5173)).toContain("vite");
    }
  });

  it("full-stack recipe yields a primary client + a server service", async () => {
    await scaffold({ "client/package.json": "{}", "server/package.json": "{}" });
    const plan = planFor("react_fastapi", root);
    expect(plan.kind).toBe("process");
    if (plan.kind === "process") {
      expect(plan.services).toHaveLength(2);
      const primary = plan.services.find((s) => s.primary);
      expect(primary?.cwd).toBe("client");
      expect(plan.services.some((s) => s.runtime === "python")).toBe(true);
    }
  });

  it("static-family stacks (library/cli) never run a process", async () => {
    await scaffold({ "index.js": "1" });
    expect(planFor("node_package", root).kind).toBe("static");
    expect(planFor("cli_node", root).kind).toBe("static");
  });

  it("auto detects Vite from package.json dependencies", async () => {
    await scaffold({
      "package.json": JSON.stringify({ dependencies: { vite: "^5", react: "^18" } }),
    });
    const plan = planFor("auto", root);
    expect(plan.kind).toBe("process");
    if (plan.kind === "process") expect(plan.services[0]!.start(1).join(" ")).toContain("vite");
  });

  it("auto detects a FastAPI backend from requirements.txt + app/main.py", async () => {
    await scaffold({ "requirements.txt": "fastapi", "app/main.py": "app = 1" });
    const plan = planFor("auto", root);
    expect(plan.kind).toBe("process");
    if (plan.kind === "process") expect(plan.services[0]!.runtime).toBe("python");
  });

  it("auto falls back to static for a buildless site", async () => {
    await scaffold({ "index.html": "<h1>hi</h1>", "styles.css": "body{}" });
    expect(planFor("auto", root).kind).toBe("static");
  });
});

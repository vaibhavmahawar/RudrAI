import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * Launch recipes for the live Run stage. A recipe turns a run's stack (or a file-detection guess for
 * `auto`) into a concrete plan: either serve static files, or run one/more dev-server processes.
 *
 * Commands are argv arrays (no shell — no injection). `{port}` is injected at start time by the
 * supervisor. All commands come from this file (never user input); the only variable parts are the
 * server-derived cwd and the allocated port.
 */

export type Runtime = "node" | "python";

export interface ServiceSpec {
  /** Short label shown in the UI (e.g. "web", "api"). */
  name: string;
  /** Workspace-relative directory the service lives in ("" = run root). */
  cwd: string;
  runtime: Runtime;
  /** Ordered install commands (each an argv); run to completion before start. */
  install: string[][];
  /** Start command as argv; receives the allocated port. Long-lived (a dev server). */
  start: (port: number) => string[];
  /** Extra env for the start command (e.g. PORT for apps that read it). */
  env?: (port: number) => Record<string, string>;
  /** The service whose URL is the preview the user opens (the UI). */
  primary: boolean;
}

export type LaunchPlan = { kind: "static" } | { kind: "process"; services: ServiceSpec[] };

const NPM_INSTALL: string[][] = [["npm", "install"]];

function vite(cwd: string, primary: boolean): ServiceSpec {
  return {
    name: cwd ? "web" : "app",
    cwd,
    runtime: "node",
    install: NPM_INSTALL,
    start: (p) => ["npx", "vite", "--port", String(p), "--strictPort", "--host", "127.0.0.1"],
    primary,
  };
}

function next(cwd: string, primary: boolean): ServiceSpec {
  return {
    name: cwd ? "web" : "app",
    cwd,
    runtime: "node",
    install: NPM_INSTALL,
    start: (p) => ["npx", "next", "dev", "-p", String(p), "-H", "127.0.0.1"],
    primary,
  };
}

function nodeApi(cwd: string, primary: boolean): ServiceSpec {
  return {
    name: cwd ? "api" : "app",
    cwd,
    runtime: "node",
    install: NPM_INSTALL,
    start: () => ["npm", "start"],
    env: (p) => ({ PORT: String(p), HOST: "127.0.0.1" }),
    primary,
  };
}

function fastapi(cwd: string, primary: boolean): ServiceSpec {
  return {
    name: cwd ? "api" : "app",
    cwd,
    runtime: "python",
    install: [
      ["python3", "-m", "venv", ".venv"],
      [".venv/bin/pip", "install", "-r", "requirements.txt"],
    ],
    start: (p) => [
      ".venv/bin/python",
      "-m",
      "uvicorn",
      "app.main:app",
      "--port",
      String(p),
      "--host",
      "127.0.0.1",
    ],
    primary,
  };
}

function readPackageDeps(dir: string): Record<string, string> {
  try {
    const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    return { ...pkg.dependencies, ...pkg.devDependencies };
  } catch {
    return {};
  }
}

function scriptsDev(dir: string): string {
  try {
    const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
    };
    return pkg.scripts?.dev ?? "";
  } catch {
    return "";
  }
}

/** Best-effort single service for a directory; null when it isn't a runnable node/python app. */
function detectAt(root: string, cwd: string, primary: boolean): ServiceSpec | null {
  const dir = path.join(root, cwd);
  if (existsSync(path.join(dir, "package.json"))) {
    const deps = readPackageDeps(dir);
    const dev = scriptsDev(dir);
    if (deps.next) return next(cwd, primary);
    if (deps.vite || dev.includes("vite")) return vite(cwd, primary);
    return nodeApi(cwd, primary);
  }
  const hasReqs = existsSync(path.join(dir, "requirements.txt"));
  const hasFastapiEntry =
    existsSync(path.join(dir, "app", "main.py")) || existsSync(path.join(dir, "main.py"));
  if (hasReqs && hasFastapiEntry) return fastapi(cwd, primary);
  return null;
}

/** File-detection fallback for `auto`/unknown stacks. */
export function detect(root: string): LaunchPlan {
  const rootIndex = existsSync(path.join(root, "index.html"));
  const rootPkg = existsSync(path.join(root, "package.json"));

  // Full-stack layout: a client and a server directory.
  if (existsSync(path.join(root, "client")) && existsSync(path.join(root, "server"))) {
    const services: ServiceSpec[] = [];
    const client = detectAt(root, "client", true);
    const server = detectAt(root, "server", false);
    if (client) services.push(client);
    if (server) services.push(server);
    if (services.length > 0) return { kind: "process", services };
  }

  // Buildless static site: an entry point and no build tooling.
  if (rootIndex && !rootPkg) return { kind: "static" };

  const single = detectAt(root, "", true);
  if (single) return { kind: "process", services: [single] };

  return { kind: "static" };
}

const RECIPES: Record<string, (root: string) => LaunchPlan> = {
  static: () => ({ kind: "static" }),
  cli_node: () => ({ kind: "static" }),
  python_library: () => ({ kind: "static" }),
  node_package: () => ({ kind: "static" }),
  react_vite: () => ({ kind: "process", services: [vite("", true)] }),
  nextjs: () => ({ kind: "process", services: [next("", true)] }),
  node_api: () => ({ kind: "process", services: [nodeApi("", true)] }),
  python_fastapi: () => ({ kind: "process", services: [fastapi("", true)] }),
  react_express: () => ({
    kind: "process",
    services: [vite("client", true), nodeApi("server", false)],
  }),
  react_fastapi: () => ({
    kind: "process",
    services: [vite("client", true), fastapi("server", false)],
  }),
};

/**
 * Resolve a launch plan from the run's stack id, falling back to file detection for `auto`, an
 * unknown id, or a missing stack.
 */
export function planFor(stack: string | undefined, root: string): LaunchPlan {
  const recipe = stack ? RECIPES[stack] : undefined;
  return recipe ? recipe(root) : detect(root);
}

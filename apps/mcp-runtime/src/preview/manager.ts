import { type ChildProcess, spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import {
  type Dirent,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  type Stats,
  writeFileSync,
} from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { projectRoot, workspaceKey } from "../tools/filesystem/sandbox.js";
import { type LaunchPlan, planFor, type ServiceSpec } from "./recipes.js";
import { type RuntimeVerifyResult, verifyPreviewUrl } from "./verify.js";

/**
 * Preview/Run stage (post-M30). After the roles write a run into `WORKSPACE_ROOT/{projectId}/{runId}`
 * this exposes that run over HTTP so a human can open what Rudra built. Two modes:
 *
 *  - static: a buildless site (root index.html) or a generated file browser — served directly.
 *  - process: a real dev server. The supervisor runs the stack's install step, spawns the
 *    dev-server process(es) on allocated ports, waits for readiness, and returns the live URL.
 *    Install/start run generated code on the host (no container isolation — same posture as the
 *    proc.run tool), bound to loopback and to install/readiness timeouts.
 *
 * `start` is non-blocking: for a process app it returns immediately in phase "installing" and the
 * pipeline advances in the background (installing → starting → running | failed). Callers poll
 * `status`, which also carries a tail of the combined build/run logs.
 */

const INSTALL_TIMEOUT_MS = 300_000; // per install command
const READY_TIMEOUT_MS = 90_000; // wait for a service port to accept connections
const READY_POLL_MS = 500;
const LOG_CAP = 400; // ring buffer of recent log lines
// Grace after the primary is ready to let secondary services surface an immediate startup crash
// (e.g. an ESM/CJS syntax error exits within ~100ms) before we declare the preview healthy.
const SECONDARY_SETTLE_MS = 1_500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type PreviewPhase = "installing" | "starting" | "running" | "failed";

export interface PreviewServiceInfo {
  name: string;
  url: string;
}

export interface PreviewInfo {
  projectId: string;
  runId: string;
  status: "running";
  phase: PreviewPhase;
  /** Navigable URL of the primary service; "" until phase === "running". */
  url: string;
  port: number | null;
  /** "app" ⇒ opens a UI; "browser" ⇒ generated file listing (static only). */
  kind: "app" | "browser";
  fileCount: number;
  services: PreviewServiceInfo[];
  logs: string[];
  error: string | null;
  startedAt: string;
}

interface ProcService {
  spec: ServiceSpec;
  /** Port we assigned + injected via PORT env / flags. */
  port: number;
  /** Port sniffed from the dev server's own log output (authoritative when set). */
  detectedPort?: number;
  /** Rolling tail of (ANSI-stripped) log text, so a URL split across chunks is still matched. */
  sniffBuf?: string;
  /** Has this service accepted a TCP connection yet? Gates URL exposure. */
  ready: boolean;
  /** Process exited non-zero without us stopping it (a startup/runtime crash). */
  crashed?: boolean;
  proc?: ChildProcess;
}

interface Entry {
  projectId: string;
  runId: string;
  root: string;
  startedAt: string;
  mode: "static" | "process";
  // static mode
  server?: http.Server;
  // process mode
  phase: PreviewPhase;
  url: string;
  services: ProcService[];
  logs: string[];
  error: string | null;
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".map": "application/json; charset=utf-8",
};

function contentTypeFor(file: string): string {
  const ext = path.extname(file).toLowerCase();
  return CONTENT_TYPES[ext] ?? "text/plain; charset=utf-8";
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function countFiles(dir: string, cap = 5000): Promise<number> {
  let count = 0;
  const stack: string[] = [dir];
  while (stack.length > 0 && count < cap) {
    const current = stack.pop() as string;
    let entries: Dirent[];
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isDirectory()) stack.push(path.join(current, e.name));
      else count += 1;
    }
  }
  return count;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Dev servers (Vite, Next, …) colorize their output. The escape codes land between characters we
// need to parse ("http://localhost:" <esc> "5175"), so strip them before matching and logging.
// eslint-disable-next-line no-control-regex -- matching ANSI escape sequences by design.
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
function stripAnsi(s: string): string {
  return s.replace(ANSI, "");
}

/** package.json scripts for a directory (empty when absent/unreadable). */
function readScripts(dir: string): Record<string, string> {
  try {
    const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
    };
    return pkg.scripts ?? {};
  } catch {
    return {};
  }
}

// Common entry files for a plain Node server that ships no dev/start script.
const NODE_ENTRIES = [
  "server.js",
  "app.js",
  "index.js",
  "src/server.js",
  "src/index.js",
  "src/app.js",
  "main.js",
];

const SOURCE_EXT = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"]);
const NODE_BUILTINS = new Set([
  "assert", "buffer", "child_process", "crypto", "dns", "events", "fs", "http", "https", "net",
  "os", "path", "process", "querystring", "stream", "string_decoder", "tls", "url", "util", "zlib",
]);
const IMPORT_RE = /(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Walk a directory (skipping node_modules/dotdirs) collecting relative file paths, capped. */
function walkFiles(dir: string, base = dir, out: string[] = [], cap = 400): string[] {
  if (out.length >= cap) return out;
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (out.length >= cap) break;
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(abs, base, out, cap);
    else out.push(path.relative(base, abs));
  }
  return out;
}

/** True if the directory contains React/JSX source (so it's worth scaffolding a Vite app around). */
export function hasReactSource(cwd: string): boolean {
  return walkFiles(cwd).some((f) => f.endsWith(".jsx") || f.endsWith(".tsx"));
}

/** Bare (non-relative) package specifiers imported anywhere in the source tree, minus builtins. */
export function collectExternalImports(cwd: string): Set<string> {
  const deps = new Set<string>();
  for (const rel of walkFiles(cwd)) {
    if (!SOURCE_EXT.has(path.extname(rel))) continue;
    let text: string;
    try {
      text = readFileSync(path.join(cwd, rel), "utf8");
    } catch {
      continue;
    }
    for (const m of text.matchAll(IMPORT_RE)) {
      const spec = m[1] ?? m[2];
      // Skip relative/absolute paths and `node:`-prefixed builtins (node:fs, node:path, …).
      if (!spec || spec.startsWith(".") || spec.startsWith("/") || spec.startsWith("node:")) continue;
      // Package name: "@scope/pkg/sub" -> "@scope/pkg", "pkg/sub" -> "pkg".
      const parts = spec.split("/");
      const name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
      if (name && !NODE_BUILTINS.has(name)) deps.add(name);
    }
  }
  return deps;
}

// Side-effect stylesheet imports (`import './x.css'`) have no `from`, so the generic IMPORT_RE
// misses them; this matches both `import './x.css'` and `import s from './x.css'` (css/scss/sass/less).
const STYLE_IMPORT_RE = /import\s+(?:[^'"]*?from\s*)?['"](\.[^'"]+?\.(?:css|scss|sass|less))['"]/g;

/**
 * Relative-imported stylesheets that don't exist on disk (paths relative to `cwd`). A ubiquitous
 * model mistake — a component does `import './X.css'` but never creates the file — which Vite turns
 * into a hard "Failed to resolve import" overlay even though the dev server itself is healthy.
 */
export function collectMissingStyleImports(cwd: string): string[] {
  const missing = new Set<string>();
  for (const rel of walkFiles(cwd)) {
    if (!SOURCE_EXT.has(path.extname(rel))) continue;
    const abs = path.join(cwd, rel);
    let text: string;
    try {
      text = readFileSync(abs, "utf8");
    } catch {
      continue;
    }
    for (const m of text.matchAll(STYLE_IMPORT_RE)) {
      const spec = m[1];
      if (!spec) continue;
      const target = path.resolve(path.dirname(abs), spec);
      if (!existsSync(target)) missing.add(path.relative(cwd, target));
    }
  }
  return [...missing].sort();
}

/** Package names already declared across all dependency fields of a parsed package.json. */
export function declaredDeps(pkg: Record<string, unknown>): Set<string> {
  const declared = new Set<string>();
  for (const field of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
  ]) {
    const deps = pkg[field];
    if (deps && typeof deps === "object") {
      for (const dep of Object.keys(deps as Record<string, unknown>)) declared.add(dep);
    }
  }
  return declared;
}

/** Imported package names that aren't declared anywhere in the manifest (sorted). */
export function undeclaredImports(
  pkg: Record<string, unknown>,
  imports: Iterable<string>,
): string[] {
  const declared = declaredDeps(pkg);
  return [...imports].filter((dep) => !declared.has(dep)).sort();
}

/** Locate the app root component to import from the synthesized entry. */
function findAppEntry(cwd: string, srcDir: string): string | null {
  for (const name of ["App.jsx", "App.tsx", "App.js"]) {
    const rel = path.posix.join(srcDir || ".", name);
    if (existsSync(path.join(cwd, rel))) return rel;
  }
  return null;
}

/** An existing entry file the app already ships (so we don't create a duplicate). */
function findExistingEntry(cwd: string, srcDir: string): string | null {
  for (const name of ["main.jsx", "main.tsx", "main.js", "index.jsx", "index.tsx"]) {
    const rel = path.posix.join(srcDir || ".", name);
    if (existsSync(path.join(cwd, rel))) return rel;
  }
  return null;
}

export class PreviewManager {
  private readonly servers = new Map<string, Entry>();

  constructor(
    private readonly workspaceRoot: string,
    private readonly publicHost = "localhost",
    private readonly bindHost = "127.0.0.1",
  ) {}

  /** Start (or return the already-running) preview for a run's isolated workspace. */
  async start(projectId: string, runId: string, stack?: string): Promise<PreviewInfo> {
    const key = workspaceKey(projectId, runId);
    const existing = this.servers.get(key);
    if (existing) return this.describe(existing);

    const root = projectRoot(this.workspaceRoot, key);
    if (!(await pathExists(root))) {
      throw new Error("workspace not found");
    }

    const plan = planFor(stack, root);
    const entry = plan.kind === "static"
      ? await this.startStatic(projectId, runId, root)
      : this.startProcess(projectId, runId, root, plan);

    this.servers.set(key, entry);
    return this.describe(entry);
  }

  async status(projectId: string, runId: string): Promise<PreviewInfo | null> {
    const entry = this.servers.get(workspaceKey(projectId, runId));
    return entry ? this.describe(entry) : null;
  }

  /**
   * Load the running preview in a headless browser and report real runtime errors (uncaught
   * exceptions, console errors, failed requests, a Vite overlay, or a blank render). No-op unless the
   * preview is actually running with a URL; `verified: false` means we couldn't check (e.g. no
   * browser), which the caller treats as non-blocking.
   */
  async verify(projectId: string, runId: string): Promise<RuntimeVerifyResult> {
    const info = await this.status(projectId, runId);
    if (!info || info.phase !== "running" || !info.url) {
      return { ok: true, errors: [], verified: false };
    }
    return verifyPreviewUrl(info.url);
  }

  async stop(projectId: string, runId: string): Promise<boolean> {
    const key = workspaceKey(projectId, runId);
    const entry = this.servers.get(key);
    if (!entry) return false;
    this.servers.delete(key);
    await this.teardown(entry);
    return true;
  }

  async stopAll(): Promise<void> {
    const entries = [...this.servers.values()];
    this.servers.clear();
    await Promise.all(entries.map((e) => this.teardown(e)));
  }

  private async teardown(entry: Entry): Promise<void> {
    for (const svc of entry.services) this.killService(svc);
    if (entry.server) {
      await new Promise<void>((resolve) => entry.server!.close(() => resolve()));
    }
  }

  // ── static mode ──────────────────────────────────────────────────────────

  private async startStatic(projectId: string, runId: string, root: string): Promise<Entry> {
    const server = http.createServer((req, res) => {
      void this.handleStatic(root, req, res);
    });
    const port = await new Promise<number>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, this.bindHost, () => {
        const addr = server.address();
        if (addr && typeof addr === "object") resolve(addr.port);
        else reject(new Error("failed to bind preview server"));
      });
    });
    return {
      projectId,
      runId,
      root,
      startedAt: new Date().toISOString(),
      mode: "static",
      server,
      phase: "running",
      url: `http://${this.publicHost}:${port}`,
      services: [],
      logs: [],
      error: null,
    };
  }

  // ── process mode ─────────────────────────────────────────────────────────

  private startProcess(
    projectId: string,
    runId: string,
    root: string,
    plan: Extract<LaunchPlan, { kind: "process" }>,
  ): Entry {
    const entry: Entry = {
      projectId,
      runId,
      root,
      startedAt: new Date().toISOString(),
      mode: "process",
      phase: "installing",
      url: "",
      services: plan.services.map((spec) => ({ spec, port: 0, ready: false })),
      logs: [],
      error: null,
    };
    // Fire-and-forget: the pipeline advances the entry's phase; callers poll status().
    void this.runPipeline(entry);
    return entry;
  }

  private log(entry: Entry, name: string, chunk: Buffer | string): void {
    const text = stripAnsi(chunk.toString());
    for (const raw of text.split("\n")) {
      const line = raw.replace(/\s+$/, "");
      if (line.length === 0) continue;
      entry.logs.push(`[${name}] ${line}`);
    }
    if (entry.logs.length > LOG_CAP) entry.logs.splice(0, entry.logs.length - LOG_CAP);
  }

  private async runPipeline(entry: Entry): Promise<void> {
    try {
      entry.phase = "installing";
      // Reused by the starting phase below; always survives the install filter (we rethrow if the
      // primary can't be prepared).
      const primary = entry.services.find((s) => s.spec.primary) ?? entry.services[0];
      const runnable: ProcService[] = [];
      for (const svc of entry.services) {
        const cwd = path.join(entry.root, svc.spec.cwd);
        try {
          this.prepareService(svc, cwd, entry);
          for (const cmd of svc.spec.install) {
            await this.runOnce(cmd, cwd, { ...process.env }, entry, svc.spec.name);
          }
          runnable.push(svc);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.log(entry, svc.spec.name, `skipped: ${msg}`);
          if (svc === primary) throw err; // the app you open must run
        }
      }
      // Only start (and, later, poll readiness for) services we actually prepared.
      entry.services = runnable;

      entry.phase = "starting";
      // Assign every service's port first so we can wire cross-service links (a Vite client's dev
      // proxy to its API) before anything spawns.
      for (const svc of entry.services) svc.port = await this.freePort();
      this.wireProxyIfSplit(entry, primary);
      for (const svc of entry.services) this.spawnLongLived(svc, entry);

      // Only the primary service (the one you open) must come up for the preview to be "running".
      // Secondary services (an API a SPA calls, say) are best-effort: many generated servers ignore
      // the port we hand them, so blocking on them would fail an otherwise-usable preview. We still
      // watch them in the background so their live URL gets listed once (if) they bind.
      for (const svc of entry.services) {
        if (svc === primary) continue;
        void this.waitReady(svc).catch(() => undefined);
      }
      if (primary) await this.waitReady(primary);

      // A secondary service (the API a SPA calls) that CRASHED at startup would otherwise leave the
      // preview "running" with a dead backend — so every /api call fails and the app looks broken.
      // Give spawns a moment to settle, then fail the preview if any service crashed, so the auto-heal
      // gate repairs it instead of shipping a broken split app.
      await sleep(SECONDARY_SETTLE_MS);
      const crashed = entry.services.find((s) => s.crashed);
      if (crashed) {
        throw new Error(`${crashed.spec.name} crashed on startup — check its logs.`);
      }

      entry.url = primary ? `http://${this.publicHost}:${primary.port}` : "";
      entry.phase = "running";
    } catch (err) {
      entry.error = err instanceof Error ? err.message : String(err);
      entry.phase = "failed";
      this.log(entry, "system", `pipeline failed: ${entry.error}`);
      for (const svc of entry.services) this.killService(svc);
    }
  }

  private runOnce(
    argv: string[],
    cwd: string,
    env: NodeJS.ProcessEnv,
    entry: Entry,
    name: string,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const [cmd, ...args] = argv;
      if (!cmd) {
        reject(new Error("empty command"));
        return;
      }
      this.log(entry, name, `$ ${argv.join(" ")}`);
      const child = spawn(cmd, args, { cwd, env, shell: false });
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error(`timed out: ${argv.join(" ")}`));
      }, INSTALL_TIMEOUT_MS);
      child.stdout?.on("data", (d: Buffer) => this.log(entry, name, d));
      child.stderr?.on("data", (d: Buffer) => this.log(entry, name, d));
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`${cmd} exited with code ${code ?? "null"}`));
      });
    });
  }

  private spawnLongLived(svc: ProcService, entry: Entry): void {
    const cwd = path.join(entry.root, svc.spec.cwd);
    const name = svc.spec.name;
    const argv = this.startArgv(svc, cwd);
    // Hand the port to the process every way a generator might read it: PORT/HOST env (Next, CRA,
    // Express, most Node servers) plus whatever flags the recipe passes. Tools that ignore all of
    // these (e.g. Vite, which picks its own port) are recovered via log sniffing in detectPort().
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PORT: String(svc.port),
      HOST: this.bindHost,
      BROWSER: "none", // stop CRA/others trying to open a browser on the host
      ...(svc.spec.env?.(svc.port) ?? {}),
    };
    const [cmd, ...args] = argv;
    this.log(entry, name, `$ ${argv.join(" ")}`);
    // detached ⇒ its own process group, so killService can take down child processes it spawns
    // (e.g. Vite's esbuild worker) as a group.
    const child = spawn(cmd as string, args, { cwd, env, shell: false, detached: true });
    const onData = (d: Buffer): void => {
      this.log(entry, name, d);
      this.detectPort(svc, d.toString());
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("exit", (code) => {
      this.log(entry, name, `process exited with code ${code ?? "null"}`);
      // A deliberate stop (killService → child.killed) or a clean/ signalled exit is not a crash.
      const deliberate = child.killed;
      if (!deliberate && typeof code === "number" && code !== 0) {
        // Record the crash so runPipeline can fail the preview even for a SECONDARY service (e.g. the
        // API a SPA calls). Otherwise a backend that dies at startup leaves the preview "running" with
        // a dead API — the exact blind spot that shipped broken split apps.
        svc.crashed = true;
        // A crash AFTER the preview went live must also flip it to failed (dead URL / dead API).
        if (entry.phase === "running") {
          entry.error = `${name} crashed (exit code ${code}).`;
          entry.phase = "failed";
          for (const other of entry.services) {
            if (other !== svc) this.killService(other);
          }
        }
      }
    });
    svc.proc = child;
  }

  /**
   * Prefer the project's own dev/start script over the recipe's assumed binary. Generated projects
   * vary (Vite, react-scripts, custom scripts), and their package.json is the source of truth for
   * how they're meant to run. Falls back to the recipe when no usable script exists.
   */
  /**
   * Make a service directory installable/runnable before we touch npm/pip, throwing a clear reason
   * when we can't. Critically, this stops `npm install` from being run in a dir with no package.json
   * — npm would climb the tree and try to install *our* repo (whose pnpm `workspace:` deps then blow
   * up with EUNSUPPORTEDPROTOCOL). Weak models often write React components but forget the Vite
   * boilerplate, so we synthesize it here to make their output actually run.
   */
  private prepareService(svc: ProcService, cwd: string, entry: Entry): void {
    if (svc.spec.runtime === "python") {
      if (!existsSync(path.join(cwd, "requirements.txt"))) {
        throw new Error("no requirements.txt to install");
      }
      return;
    }
    // node — create any stylesheet a component imports but forgot to write, so Vite doesn't hard-fail
    // on a missing import (applies whether we install an existing app or scaffold one).
    this.reconcileStyleImports(cwd, entry, svc.spec.name);
    // Roles constantly write `React.useState(...)` without `import React` (the seed only imports it
    // in the entry). Vite's dev server still BOOTS, so the startup gate can't catch it, but the app
    // dies in the browser with "React is not defined". Add the missing import so the app renders.
    this.reconcileReactImports(cwd, entry, svc.spec.name);
    // Roles often edit vite.config to add test config and mangle the import specifier
    // (e.g. `from 'vite/index.cjs'`), which makes Vite fail to even load its config. Repair it.
    this.reconcileViteConfig(cwd, entry, svc.spec.name);
    if (existsSync(path.join(cwd, "package.json"))) {
      this.sanitizeNodeManifest(cwd, entry, svc.spec.name);
      this.reconcileNodeModuleSystem(cwd, entry, svc.spec.name);
      this.reconcileNodeDeps(cwd, entry, svc.spec.name);
      return;
    }
    if (hasReactSource(cwd)) {
      this.scaffoldViteReact(cwd, entry, svc.spec.name);
      return;
    }
    throw new Error("no package.json (and no React source to scaffold a runnable app from)");
  }

  /**
   * Synthesize the missing Vite/React scaffolding around hand-written components: a package.json
   * (deps inferred from the source's bare imports), vite.config, index.html, and an entry that
   * renders <App/>. Only creates files that don't already exist.
   */
  private scaffoldViteReact(cwd: string, entry: Entry, name: string): void {
    const created: string[] = [];
    const write = (rel: string, body: string): void => {
      const abs = path.join(cwd, rel);
      if (existsSync(abs)) return;
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, body);
      created.push(rel);
    };

    const srcDir = existsSync(path.join(cwd, "src")) ? "src" : "";
    const appRel = findAppEntry(cwd, srcDir);
    const entryRel = findExistingEntry(cwd, srcDir) ?? path.posix.join(srcDir || ".", "main.jsx");

    // package.json — react/react-dom always; other bare imports (axios, …) added as "latest".
    const externals = collectExternalImports(cwd);
    externals.delete("react");
    externals.delete("react-dom");
    const deps: Record<string, string> = { react: "^18.3.1", "react-dom": "^18.3.1" };
    for (const dep of [...externals].sort()) deps[dep] = "*";
    const pkg = {
      name: "rudra-preview-app",
      private: true,
      version: "0.0.0",
      type: "module",
      scripts: { dev: "vite", build: "vite build", preview: "vite preview" },
      dependencies: deps,
      devDependencies: { vite: "^5.4.0", "@vitejs/plugin-react": "^4.3.1" },
    };
    write("package.json", `${JSON.stringify(pkg, null, 2)}\n`);

    write(
      "vite.config.js",
      "import react from '@vitejs/plugin-react';\n" +
        "import { defineConfig } from 'vite';\n\n" +
        "export default defineConfig({ plugins: [react()] });\n",
    );

    // Entry: only create one if none of the usual names already exist.
    if (!findExistingEntry(cwd, srcDir)) {
      const appImport = appRel
        ? `./${path.posix.relative(srcDir || ".", appRel).replace(/\.(jsx|tsx|js)$/, "")}`
        : "./App";
      write(
        entryRel,
        "import React from 'react';\n" +
          "import { createRoot } from 'react-dom/client';\n" +
          `import App from '${appImport}';\n\n` +
          "createRoot(document.getElementById('root')).render(\n" +
          "  <React.StrictMode>\n    <App />\n  </React.StrictMode>,\n);\n",
      );
    }

    write(
      "index.html",
      "<!doctype html>\n<html lang=\"en\">\n  <head>\n    <meta charset=\"UTF-8\" />\n" +
        '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n' +
        "    <title>Rudra preview</title>\n  </head>\n  <body>\n" +
        '    <div id="root"></div>\n' +
        `    <script type="module" src="/${entryRel}"></script>\n` +
        "  </body>\n</html>\n",
    );

    if (created.length > 0) {
      this.log(entry, name, `scaffolded missing Vite files: ${created.join(", ")}`);
    }
  }

  /**
   * Generated apps often copy monorepo conventions and declare deps with pnpm's `workspace:`
   * protocol, which plain `npm install` rejects (EUNSUPPORTEDPROTOCOL). Rewrite those specifiers to
   * plain versions so a standalone install can resolve them. Best-effort: skips unreadable/invalid
   * manifests and only writes back when something changed.
   */
  private sanitizeNodeManifest(cwd: string, entry: Entry, name: string): void {
    const file = path.join(cwd, "package.json");
    let pkg: Record<string, unknown>;
    try {
      pkg = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    } catch {
      return;
    }
    const fields = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
    let changed = false;
    for (const field of fields) {
      const deps = pkg[field];
      if (!deps || typeof deps !== "object") continue;
      for (const [dep, ver] of Object.entries(deps as Record<string, unknown>)) {
        if (typeof ver !== "string" || !ver.startsWith("workspace:")) continue;
        const rest = ver.slice("workspace:".length).trim();
        // "workspace:1.2.3"/"^1.2.3" keep the range; bare "workspace:*"/"^"/"~"/"" fall back to "*".
        (deps as Record<string, string>)[dep] = /\d/.test(rest) ? rest : "*";
        changed = true;
      }
    }
    if (!changed) return;
    try {
      writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
      this.log(entry, name, "note: rewrote 'workspace:' dependency versions for npm install");
    } catch {
      // leave the manifest as-is; install will surface the original error
    }
  }

  /**
   * Weak models routinely `import`/`require` a package (axios, dotenv, …) but forget to add it to
   * package.json, so `npm install` skips it and the app crashes at startup with MODULE_NOT_FOUND.
   * Reconcile the manifest with what the code actually imports: any external specifier not already
   * declared is added to `dependencies` as "*" (latest) so the install pulls it. Best-effort — only
   * writes back when something was missing, and never removes anything the author declared.
   */
  private reconcileNodeDeps(cwd: string, entry: Entry, name: string): void {
    const file = path.join(cwd, "package.json");
    let pkg: Record<string, unknown>;
    try {
      pkg = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    } catch {
      return;
    }

    const missing = undeclaredImports(pkg, collectExternalImports(cwd));
    if (missing.length === 0) return;

    const deps = (pkg.dependencies ?? {}) as Record<string, string>;
    for (const dep of missing) deps[dep] = "*";
    pkg.dependencies = deps;
    try {
      writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
      this.log(entry, name, `added ${missing.length} undeclared dependency(ies): ${missing.join(", ")}`);
    } catch {
      // leave the manifest as-is; install will surface the original error
    }
  }

  /**
   * Create an empty file for every relative stylesheet a source file imports but that doesn't exist,
   * so Vite/webpack resolve the import instead of throwing a fatal "Failed to resolve import". Empty
   * CSS is behaviour-neutral; a real stylesheet from the model simply overwrites it next run.
   */
  private reconcileStyleImports(cwd: string, entry: Entry, name: string): void {
    const missing = collectMissingStyleImports(cwd);
    if (missing.length === 0) return;
    const created: string[] = [];
    for (const rel of missing) {
      const abs = path.join(cwd, rel);
      try {
        mkdirSync(path.dirname(abs), { recursive: true });
        writeFileSync(abs, `/* Auto-created: imported by a component but missing from the run. */\n`);
        created.push(rel);
      } catch {
        // best effort; if we can't create it, the original resolve error still surfaces
      }
    }
    if (created.length > 0) {
      this.log(entry, name, `created ${created.length} missing stylesheet(s): ${created.join(", ")}`);
    }
  }

  /**
   * Ensure every source file that uses the `React` namespace (e.g. `React.useState`, `React.Fragment`)
   * actually imports it. With Vite's automatic JSX runtime, plain JSX needs no React import, so models
   * routinely reference `React.*` without importing it — the dev server compiles and boots fine, but
   * the module throws `React is not defined` in the browser, leaving a blank preview. A pure server-
   * side startup check can't see this, so we repair it here by prepending the missing import.
   */
  private reconcileReactImports(cwd: string, entry: Entry, name: string): void {
    const fixed: string[] = [];
    for (const rel of walkFiles(cwd)) {
      if (!/\.(jsx|tsx|js|ts|mjs|cjs)$/.test(rel)) continue;
      const abs = path.join(cwd, rel);
      let src: string;
      try {
        src = readFileSync(abs, "utf8");
      } catch {
        continue;
      }
      // Only act when the file references the React namespace as an identifier but never imports it.
      if (!/\bReact\s*\./.test(src)) continue;
      if (/import\s+React\b/.test(src) || /import\s+\*\s+as\s+React\b/.test(src)) continue;
      try {
        writeFileSync(abs, `import React from 'react';\n${src}`);
        fixed.push(rel);
      } catch {
        // best effort; the original runtime error still surfaces if we can't rewrite
      }
    }
    if (fixed.length > 0) {
      this.log(entry, name, `added missing 'import React' to ${fixed.length} file(s): ${fixed.join(", ")}`);
    }
  }

  /**
   * Align package.json "type" with the module system the entry file actually uses. Models routinely
   * write the server with ESM `import`/`export` but leave the seed's CommonJS package.json (no
   * `"type": "module"`), so `node <entry>` dies at startup with "Cannot use import statement outside a
   * module" — and because the API is usually a SECONDARY service, the preview still looked "running".
   * We detect the entry (from the start/dev script or `main`), read its syntax, and set/remove
   * `"type": "module"` to match. Model-agnostic and durable.
   */
  private reconcileNodeModuleSystem(cwd: string, entry: Entry, name: string): void {
    const pkgPath = path.join(cwd, "package.json");
    let pkg: Record<string, unknown>;
    try {
      pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as Record<string, unknown>;
    } catch {
      return;
    }
    const scripts = (pkg.scripts as Record<string, string> | undefined) ?? {};
    const runCmd = String(scripts.dev || scripts.start || "");
    const fromScript = runCmd.match(/node\s+(\S+\.[mc]?js)/)?.[1];
    const candidates = [
      fromScript,
      typeof pkg.main === "string" ? pkg.main : undefined,
      "src/server.js",
      "server.js",
      "app.js",
      "index.js",
      "src/index.js",
      "src/app.js",
    ].filter((c): c is string => Boolean(c));
    let entryAbs: string | undefined;
    for (const c of candidates) {
      const abs = path.join(cwd, c);
      if (existsSync(abs)) {
        entryAbs = abs;
        break;
      }
    }
    if (!entryAbs) return;
    let src: string;
    try {
      src = readFileSync(entryAbs, "utf8");
    } catch {
      return;
    }
    const isEsm =
      /^\s*import\s+[^;]*\bfrom\b/m.test(src) ||
      /^\s*export\s+(default|const|function|class|\{|async)/m.test(src);
    const isCjs = /\brequire\s*\(/.test(src) || /\bmodule\.exports\b/.test(src);
    const declaredModule = pkg.type === "module";
    let changed = false;
    if (isEsm && !isCjs && !declaredModule) {
      pkg.type = "module";
      changed = true;
    } else if (isCjs && !isEsm && declaredModule) {
      delete pkg.type;
      changed = true;
    }
    if (changed) {
      try {
        writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
        this.log(
          entry,
          name,
          `aligned package.json "type" with ${path.basename(entryAbs)} (${pkg.type ?? "commonjs"})`,
        );
      } catch {
        // best effort; the original startup error still surfaces if we can't rewrite
      }
    }
  }

  /**
   * Repair a corrupted Vite config import specifier. Coding roles frequently rewrite vite.config to
   * add test config and, in doing so, import `defineConfig` from a bogus path like `vite/index.cjs`
   * or `vite/dist/node/...` — which makes Vite fail to load its own config, so the dev server never
   * starts. The canonical specifier is always `vite`; rewrite any such variant back to it.
   */
  private reconcileViteConfig(cwd: string, entry: Entry, name: string): void {
    for (const f of ["vite.config.js", "vite.config.ts", "vite.config.mjs"]) {
      const abs = path.join(cwd, f);
      if (!existsSync(abs)) continue;
      let src: string;
      try {
        src = readFileSync(abs, "utf8");
      } catch {
        continue;
      }
      // Match `from '<vite/...>'` / `require('<vite/...>')` where the specifier digs into vite's
      // internals (vite/index.cjs, vite/dist/...) — the only valid public specifier is bare `vite`.
      const fixed = src.replace(/(['"])vite\/(?:index\.cjs|dist\/[^'"]*)\1/g, "$1vite$1");
      if (fixed !== src) {
        try {
          writeFileSync(abs, fixed);
          this.log(entry, name, `repaired ${f}: normalized 'vite/*' import to 'vite'`);
        } catch {
          // best effort; the original config error still surfaces if we can't rewrite
        }
      }
    }
  }

  /**
   * Split full-stack apps (a Vite client + a separate API service) break because the client's
   * relative `fetch('/api/...')` hits the Vite dev server, not the API on another port. If the
   * primary service is a Vite client (has a vite.config), rewrite that config to proxy `/api` to the
   * API service's port so same-origin calls work in preview. No-op for single-service apps.
   */
  private wireProxyIfSplit(entry: Entry, primary: ProcService | undefined): void {
    if (entry.services.length < 2) return;
    const client = primary ?? entry.services[0];
    const api = entry.services.find((s) => s !== client);
    if (!client || !api) return;
    const cwd = path.join(entry.root, client.spec.cwd);
    const cfg = ["vite.config.ts", "vite.config.js", "vite.config.mjs"]
      .map((f) => path.join(cwd, f))
      .find((p) => existsSync(p));
    if (!cfg) return; // not a Vite client — nothing to wire
    const body =
      "import react from '@vitejs/plugin-react';\n" +
      "import { defineConfig } from 'vite';\n\n" +
      "// Auto-wired by Rudra preview: proxy /api to the backend service so the client's\n" +
      "// same-origin fetch('/api/...') calls reach it during dev.\n" +
      "export default defineConfig({\n" +
      "  plugins: [react()],\n" +
      `  server: { proxy: { '/api': 'http://127.0.0.1:${api.port}' } },\n` +
      "});\n";
    try {
      writeFileSync(cfg, body);
      this.log(entry, client.spec.name, `wired Vite /api proxy -> 127.0.0.1:${api.port}`);
    } catch {
      // best effort; without the proxy the client still loads, API calls just won't reach the server
    }
  }

  private startArgv(svc: ProcService, cwd: string): string[] {
    if (svc.spec.runtime === "node") {
      const scripts = readScripts(cwd);
      // Watcher-based dev scripts (nodemon, ts-node-dev, …) depend on a devDependency binary that is
      // often missing in preview (npm skips devDeps ⇒ "nodemon: command not found", exit 127) and
      // misbehaves headless. Prefer a plain script, then the entry file directly, and only fall back
      // to a watcher script as a last resort.
      const watcher = /^\s*(nodemon|ts-node-dev|tsnd|node-dev|supervisor|pm2)\b/;
      if (scripts.dev && !watcher.test(scripts.dev)) return ["npm", "run", "dev"];
      if (scripts.start && !watcher.test(scripts.start)) return ["npm", "start"];
      // No plain script (or all watcher-based) — run the entry file directly with node. It reads the
      // PORT env we inject; log sniffing recovers the port otherwise.
      const entry = NODE_ENTRIES.find((f) => existsSync(path.join(cwd, f)));
      if (entry) return ["node", entry];
      if (scripts.dev) return ["npm", "run", "dev"];
      if (scripts.start) return ["npm", "start"];
    }
    return svc.spec.start(svc.port);
  }

  /**
   * Sniff the port a dev server actually bound to from its log output (the first time only). Vite,
   * Next and CRA all print a `http://…:PORT` line; many Node servers print "listening on 3000".
   */
  private detectPort(svc: ProcService, text: string): void {
    if (svc.detectedPort) return;
    // Keep a rolling window: dev servers may emit "http://localhost:" and the port in separate chunks.
    svc.sniffBuf = `${svc.sniffBuf ?? ""}${stripAnsi(text)}`.slice(-4000);
    const buf = svc.sniffBuf;
    const url = buf.match(/https?:\/\/[\w.-]*:(\d{2,5})/);
    const listen = buf.match(/(?:listening|running|started)\b[^\d]{0,24}?(\d{2,5})/i);
    const raw = url?.[1] ?? listen?.[1];
    if (!raw) return;
    const port = Number(raw);
    if (port >= 1024 && port <= 65535) svc.detectedPort = port;
  }

  private killService(svc: ProcService): void {
    const child = svc.proc;
    if (!child || child.killed || child.pid === undefined) return;
    try {
      process.kill(-child.pid, "SIGTERM"); // kill the process group
    } catch {
      try {
        child.kill("SIGTERM");
      } catch {
        // already gone
      }
    }
  }

  private freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.once("error", reject);
      srv.listen(0, this.bindHost, () => {
        const addr = srv.address();
        const port = addr && typeof addr === "object" ? addr.port : 0;
        srv.close(() => (port ? resolve(port) : reject(new Error("no free port"))));
      });
    });
  }

  /**
   * Wait until the service accepts a connection, tracking the port it reports in its logs (which may
   * differ from the one we assigned). On success `svc.port` is pinned to the live port and the
   * service is marked ready so its URL can be exposed.
   */
  private async waitReady(svc: ProcService): Promise<void> {
    const deadline = Date.now() + READY_TIMEOUT_MS;
    for (;;) {
      const port = svc.detectedPort ?? svc.port;
      if (await this.tcpOk(port)) {
        svc.port = port;
        svc.ready = true;
        return;
      }
      if (Date.now() > deadline) {
        throw new Error(
          `the ${svc.spec.name} dev server did not start listening within ${READY_TIMEOUT_MS / 1000}s`,
        );
      }
      await delay(READY_POLL_MS);
    }
  }

  /**
   * A dev server that logs "localhost" may bind to IPv4 (127.0.0.1) or IPv6 (::1) depending on how
   * the OS resolves it (macOS + Node 20 often prefers ::1). Probe both loopback families so we don't
   * miss a server that's actually up.
   */
  private async tcpOk(port: number): Promise<boolean> {
    for (const host of new Set([this.bindHost, "127.0.0.1", "::1"])) {
      if (await this.connectOk(host, port)) return true;
    }
    return false;
  }

  private connectOk(host: string, port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = net.connect({ port, host });
      const done = (ok: boolean): void => {
        socket.destroy();
        resolve(ok);
      };
      socket.once("connect", () => done(true));
      socket.once("error", () => done(false));
      socket.setTimeout(1000, () => done(false));
    });
  }

  // ── status ───────────────────────────────────────────────────────────────

  private async describe(entry: Entry): Promise<PreviewInfo> {
    const hasIndex = await pathExists(path.join(entry.root, "index.html"));
    const primary = entry.services.find((s) => s.spec.primary) ?? entry.services[0];
    return {
      projectId: entry.projectId,
      runId: entry.runId,
      status: "running",
      phase: entry.phase,
      url: entry.url,
      port: primary?.port || null,
      kind: entry.mode === "process" ? "app" : hasIndex ? "app" : "browser",
      fileCount: await countFiles(entry.root),
      services: entry.services
        .filter((s) => s.ready && s.port > 0)
        .map((s) => ({ name: s.spec.name, url: `http://${this.publicHost}:${s.port}` })),
      logs: entry.logs.slice(-60),
      error: entry.error,
      startedAt: entry.startedAt,
    };
  }

  private async handleStatic(
    root: string,
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    try {
      const rawPath = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
      const resolved = path.resolve(root, `.${rawPath}`);
      if (!isInside(root, resolved)) {
        res.writeHead(403, { "content-type": "text/plain" }).end("Forbidden");
        return;
      }

      let target = resolved;
      let info: Stats;
      try {
        info = await stat(target);
      } catch {
        res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
        return;
      }

      if (info.isDirectory()) {
        const indexPath = path.join(target, "index.html");
        if (await pathExists(indexPath)) {
          target = indexPath;
          info = await stat(target);
        } else {
          const html = await this.renderListing(root, target);
          res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html);
          return;
        }
      }

      const body = await readFile(target);
      res.writeHead(200, {
        "content-type": contentTypeFor(target),
        "content-length": body.length,
        "cache-control": "no-store",
      });
      res.end(body);
    } catch {
      res.writeHead(500, { "content-type": "text/plain" }).end("Preview error");
    }
  }

  private async renderListing(root: string, dir: string): Promise<string> {
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    const rel = path.relative(root, dir) || "/";
    const base = dir === root ? "" : `/${path.relative(root, dir).split(path.sep).join("/")}`;
    const parentLink =
      dir === root
        ? ""
        : `<li><a href="${escapeHtml(path.posix.dirname(base) || "/")}">../</a></li>`;

    const items = entries
      .map((e) => {
        const href = `${base}/${encodeURIComponent(e.name)}`;
        const label = e.isDirectory() ? `${e.name}/` : e.name;
        return `<li><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></li>`;
      })
      .join("\n");

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Rudra preview · ${escapeHtml(rel)}</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; font: 15px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace;
    background: #0b0d12; color: #e6e8ee; }
  header { padding: 20px 28px; border-bottom: 1px solid #1e2230;
    background: linear-gradient(120deg, #161a26, #12141c); }
  header h1 { margin: 0; font-size: 15px; font-weight: 600; letter-spacing: .02em; }
  header p { margin: 6px 0 0; color: #8b90a0; font-size: 13px; }
  main { padding: 20px 28px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: 3px 0; }
  a { color: #7aa2ff; text-decoration: none; }
  a:hover { text-decoration: underline; }
  .path { color: #c8ccd8; }
</style>
</head>
<body>
<header>
  <h1>Rudra workspace preview</h1>
  <p>No <code>index.html</code> at the project root, so this is a file browser of what the roles wrote. <span class="path">${escapeHtml(rel)}</span></p>
</header>
<main>
<ul>
${parentLink}
${items}
</ul>
</main>
</body>
</html>`;
  }
}

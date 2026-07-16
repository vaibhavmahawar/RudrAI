import { spawn, type ChildProcess } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import net from "node:net";
import os from "node:os";
import { ensureWorkspace } from "./workspace";

export type PreviewStatus =
  | "idle"
  | "installing"
  | "starting"
  | "running"
  | "error";

// "web" serves the app over HTTP for the iframe; "device" runs the Expo dev
// server on the LAN so a phone can open it in Expo Go via a QR code.
export type PreviewMode = "web" | "device";

type Preview = {
  workspaceId: string;
  status: PreviewStatus;
  mode?: PreviewMode;
  port?: number;
  url?: string;
  deviceUrl?: string;
  error?: string;
  logs: string[];
  proc?: ChildProcess;
};

export type PreviewSnapshot = Omit<Preview, "proc"> & {
  runtimeError?: string;
};

// Signatures that indicate the app booted but is erroring at runtime/compile
// time (dev server stays up, so process-level detection alone misses these).
const ERROR_MARKERS = [
  /(^|\s)⨯/,
  /Failed to compile/i,
  /Module not found/i,
  /Unable to resolve/i, // Metro (Expo/React Native) module resolution failures
  /Metro error/i,
  /Unhandled Runtime Error/i,
  /\b(SyntaxError|TypeError|ReferenceError)\b/,
  /Error:\s/,
  /use client/i,
];

function detectRuntimeError(logs: string[]): string | undefined {
  for (const line of logs.slice(-50)) {
    if (ERROR_MARKERS.some((re) => re.test(line))) return line.trim();
  }
  return undefined;
}

// Persist across dev-server HMR reloads.
const g = globalThis as unknown as { __rudraPreviews?: Map<string, Preview> };
const store: Map<string, Preview> =
  g.__rudraPreviews ?? (g.__rudraPreviews = new Map());

function pushLog(p: Preview, chunk: string) {
  for (const line of chunk.split(/\r?\n/)) {
    if (line.trim()) p.logs.push(line);
  }
  if (p.logs.length > 100) p.logs = p.logs.slice(-100);
}

export function snapshot(workspaceId: string): PreviewSnapshot {
  const p = store.get(workspaceId);
  if (!p) return { workspaceId, status: "idle", logs: [] };
  const { proc: _proc, ...rest } = p;
  void _proc;
  const snap: PreviewSnapshot = { ...rest };
  // Only flag runtime errors once the server is up — earlier phases log noise.
  if (rest.status === "running") {
    const err = detectRuntimeError(rest.logs);
    if (err) snap.runtimeError = err;
  }
  return snap;
}

// First non-internal IPv4 address, so the phone can reach the dev server on the
// same Wi-Fi. Returns undefined when only loopback is available.
function lanIp(): string | undefined {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const ni of ifaces[name] ?? []) {
      if (ni.family === "IPv4" && !ni.internal) return ni.address;
    }
  }
  return undefined;
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function waitForPort(
  port: number,
  timeoutMs: number,
  isDead: () => boolean,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const attempt = () => {
      if (isDead()) return resolve(false);
      if (Date.now() > deadline) return resolve(false);
      const sock = net.connect({ port, host: "127.0.0.1" });
      sock.setTimeout(2000);
      sock.on("connect", () => {
        sock.destroy();
        resolve(true);
      });
      sock.on("error", () => {
        sock.destroy();
        setTimeout(attempt, 500);
      });
      sock.on("timeout", () => {
        sock.destroy();
        setTimeout(attempt, 500);
      });
    };
    attempt();
  });
}

type PkgJson = {
  main?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

function resolveStart(
  pkg: PkgJson,
  port: number,
  mode: PreviewMode,
): { cmd: string; args: string[] } {
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const scripts = pkg.scripts ?? {};
  const devScript = scripts.dev ?? "";

  // A composite dev script (runs multiple processes) can't take our port flags
  // safely — fall through to `npm run dev` with PORT in the env instead.
  const isComposite = /concurrently|&&|(^|\s)&(\s|$)|\|\|/.test(devScript);
  const isExpo =
    !isComposite && ("expo" in deps || /(^|\s)expo(\s|$)/.test(devScript));
  const isVite =
    !isComposite && ("vite" in deps || /(^|\s)vite(\s|$)/.test(devScript));
  const isNext =
    !isComposite && ("next" in deps || /(^|\s)next(\s|$)/.test(devScript));

  if (isExpo) {
    // Run the CLI directly to control the port/flags, regardless of the dev
    // script. Web mode (`--web`) serves HTTP for the iframe; device mode omits
    // it so Metro runs on the LAN for Expo Go (QR).
    const args = ["exec", "--", "expo", "start", "--port", String(port)];
    if (mode !== "device") args.push("--web");
    return { cmd: "npm", args };
  }
  if (isVite) {
    const base = scripts.dev ? ["run", "dev", "--"] : ["exec", "--", "vite"];
    return {
      cmd: "npm",
      args: [
        ...base,
        "--port",
        String(port),
        "--host",
        "127.0.0.1",
        "--strictPort",
      ],
    };
  }
  if (isNext) {
    const base = scripts.dev
      ? ["run", "dev", "--"]
      : ["exec", "--", "next", "dev"];
    return { cmd: "npm", args: [...base, "--port", String(port)] };
  }
  if (scripts.dev) return { cmd: "npm", args: ["run", "dev"] };
  if (scripts.start) return { cmd: "npm", args: ["start"] };
  return { cmd: "node", args: [pkg.main ?? "index.js"] };
}

async function pathExists(p: string): Promise<boolean> {
  return fs
    .stat(p)
    .then(() => true)
    .catch(() => false);
}

function runInstall(dir: string, preview: Preview): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn("npm", ["install", "--no-audit", "--no-fund"], {
      cwd: dir,
      env: { ...process.env, FORCE_COLOR: "0" },
    });
    proc.stdout?.on("data", (d) => pushLog(preview, d.toString()));
    proc.stderr?.on("data", (d) => pushLog(preview, d.toString()));
    proc.on("exit", (code) => resolve(code === 0));
    proc.on("error", (e) => {
      pushLog(preview, `install error: ${e.message}`);
      resolve(false);
    });
  });
}

export function stopPreview(workspaceId: string): void {
  const p = store.get(workspaceId);
  if (p?.proc && p.proc.exitCode === null) {
    try {
      p.proc.kill("SIGTERM");
    } catch {
      /* already gone */
    }
  }
  store.delete(workspaceId);
}

// Kicks off install + dev server. Mutates the stored Preview as it progresses;
// callers poll `snapshot()` rather than awaiting the whole thing.
export async function startPreview(
  workspaceId: string,
  mode: PreviewMode = "web",
): Promise<void> {
  stopPreview(workspaceId);
  const dir = await ensureWorkspace(workspaceId);

  const preview: Preview = {
    workspaceId,
    status: "installing",
    mode,
    logs: [],
  };
  store.set(workspaceId, preview);

  let pkg: PkgJson;
  try {
    pkg = JSON.parse(
      await fs.readFile(path.join(dir, "package.json"), "utf8"),
    ) as PkgJson;
  } catch {
    preview.status = "error";
    preview.error = "No package.json found — the project has no runnable app.";
    return;
  }

  if (!(await pathExists(path.join(dir, "node_modules")))) {
    pushLog(preview, "Installing dependencies…");
    const ok = await runInstall(dir, preview);
    if (ok === false) {
      preview.status = "error";
      preview.error = "npm install failed. See logs.";
      return;
    }
  }

  // A stale production build (`next build`) shares the `.next` dir with
  // `next dev` and causes "missing required error components" / ENOENT errors.
  // Start every Next preview from a clean cache.
  const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
  if ("next" in allDeps) {
    await fs
      .rm(path.join(dir, ".next"), { recursive: true, force: true })
      .catch(() => {});
    pushLog(preview, "Cleared .next cache for a fresh dev build");
  }

  const port = await findFreePort();
  const { cmd, args } = resolveStart(pkg, port, mode);
  preview.status = "starting";
  preview.port = port;
  pushLog(preview, `Starting: ${cmd} ${args.join(" ")} (port ${port})`);

  // Expo's CLI is interactive by default (dev menu keypresses, telemetry prompt);
  // CI mode keeps it running headless in our spawned, non-TTY process.
  const isExpo = "expo" in allDeps;
  const proc = spawn(cmd, args, {
    cwd: dir,
    env: {
      ...process.env,
      PORT: String(port),
      FORCE_COLOR: "0",
      BROWSER: "none",
      ...(isExpo ? { CI: "1", EXPO_NO_TELEMETRY: "1" } : {}),
    },
  });
  preview.proc = proc;
  proc.stdout?.on("data", (d) => pushLog(preview, d.toString()));
  proc.stderr?.on("data", (d) => pushLog(preview, d.toString()));
  proc.on("exit", (code) => {
    if (preview.status !== "running") {
      preview.status = "error";
      preview.error = `Dev server exited before it was ready (code ${code}). See logs.`;
    } else {
      preview.status = "idle";
    }
  });
  proc.on("error", (e) => {
    preview.status = "error";
    preview.error = `Failed to start dev server: ${e.message}`;
  });

  const ready = await waitForPort(
    port,
    90_000,
    () => proc.exitCode !== null || preview.status === "error",
  );
  if (ready) {
    preview.status = "running";
    if (mode === "device") {
      // Prefer an exp:// URL Expo printed; otherwise construct one from the LAN
      // IP + port (the format Expo Go opens).
      const fromLogs = preview.logs
        .map((l) => l.match(/exp:\/\/[^\s]+/)?.[0])
        .filter(Boolean)
        .pop();
      const ip = lanIp();
      preview.deviceUrl = fromLogs ?? (ip ? `exp://${ip}:${port}` : undefined);
      pushLog(
        preview,
        preview.deviceUrl
          ? `Scan with Expo Go to open: ${preview.deviceUrl}`
          : "Dev server is up, but no LAN IP was found — connect this machine to Wi-Fi to get a device URL.",
      );
    } else {
      preview.url = `http://localhost:${port}`;
      pushLog(preview, `Ready at ${preview.url}`);
    }
  } else if ((preview.status as PreviewStatus) !== "error") {
    preview.status = "error";
    preview.error = "Timed out waiting for the dev server to start.";
  }
}

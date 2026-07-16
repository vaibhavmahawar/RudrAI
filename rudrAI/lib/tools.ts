import { tool } from "ai";
import { z } from "zod";
import { promises as fs } from "node:fs";
import path from "node:path";
import { exec } from "node:child_process";
import { promisify } from "node:util";
import {
  ensureWorkspace,
  listWorkspaceFiles,
  resolveInWorkspace,
} from "./workspace";
import { startPreview, snapshot } from "./preview";
import { validateCommand } from "./guard";

const execAsync = promisify(exec);

// Error overlays / boundaries that appear in the rendered HTML even when the
// dev server itself returns 200 (client/server exceptions, compile overlays).
const HTML_ERROR_MARKERS: RegExp[] = [
  /Unhandled Runtime Error/i,
  /Failed to compile/i,
  /Module not found/i,
  /nextjs__container_errors/i,
  /vite-error-overlay/i,
  /Application error: a (?:client|server)-side exception/i,
  /<pre[^>]*>[^<]*Error:/i,
];

function truncate(s: string, n = 4000): string {
  return s.length > n ? s.slice(0, n) + "\n…(truncated)" : s;
}

export function createTools(workspaceId: string) {
  return {
    createPlan: tool({
      description:
        "Record your build plan as an ordered checklist BEFORE writing any files. Call this EXACTLY ONCE at the very start of a build, with 3–8 concise, imperative steps (e.g. 'Scaffold package.json', 'Build the UI', 'Wire the API'). This drives the live progress checklist the user sees.",
      inputSchema: z.object({
        steps: z
          .array(
            z.object({
              title: z.string().describe("Short imperative step title"),
            }),
          )
          .min(1)
          .max(10)
          .describe("Ordered list of steps"),
      }),
      execute: async ({ steps }) => ({ ok: true, count: steps.length }),
    }),

    updateStep: tool({
      description:
        "Update a plan step's status as you work. Call with status 'in_progress' when you START a step and 'done' when you FINISH it. Use the zero-based index from your createPlan list.",
      inputSchema: z.object({
        index: z.number().int().min(0).describe("Zero-based step index"),
        status: z.enum(["in_progress", "done"]),
      }),
      execute: async ({ index, status }) => ({ ok: true, index, status }),
    }),

    writeFile: tool({
      description:
        "Create or overwrite a file in the project workspace. Parent directories are created automatically. Use for every source, config, and asset file.",
      inputSchema: z.object({
        path: z
          .string()
          .describe("Path relative to the project root, e.g. src/App.tsx"),
        content: z.string().describe("The full contents of the file"),
      }),
      execute: async ({ path: rel, content }) => {
        await ensureWorkspace(workspaceId);
        const full = resolveInWorkspace(workspaceId, rel);
        await fs.mkdir(path.dirname(full), { recursive: true });
        await fs.writeFile(full, content, "utf8");
        return { ok: true, path: rel, bytes: Buffer.byteLength(content) };
      },
    }),

    readFile: tool({
      description: "Read the contents of a file in the project workspace.",
      inputSchema: z.object({
        path: z.string().describe("Path relative to the project root"),
      }),
      execute: async ({ path: rel }) => {
        const full = resolveInWorkspace(workspaceId, rel);
        try {
          const content = await fs.readFile(full, "utf8");
          return { ok: true, path: rel, content };
        } catch {
          return { ok: false, path: rel, error: "File not found" };
        }
      },
    }),

    listFiles: tool({
      description:
        "List all files in the project workspace (recursive), skipping node_modules and .git.",
      inputSchema: z.object({
        dir: z
          .string()
          .optional()
          .describe("Optional subdirectory; defaults to the project root"),
      }),
      execute: async ({ dir }) => {
        const files = await listWorkspaceFiles(workspaceId, dir ?? ".");
        return { ok: true, files };
      },
    }),

    runCommand: tool({
      description:
        "Run a shell command in the project workspace (e.g. `npm install`, `npm run build`). Times out after 120s.",
      inputSchema: z.object({
        command: z.string().describe("The shell command to run"),
      }),
      execute: async ({ command }) => {
        const check = validateCommand(command);
        if (!check.ok) {
          return {
            ok: false,
            command,
            error: `Blocked: ${check.reason}`,
            stdout: "",
            stderr: "",
          };
        }
        const safeCommand = check.command;
        const cwd = await ensureWorkspace(workspaceId);
        try {
          const { stdout, stderr } = await execAsync(safeCommand, {
            cwd,
            timeout: 120_000,
            maxBuffer: 10 * 1024 * 1024,
          });
          return {
            ok: true,
            command,
            stdout: truncate(stdout),
            stderr: truncate(stderr),
          };
        } catch (err) {
          const e = err as {
            message: string;
            stdout?: string;
            stderr?: string;
          };
          return {
            ok: false,
            command,
            error: e.message,
            stdout: truncate(e.stdout ?? ""),
            stderr: truncate(e.stderr ?? ""),
          };
        }
      },
    }),

    verifyApp: tool({
      description:
        "Build-and-run verification. Installs dependencies, starts the DEV server, waits for it to come up, loads a page over HTTP, and reports any build/compile/runtime errors it finds. Call this at the END of every build, and again after each fix. The app is NOT done until this returns { ok: true }. If ok is false, read `errors` and `logs`, fix the code, then call verifyApp again.",
      inputSchema: z.object({
        route: z
          .string()
          .optional()
          .describe("Page path to load, e.g. '/' or '/dashboard'. Defaults to '/'."),
      }),
      execute: async ({ route }) => {
        const rel = route ? (route.startsWith("/") ? route : `/${route}`) : "/";
        try {
          // Reuses the live-preview runner: install + clean start + wait-for-ready.
          await startPreview(workspaceId);
        } catch (e) {
          return {
            ok: false,
            stage: "start",
            errors: [
              `Failed to start the dev server: ${
                e instanceof Error ? e.message : String(e)
              }`,
            ],
            logs: [],
          };
        }

        const snap = snapshot(workspaceId);
        const errors: string[] = [];
        if (snap.status === "error") {
          errors.push(snap.error ?? "Dev server failed to start.");
        }
        if (snap.runtimeError) {
          errors.push(`Build/runtime error in logs: ${snap.runtimeError}`);
        }

        let httpStatus: number | undefined;
        if (snap.status === "running" && snap.url) {
          try {
            const ctrl = new AbortController();
            // Generous timeout: the first request to Metro (Expo Web) triggers a
            // cold bundle that can take longer than a Vite/Next dev response.
            const timer = setTimeout(() => ctrl.abort(), 45_000);
            const res = await fetch(snap.url + rel, { signal: ctrl.signal });
            clearTimeout(timer);
            httpStatus = res.status;
            const html = await res.text();
            if (res.status >= 500) {
              errors.push(`HTTP ${res.status} when loading ${rel}.`);
            }
            if (HTML_ERROR_MARKERS.some((re) => re.test(html))) {
              errors.push(
                `An error overlay/boundary was rendered on ${rel} — the page crashed at runtime even though the server is up.`,
              );
            }
          } catch (e) {
            errors.push(
              `Could not load ${rel}: ${e instanceof Error ? e.message : String(e)}`,
            );
          }
        }

        const ok = snap.status === "running" && errors.length === 0;
        return {
          ok,
          status: snap.status,
          url: snap.url,
          route: rel,
          httpStatus,
          errors,
          // Only surface logs when something is wrong, to keep tokens down.
          logs: ok ? [] : snap.logs.slice(-30),
          note: ok
            ? "App builds and serves without errors. Client-only interaction bugs may still exist; this check covers build/compile/server errors and error overlays."
            : "Verification failed. Fix the errors above and call verifyApp again.",
        };
      },
    }),
  };
}

import path from "node:path";
import { promises as fs } from "node:fs";
import { exec, spawn } from "node:child_process";
import { promisify } from "node:util";

const execAsync = promisify(exec);

// Generated projects live here, one folder per chat session.
export const WORKSPACE_ROOT = path.join(process.cwd(), ".workspaces");

const ID_RE = /^[a-zA-Z0-9_-]+$/;

export function workspaceDir(workspaceId: string): string {
  if (!ID_RE.test(workspaceId)) {
    throw new Error(`Invalid workspace id: ${workspaceId}`);
  }
  return path.join(WORKSPACE_ROOT, workspaceId);
}

export async function ensureWorkspace(workspaceId: string): Promise<string> {
  const dir = workspaceDir(workspaceId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

// Resolve a relative path inside the workspace, blocking traversal (`../`) escapes.
export function resolveInWorkspace(
  workspaceId: string,
  relPath: string,
): string {
  const dir = workspaceDir(workspaceId);
  const full = path.resolve(dir, relPath);
  if (full !== dir && !full.startsWith(dir + path.sep)) {
    throw new Error(`Path escapes workspace: ${relPath}`);
  }
  return full;
}

// Recursively list workspace paths (dirs end with "/"), skipping node_modules/.git.
// Build artifacts and caches that shouldn't show up as "project files".
const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  ".vite",
  ".cache",
  ".turbo",
  "coverage",
  ".svelte-kit",
]);

export async function listWorkspaceFiles(
  workspaceId: string,
  dir = ".",
): Promise<string[]> {
  await ensureWorkspace(workspaceId);
  const root = workspaceDir(workspaceId);
  const base = resolveInWorkspace(workspaceId, dir);
  const out: string[] = [];
  async function walk(d: string) {
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (IGNORED_DIRS.has(e.name)) continue;
      const fp = path.join(d, e.name);
      const rel = path.relative(root, fp);
      if (e.isDirectory()) {
        out.push(rel + "/");
        await walk(fp);
      } else {
        out.push(rel);
      }
    }
  }
  await walk(base);
  return out.sort();
}

export async function readWorkspaceFile(
  workspaceId: string,
  relPath: string,
): Promise<string | null> {
  const full = resolveInWorkspace(workspaceId, relPath);
  try {
    return await fs.readFile(full, "utf8");
  } catch {
    return null;
  }
}

// Git status per file (only meaningful once the workspace is a git repo, e.g.
// after a GitHub export). Returns a map of relative path -> two-char status
// code (e.g. "M", "A", "D", "??"). No side effects — never inits a repo.
export type GitStatusMap = Record<string, string>;

export async function gitStatus(
  workspaceId: string,
): Promise<{ repo: boolean; statuses: GitStatusMap }> {
  const dir = workspaceDir(workspaceId);
  try {
    await fs.access(path.join(dir, ".git"));
  } catch {
    return { repo: false, statuses: {} };
  }
  try {
    const { stdout } = await execAsync("git status --porcelain -uall", {
      cwd: dir,
      timeout: 15_000,
      maxBuffer: 5 * 1024 * 1024,
    });
    const statuses: GitStatusMap = {};
    for (const line of stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const code = line.slice(0, 2).trim() || "?";
      let file = line.slice(3);
      if (file.includes(" -> ")) file = file.split(" -> ")[1]; // rename
      file = file.replace(/^"|"$/g, ""); // unquote paths with special chars
      statuses[file] = code;
    }
    return { repo: true, statuses };
  } catch {
    return { repo: false, statuses: {} };
  }
}

// Zip the workspace (excluding deps/build artifacts) and return it as a Buffer.
// Uses the system `zip` writing to stdout, streamed via spawn to avoid buffer
// limits. Rejects if the workspace is empty or `zip` isn't available.
export async function zipWorkspace(workspaceId: string): Promise<Buffer> {
  const dir = workspaceDir(workspaceId);
  const entries = await fs.readdir(dir).catch(() => [] as string[]);
  if (entries.length === 0) {
    throw new Error("Workspace is empty — build something first.");
  }
  return new Promise<Buffer>((resolve, reject) => {
    const args = [
      "-r",
      "-q",
      "-X",
      "-", // write archive to stdout
      ".",
      "-x",
      "node_modules/*",
      ".next/*",
      "dist/*",
      "build/*",
      ".git/*",
      ".cache/*",
      ".turbo/*",
    ];
    const child = spawn("zip", args, { cwd: dir });
    const chunks: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.on("error", reject);
    child.on("close", (code) => {
      if (chunks.length > 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`zip failed (exit ${code})`));
    });
  });
}

// Save edited contents back to a workspace file (used by the code editor).
export async function writeWorkspaceFile(
  workspaceId: string,
  relPath: string,
  content: string,
): Promise<void> {
  const full = resolveInWorkspace(workspaceId, relPath);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, "utf8");
}

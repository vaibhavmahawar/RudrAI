import path from "node:path";
import { realpath, mkdir } from "node:fs/promises";

/**
 * Thrown when a requested path resolves outside the project workspace. The message is deliberately
 * generic — it never contains an absolute path — so a denied traversal cannot leak host layout
 * through the tool_call error (Level 9 §5, §7).
 */
export class PathEscapeError extends Error {
  constructor() {
    super("path escapes the project workspace");
    this.name = "PathEscapeError";
  }
}

/**
 * Absolute root for a workspace sandbox: `WORKSPACE_ROOT/{workspaceId}`. `workspaceId` is a project
 * id or — for run-isolated workspaces — the composite `{projectId}/{runId}` from `workspaceKey`.
 */
export function projectRoot(workspaceRoot: string, workspaceId: string): string {
  return path.resolve(workspaceRoot, workspaceId);
}

/**
 * Workspace key for run isolation: `{projectId}/{runId}`. Every run gets its own sandbox so files
 * from a prior run in the same project never leak into a later run's workspace or preview. Both ids
 * are server-derived cuids (never user input), so they're safe path segments.
 */
export function workspaceKey(projectId: string, runId: string): string {
  return path.join(projectId, runId);
}

/** True when `target` is the root itself or strictly nested beneath it (no `..` escape). */
function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Resolve a caller-supplied relative path against the project root and guarantee it stays inside.
 * Absolute inputs and `..` escapes are rejected up front (string jail). If any existing ancestor of
 * the target is a symlink, its real location is re-checked so a symlink cannot tunnel out
 * (defence in depth; container isolation remains deferred — Level 9 MCP1).
 */
export async function resolveInWorkspace(
  workspaceRoot: string,
  projectId: string,
  relPath: string,
): Promise<string> {
  const root = projectRoot(workspaceRoot, projectId);
  // Ensure the per-run sandbox exists so a brand-new run starts from an empty workspace
  // (build-from-scratch) instead of every fs.* call failing on a missing directory. Cloning an
  // existing repo into this root is a separate, opt-in "run target" concern.
  await mkdir(root, { recursive: true });
  // Models frequently emit paths with a leading slash ("/index.html", "/src/App.jsx") meaning the
  // project root — not the host root. Treat leading separators as root-relative so those calls
  // succeed while staying jailed. Parent traversal ("..") still escapes and is rejected below.
  const cleaned = relPath.replace(/^[\\/]+/, "");
  const resolved = path.resolve(root, cleaned);
  if (!isInside(root, resolved)) throw new PathEscapeError();

  // Walk up to the nearest existing ancestor and compare its realpath against the real root.
  const realRoot = await realpathOr(root, root);
  let probe = resolved;
  for (;;) {
    const real = await realpathSafe(probe);
    if (real !== null) {
      if (!isInside(realRoot, real)) throw new PathEscapeError();
      break;
    }
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  return resolved;
}

async function realpathSafe(p: string): Promise<string | null> {
  try {
    return await realpath(p);
  } catch {
    return null;
  }
}

async function realpathOr(p: string, fallback: string): Promise<string> {
  return (await realpathSafe(p)) ?? fallback;
}

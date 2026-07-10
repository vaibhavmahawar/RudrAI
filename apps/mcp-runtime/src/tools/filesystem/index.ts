import path from "node:path";
import { readFile, writeFile, mkdir, stat, readdir } from "node:fs/promises";
import { z } from "zod";
import type { ToolRegistry } from "../../registry/index.js";
import type { ToolContext, ToolDescriptor } from "../../registry/types.js";
import { projectRoot, resolveInWorkspace, workspaceKey } from "./sandbox.js";

const MAX_READ_BYTES = 1024 * 1024; // 1 MiB per read (Level 10 D4)
const SEARCH_MAX_FILES = 2000;
const SEARCH_LINE_CAP = 300;
const relPathSchema = z.string().min(1).max(1024);

interface Entry {
  name: string;
  type: "file" | "dir" | "other";
  size: number;
}

/**
 * Filesystem tools (Milestone 10). All I/O is jailed to `WORKSPACE_ROOT/{projectId}` via the
 * sandbox; the M9 executor supplies validation, permissions, timeout, retry, and tracing. Reads are
 * idempotent (retryable); `fs.write` is not.
 */
export function registerFilesystemTools(registry: ToolRegistry, workspaceRoot: string): void {
  const resolve = (ctx: ToolContext, rel: string): Promise<string> =>
    resolveInWorkspace(workspaceRoot, workspaceKey(ctx.projectId, ctx.runId), rel);

  const read: ToolDescriptor<{ path: string }, { path: string; content: string }> = {
    name: "fs.read",
    title: "Read file",
    description: "Read a UTF-8 file from the project workspace (max 1 MiB).",
    inputSchema: z.object({ path: relPathSchema }),
    inputJsonSchema: {
      type: "object",
      required: ["path"],
      properties: { path: { type: "string", description: "Workspace-relative path" } },
    },
    idempotent: true,
    requiredPermissions: ["fs:read"],
    timeoutMs: 5000,
    maxRetries: 1,
    dangerLevel: "low",
    handler: async (input, ctx) => {
      const abs = await resolve(ctx, input.path);
      const info = await stat(abs);
      if (info.isDirectory()) throw new Error("path is a directory");
      if (info.size > MAX_READ_BYTES) throw new Error("file exceeds 1 MiB read limit");
      const content = await readFile(abs, "utf8");
      return { path: input.path, content };
    },
  };

  const write: ToolDescriptor<{ path: string; content: string }, { path: string; bytes: number }> =
    {
      name: "fs.write",
      title: "Write file",
      description: "Create or overwrite a UTF-8 file in the project workspace (parent dirs created).",
      inputSchema: z.object({ path: relPathSchema, content: z.string().max(MAX_READ_BYTES) }),
      inputJsonSchema: {
        type: "object",
        required: ["path", "content"],
        properties: {
          path: { type: "string", description: "Workspace-relative path" },
          content: { type: "string" },
        },
      },
      idempotent: false,
      requiredPermissions: ["fs:write"],
      timeoutMs: 5000,
      maxRetries: 0,
      dangerLevel: "high",
      handler: async (input, ctx) => {
        const abs = await resolve(ctx, input.path);
        await mkdir(path.dirname(abs), { recursive: true });
        await writeFile(abs, input.content, "utf8");
        return { path: input.path, bytes: Buffer.byteLength(input.content, "utf8") };
      },
    };

  const list: ToolDescriptor<{ path?: string }, { path: string; entries: Entry[] }> = {
    name: "fs.list",
    title: "List directory",
    description: "List the entries of a directory in the project workspace.",
    inputSchema: z.object({ path: relPathSchema.optional() }),
    inputJsonSchema: {
      type: "object",
      properties: { path: { type: "string", description: "Workspace-relative dir (default root)" } },
    },
    idempotent: true,
    requiredPermissions: ["fs:read"],
    timeoutMs: 5000,
    maxRetries: 1,
    dangerLevel: "low",
    handler: async (input, ctx) => {
      const rel = input.path ?? ".";
      const abs = await resolve(ctx, rel);
      const dirents = await readdir(abs, { withFileTypes: true });
      const entries: Entry[] = [];
      for (const d of dirents) {
        const type: Entry["type"] = d.isFile() ? "file" : d.isDirectory() ? "dir" : "other";
        let size = 0;
        if (type === "file") {
          size = (await stat(path.join(abs, d.name))).size;
        }
        entries.push({ name: d.name, type, size });
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      return { path: rel, entries };
    },
  };

  const search: ToolDescriptor<
    { query: string; path?: string; maxResults?: number },
    { matches: { path: string; line: number; text: string }[] }
  > = {
    name: "fs.search",
    title: "Search files",
    description: "Find a literal substring across text files in the project workspace.",
    inputSchema: z.object({
      query: z.string().min(1).max(1024),
      path: relPathSchema.optional(),
      maxResults: z.number().int().min(1).max(500).optional(),
    }),
    inputJsonSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string" },
        path: { type: "string", description: "Workspace-relative dir (default root)" },
        maxResults: { type: "integer", minimum: 1, maximum: 500 },
      },
    },
    idempotent: true,
    requiredPermissions: ["fs:read"],
    timeoutMs: 10000,
    maxRetries: 1,
    dangerLevel: "low",
    handler: async (input, ctx) => {
      const root = projectRoot(workspaceRoot, workspaceKey(ctx.projectId, ctx.runId));
      const start = await resolve(ctx, input.path ?? ".");
      const limit = input.maxResults ?? 50;
      const matches: { path: string; line: number; text: string }[] = [];
      let filesScanned = 0;

      const walk = async (dir: string): Promise<void> => {
        if (matches.length >= limit || filesScanned >= SEARCH_MAX_FILES) return;
        const dirents = await readdir(dir, { withFileTypes: true });
        for (const d of dirents) {
          if (matches.length >= limit || filesScanned >= SEARCH_MAX_FILES) return;
          const abs = path.join(dir, d.name);
          if (d.isDirectory()) {
            await walk(abs);
            continue;
          }
          if (!d.isFile()) continue;
          const info = await stat(abs);
          if (info.size > MAX_READ_BYTES) continue;
          filesScanned += 1;
          let content: string;
          try {
            content = await readFile(abs, "utf8");
          } catch {
            continue;
          }
          if (content.includes("\u0000")) continue; // skip binary
          const rel = path.relative(root, abs);
          const lines = content.split("\n");
          for (let i = 0; i < lines.length; i += 1) {
            const text = lines[i] ?? "";
            if (text.includes(input.query)) {
              matches.push({ path: rel, line: i + 1, text: text.slice(0, SEARCH_LINE_CAP) });
              if (matches.length >= limit) return;
            }
          }
        }
      };

      await walk(start);
      return { matches };
    },
  };

  registry.register(read as ToolDescriptor);
  registry.register(write as ToolDescriptor);
  registry.register(list as ToolDescriptor);
  registry.register(search as ToolDescriptor);
}

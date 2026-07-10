import { z } from "zod";
import type { GitHubToolClient } from "@rudra/shared";
import type { ToolRegistry } from "../../registry/index.js";
import type { ToolDescriptor } from "../../registry/types.js";
import type { GitHubResolver } from "./resolver.js";

/**
 * GitHub tools (Milestone 11). Scoped to the project's connected repo + decrypted integration token
 * (Level 9 §4) via the injected resolver; the M9 executor supplies validation, permissions,
 * timeout, retry, and tracing. `readRepo` is idempotent; `openPR`/`comment` mutate external state
 * and are never auto-retried.
 */
export function registerGitHubTools(
  registry: ToolRegistry,
  client: GitHubToolClient,
  resolver: GitHubResolver,
): void {
  const readRepo: ToolDescriptor<
    { path?: string; ref?: string },
    { repo: string; defaultBranch?: string; private?: boolean; path?: string; content?: string }
  > = {
    name: "github.readRepo",
    title: "Read repository",
    description: "Read the connected repo's metadata, or a file's contents when a path is given.",
    inputSchema: z.object({
      path: z.string().min(1).max(1024).optional(),
      ref: z.string().min(1).max(255).optional(),
    }),
    inputJsonSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Repo-relative file path (omit for metadata)" },
        ref: { type: "string", description: "Branch/tag/SHA (default branch if omitted)" },
      },
    },
    idempotent: true,
    requiredPermissions: ["github:read"],
    timeoutMs: 10000,
    maxRetries: 1,
    dangerLevel: "low",
    handler: async (input, ctx) => {
      const t = await resolver.resolve(ctx.projectId);
      if (input.path) {
        const file = await client.getContent(t.owner, t.repo, input.path, input.ref, t.token);
        return { repo: `${t.owner}/${t.repo}`, path: file.path, content: file.content };
      }
      const info = await client.getRepo(t.owner, t.repo, t.token);
      return { repo: info.fullName, defaultBranch: info.defaultBranch, private: info.private };
    },
  };

  const openPR: ToolDescriptor<
    { title: string; head: string; base?: string; body?: string },
    { number: number; url: string }
  > = {
    name: "github.openPR",
    title: "Open pull request",
    description: "Open a pull request on the connected repository.",
    inputSchema: z.object({
      title: z.string().min(1).max(256),
      head: z.string().min(1).max(255),
      base: z.string().min(1).max(255).optional(),
      body: z.string().max(65536).optional(),
    }),
    inputJsonSchema: {
      type: "object",
      required: ["title", "head"],
      properties: {
        title: { type: "string" },
        head: { type: "string", description: "Source branch" },
        base: { type: "string", description: "Target branch (default branch if omitted)" },
        body: { type: "string" },
      },
    },
    idempotent: false,
    requiredPermissions: ["github:pr"],
    timeoutMs: 10000,
    maxRetries: 0,
    dangerLevel: "high",
    handler: async (input, ctx) => {
      const t = await resolver.resolve(ctx.projectId);
      const base = input.base ?? (await client.getRepo(t.owner, t.repo, t.token)).defaultBranch;
      return client.openPR(
        t.owner,
        t.repo,
        { title: input.title, head: input.head, base, body: input.body },
        t.token,
      );
    },
  };

  const comment: ToolDescriptor<
    { issueNumber: number; body: string },
    { id: number; url: string }
  > = {
    name: "github.comment",
    title: "Comment on issue/PR",
    description: "Add a comment to an issue or pull request on the connected repository.",
    inputSchema: z.object({
      issueNumber: z.number().int().positive(),
      body: z.string().min(1).max(65536),
    }),
    inputJsonSchema: {
      type: "object",
      required: ["issueNumber", "body"],
      properties: {
        issueNumber: { type: "integer" },
        body: { type: "string" },
      },
    },
    idempotent: false,
    requiredPermissions: ["github:pr"],
    timeoutMs: 10000,
    maxRetries: 0,
    dangerLevel: "medium",
    handler: async (input, ctx) => {
      const t = await resolver.resolve(ctx.projectId);
      return client.comment(t.owner, t.repo, input.issueNumber, input.body, t.token);
    },
  };

  registry.register(readRepo as ToolDescriptor);
  registry.register(openPR as ToolDescriptor);
  registry.register(comment as ToolDescriptor);
}

import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import { GitHubApiError, type GitHubPublishClient } from "@rudra/shared";
import { archiveWorkspace, collectRunFiles } from "../../preview/archive.js";
import { seedWorkspace } from "../../preview/templates.js";
import type { GitHubResolver } from "../../tools/github/resolver.js";

const seedBody = z.object({
  projectId: z.string().min(1).max(200),
  runId: z.string().min(1).max(200),
  stack: z.string().min(1).max(64).optional(),
});

const runParams = z.object({
  projectId: z.string().min(1).max(200),
  runId: z.string().min(1).max(200),
});

const pushBody = z.object({
  projectId: z.string().min(1).max(200),
  runId: z.string().min(1).max(200),
  name: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]+$/, "repo name may only contain letters, digits, . _ -")
    .max(100)
    .optional(),
  private: z.boolean().optional().default(true),
});

export interface WorkspaceRouteDeps {
  workspaceRoot: string;
  githubResolver: GitHubResolver;
  github: GitHubPublishClient;
}

/**
 * Internal seam for a run's workspace lifecycle + output (P0 seed, P3 export). The api-gateway calls
 * these after checking project membership; every route requires `X-Internal-Token`.
 */
export function registerWorkspaceRoutes(
  app: FastifyInstance,
  deps: WorkspaceRouteDeps,
  requireInternalToken: preHandlerHookHandler,
): void {
  const { workspaceRoot, githubResolver, github } = deps;

  // Seed a run's workspace with its stack skeleton before the roles build on top of it.
  app.post("/internal/workspace/seed", { preHandler: requireInternalToken }, async (req, reply) => {
    const { projectId, runId, stack } = seedBody.parse(req.body);
    const result = seedWorkspace(workspaceRoot, projectId, runId, stack);
    await reply.status(200).send(result);
  });

  // Download the run's generated source as a .zip (excludes deps/build output).
  app.get<{ Params: { projectId: string; runId: string } }>(
    "/internal/workspace/:projectId/:runId/archive",
    { preHandler: requireInternalToken },
    async (req, reply) => {
      const { projectId, runId } = runParams.parse(req.params);
      const zip = archiveWorkspace(workspaceRoot, projectId, runId);
      if (!zip) {
        await reply.status(404).send({ error: "workspace_not_found" });
        return;
      }
      await reply
        .header("content-type", "application/zip")
        .header("content-length", zip.length)
        .send(zip);
    },
  );

  // Publish the run's generated project to a fresh GitHub repo under the token owner's account.
  app.post("/internal/github/push", { preHandler: requireInternalToken }, async (req, reply) => {
    const { projectId, runId, name, private: isPrivate } = pushBody.parse(req.body);

    const token = await githubResolver.resolveToken(projectId);
    if (!token) {
      await reply.status(400).send({ error: "no_github_integration" });
      return;
    }

    const files = collectRunFiles(workspaceRoot, projectId, runId);
    if (!files) {
      await reply.status(404).send({ error: "workspace_not_found" });
      return;
    }

    const repoName = name ?? `rudra-${runId.slice(-8)}`;
    try {
      const result = await github.publishProject(
        {
          name: repoName,
          private: isPrivate,
          files: files.map((f) => ({ path: f.path, content: f.data })),
          commitMessage: "Initial commit from Rudra AI",
        },
        token,
      );
      await reply.status(200).send(result);
    } catch (err) {
      if (err instanceof GitHubApiError) {
        // 422 ⇒ repo name already exists; surface the upstream status + message.
        await reply.status(502).send({ error: "github_error", status: err.status, message: err.message });
        return;
      }
      throw err;
    }
  });
}

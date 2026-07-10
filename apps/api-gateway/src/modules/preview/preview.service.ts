import { MembershipRole, type PrismaClient } from "@rudra/db";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import type {
  GitHubPushResult,
  McpRuntimeClient,
  PreviewInfo,
  PreviewStatus,
  PushInput,
} from "../../lib/mcp-runtime.client.js";

/**
 * Preview/Run stage orchestration. Authorizes the caller as a project member, then proxies to the
 * mcp-runtime which owns the workspace files and serves them. The runtime being unreachable is a
 * 502 (UPSTREAM_ERROR), distinct from a normal "stopped" preview.
 */
export class PreviewService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly mcp: McpRuntimeClient,
    private readonly log: Logger,
  ) {}

  async start(userId: string, projectId: string, runId: string): Promise<PreviewInfo> {
    const run = await this.assertRunAccess(userId, projectId, runId);
    const info = await this.mcp.startPreview(projectId, runId, run.stack ?? undefined);
    if (!info) throw new AppError(ErrorCode.UPSTREAM_ERROR, "The preview runtime is unavailable.");
    if (info.status === "not_found") {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        "This run hasn't produced any files to preview. Start a new run, then launch the preview from its timeline.",
      );
    }
    this.log.info("preview started", { projectId, runId, phase: info.phase, kind: info.kind });
    return info;
  }

  async status(userId: string, projectId: string, runId: string): Promise<PreviewStatus> {
    await this.assertRunAccess(userId, projectId, runId);
    const status = await this.mcp.getPreview(projectId, runId);
    if (!status) throw new AppError(ErrorCode.UPSTREAM_ERROR, "The preview runtime is unavailable.");
    return status;
  }

  async stop(userId: string, projectId: string, runId: string): Promise<{ stopped: boolean }> {
    await this.assertRunAccess(userId, projectId, runId);
    const result = await this.mcp.stopPreview(projectId, runId);
    if (!result) throw new AppError(ErrorCode.UPSTREAM_ERROR, "The preview runtime is unavailable.");
    if (result.stopped) this.log.info("preview stopped", { projectId, runId });
    return result;
  }

  /** Download the run's generated source as a zip archive (P3 "run it locally"). */
  async archive(userId: string, projectId: string, runId: string): Promise<Buffer> {
    await this.assertRunAccess(userId, projectId, runId);
    const result = await this.mcp.downloadArchive(projectId, runId);
    if (!result) throw new AppError(ErrorCode.UPSTREAM_ERROR, "The preview runtime is unavailable.");
    if (result.status === "not_found") {
      throw new AppError(ErrorCode.NOT_FOUND, "This run hasn't produced any files to download.");
    }
    this.log.info("workspace archived", { projectId, runId, bytes: result.data.length });
    return result.data;
  }

  /** Publish the run's generated project to a fresh GitHub repo under the connected token (P3). */
  async pushToGitHub(
    userId: string,
    projectId: string,
    runId: string,
    input: PushInput,
  ): Promise<GitHubPushResult> {
    await this.assertRunAccess(userId, projectId, runId);
    const outcome = await this.mcp.pushToGitHub(projectId, runId, input);
    if (!outcome) throw new AppError(ErrorCode.UPSTREAM_ERROR, "The preview runtime is unavailable.");
    if (outcome.status === "no_integration") {
      throw new AppError(
        ErrorCode.VALIDATION_FAILED,
        "Connect a GitHub token in project settings before publishing.",
      );
    }
    if (outcome.status === "not_found") {
      throw new AppError(ErrorCode.NOT_FOUND, "This run hasn't produced any files to publish.");
    }
    if (outcome.status === "github_error") {
      throw new AppError(ErrorCode.UPSTREAM_ERROR, `GitHub rejected the push: ${outcome.message}`);
    }
    this.log.info("project pushed to github", { projectId, runId, repo: outcome.result.repo });
    return outcome.result;
  }

  /** Caller must be a project member and the run must belong to that project; returns the run. */
  private async assertRunAccess(
    userId: string,
    projectId: string,
    runId: string,
  ): Promise<{ id: string; stack: string | null }> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: { orgId: true },
    });
    if (!project) throw new AppError(ErrorCode.NOT_FOUND, "Project not found.");
    await assertRole(this.prisma, userId, project.orgId, MembershipRole.MEMBER);
    const run = await this.prisma.run.findFirst({
      where: { id: runId, projectId },
      select: { id: true, stack: true },
    });
    if (!run) throw new AppError(ErrorCode.NOT_FOUND, "Run not found.");
    return run;
  }
}

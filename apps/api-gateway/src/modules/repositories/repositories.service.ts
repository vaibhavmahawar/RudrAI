import { MembershipRole, type PrismaClient, type RepoProvider, type Repository } from "@rudra/db";
import { ActorType, AuditAction, EventType } from "@rudra/events";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import type { AiEngineClient, GraphSyncResult } from "../../lib/ai-engine.client.js";
import type { EventsEmitter } from "../../lib/events.js";
import type { GraphCache } from "../../lib/graph-cache.js";
import { GitHubApiError, type GitHubClient } from "../../lib/github.js";
import type { RepositoriesRepository } from "./repositories.repository.js";
import type { ConnectRepositoryRequest } from "./repositories.schema.js";

/** Injected outbound deps for validation/sync; absent in unit tests that don't exercise them. */
export interface RepositoriesServiceDeps {
  github?: GitHubClient;
  resolveGithubToken?: (projectId: string) => Promise<string | null>;
  aiEngine?: AiEngineClient;
  events?: EventsEmitter;
  graphCache?: GraphCache;
}

export interface ValidateResult {
  repository: RepositoryDto;
  github: { fullName: string; defaultBranch: string; private: boolean };
}

export interface RepositoryDto {
  id: string;
  projectId: string;
  provider: RepoProvider;
  url: string;
  defaultBranch: string;
  externalId: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RequestContext {
  ip?: string;
}

function toDto(r: Repository): RepositoryDto {
  return {
    id: r.id,
    projectId: r.projectId,
    provider: r.provider,
    url: r.url,
    defaultBranch: r.defaultBranch,
    externalId: r.externalId,
    lastSyncedAt: r.lastSyncedAt ? r.lastSyncedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Best-effort `owner/repo` extraction from a GitHub URL; null if it doesn't match. */
export function deriveExternalId(url: string): string | null {
  const m = url.match(/github\.com[:/]+([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

export class RepositoriesService {
  constructor(
    private readonly repo: RepositoriesRepository,
    private readonly prisma: PrismaClient,
    private readonly log: Logger,
    private readonly deps: RepositoriesServiceDeps = {},
  ) {}

  async listRepositories(userId: string, projectId: string): Promise<RepositoryDto[]> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);
    const repos = await this.repo.listByProject(projectId);
    return repos.map(toDto);
  }

  async connectRepository(
    userId: string,
    projectId: string,
    input: ConnectRepositoryRequest,
    ctx: RequestContext,
  ): Promise<RepositoryDto> {
    const orgId = await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);

    if (await this.repo.urlExists(projectId, input.url)) {
      throw new AppError(ErrorCode.ALREADY_EXISTS, "That repository is already connected.");
    }

    const repository = await this.repo.create({
      projectId,
      provider: input.provider as RepoProvider,
      url: input.url,
      defaultBranch: input.defaultBranch ?? "main",
      externalId: deriveExternalId(input.url),
    });
    await this.repo.writeAudit({
      action: AuditAction.RepositoryConnected,
      targetType: "repository",
      targetId: repository.id,
      actorUserId: userId,
      orgId,
      ip: ctx.ip,
      meta: { url: repository.url, provider: repository.provider },
    });
    this.log.info("repository connected", { repositoryId: repository.id, projectId });
    return toDto(repository);
  }

  async removeRepository(userId: string, repositoryId: string, ctx: RequestContext): Promise<void> {
    const repository = await this.repo.findById(repositoryId);
    if (!repository) throw new AppError(ErrorCode.NOT_FOUND, "Repository not found.");
    const orgId = await this.assertProjectRole(userId, repository.projectId, MembershipRole.ADMIN);

    await this.repo.softDelete(repository.id);
    await this.repo.writeAudit({
      action: AuditAction.RepositoryRemoved,
      targetType: "repository",
      targetId: repository.id,
      actorUserId: userId,
      orgId,
      ip: ctx.ip,
    });
    this.log.info("repository removed", { repositoryId: repository.id, actorUserId: userId });
  }

  /**
   * FR-1..4: validate the repo against GitHub using the project's stored token, then stamp
   * lastSyncedAt / defaultBranch / externalId. All outbound HTTP goes through the injected
   * GitHubClient (offline in tests).
   */
  async validateRepository(
    userId: string,
    repositoryId: string,
    ctx: RequestContext,
  ): Promise<ValidateResult> {
    const { github, resolveGithubToken } = this.deps;
    if (!github || !resolveGithubToken) {
      throw new AppError(ErrorCode.INTERNAL, "Repository validation is not configured.");
    }

    const repository = await this.repo.findById(repositoryId);
    if (!repository) throw new AppError(ErrorCode.NOT_FOUND, "Repository not found.");
    const orgId = await this.assertProjectRole(userId, repository.projectId, MembershipRole.MEMBER);

    const token = await resolveGithubToken(repository.projectId);
    if (!token) {
      throw new AppError(
        ErrorCode.CONFLICT,
        "No GitHub token is configured for this project. Add one in Integrations first.",
      );
    }

    const slug = deriveExternalId(repository.url);
    if (!slug) {
      throw new AppError(ErrorCode.VALIDATION_FAILED, "Repository URL is not a GitHub URL.");
    }
    const [owner, repo] = slug.split("/") as [string, string];

    let info;
    try {
      info = await github.getRepo(owner, repo, token);
    } catch (err) {
      throw this.mapGitHubError(err);
    }

    const updated = await this.repo.markValidated(
      repository.id,
      info.defaultBranch,
      info.externalId,
    );
    await this.repo.writeAudit({
      action: AuditAction.RepositoryValidated,
      targetType: "repository",
      targetId: repository.id,
      actorUserId: userId,
      orgId,
      ip: ctx.ip,
      meta: { fullName: info.fullName, defaultBranch: info.defaultBranch, private: info.private },
    });
    this.log.info("repository validated", { repositoryId: repository.id, actorUserId: userId });

    return {
      repository: toDto(updated),
      github: { fullName: info.fullName, defaultBranch: info.defaultBranch, private: info.private },
    };
  }

  /**
   * Trigger a knowledge-graph sync for the repo (Level 10 §5). Delegates the parse + Neo4j write to
   * ai-engine, emits `GraphUpdated` with the summary, and returns it. Read traversals arrive in M13.
   */
  async syncGraph(
    userId: string,
    repositoryId: string,
    _ctx: RequestContext,
  ): Promise<GraphSyncResult> {
    const { aiEngine } = this.deps;
    if (!aiEngine) {
      throw new AppError(ErrorCode.INTERNAL, "Graph sync is not configured.");
    }

    const repository = await this.repo.findById(repositoryId);
    if (!repository) throw new AppError(ErrorCode.NOT_FOUND, "Repository not found.");
    await this.assertProjectRole(userId, repository.projectId, MembershipRole.MEMBER);

    const summary = await aiEngine.syncGraph({
      projectId: repository.projectId,
      repositoryId: repository.id,
      repositoryName: deriveExternalId(repository.url) ?? repository.url,
      defaultBranch: repository.defaultBranch,
    });
    if (!summary) {
      throw new AppError(ErrorCode.UPSTREAM_ERROR, "Graph sync failed or ai-engine is unreachable.");
    }

    await this.deps.events?.emit({
      type: EventType.GraphUpdated,
      actorType: ActorType.USER,
      actorId: userId,
      projectId: repository.projectId,
      payload: { repositoryId: repository.id, ...summary },
    });
    // Invalidate cached traversals so reads reflect the new graph (Level 10 §7).
    await this.deps.graphCache?.bump(repository.projectId);
    this.log.info("graph synced", { repositoryId: repository.id, ...summary });
    return summary;
  }

  private mapGitHubError(err: unknown): AppError {
    if (err instanceof GitHubApiError) {
      if (err.status === 404) {
        return new AppError(
          ErrorCode.NOT_FOUND,
          "Repository not found on GitHub, or the token lacks access to it.",
        );
      }
      if (err.status === 401 || err.status === 403) {
        return new AppError(ErrorCode.UPSTREAM_ERROR, "GitHub rejected the configured token.");
      }
      if (err.status === 408) {
        return new AppError(ErrorCode.UPSTREAM_TIMEOUT, "GitHub timed out. Try again.");
      }
      return new AppError(ErrorCode.UPSTREAM_ERROR, "GitHub request failed.");
    }
    return new AppError(ErrorCode.UPSTREAM_ERROR, "GitHub request failed.");
  }

  /** Resolve a live project's org and enforce the caller's role in it. */
  private async assertProjectRole(
    userId: string,
    projectId: string,
    minRole: MembershipRole,
  ): Promise<string> {
    const orgId = await this.repo.findProjectOrgId(projectId);
    if (!orgId) throw new AppError(ErrorCode.NOT_FOUND, "Project not found.");
    await assertRole(this.prisma, userId, orgId, minRole);
    return orgId;
  }
}

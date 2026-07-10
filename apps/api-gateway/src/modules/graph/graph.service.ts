import { MembershipRole, type PrismaClient } from "@rudra/db";
import { AppError, ErrorCode } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import type {
  AiEngineClient,
  GraphFunctionList,
  GraphImpactResult,
  GraphOverview,
  GraphSearchResult,
} from "../../lib/ai-engine.client.js";
import type { GraphCache } from "../../lib/graph-cache.js";
import type { GraphRepository } from "./graph.repository.js";

/**
 * Read-only graph traversals (Level 10 §6). ai-engine owns the Neo4j queries; this service
 * enforces MEMBER access, then serves from the Redis cache (busted by a sync's version bump) or
 * proxies to ai-engine. A `null` from ai-engine (unreachable) surfaces as UPSTREAM_ERROR.
 */
export class GraphService {
  constructor(
    private readonly repo: GraphRepository,
    private readonly prisma: PrismaClient,
    private readonly aiEngine: AiEngineClient,
    private readonly cache: GraphCache,
  ) {}

  async search(userId: string, projectId: string, q: string, limit: number): Promise<GraphSearchResult> {
    await this.assertProjectRole(userId, projectId);
    return this.cache.wrap(projectId, `search:${limit}:${q}`, async () =>
      this.unwrap(await this.aiEngine.graphSearch(projectId, q, limit)),
    );
  }

  async callers(userId: string, projectId: string, sig: string): Promise<GraphFunctionList> {
    await this.assertProjectRole(userId, projectId);
    return this.cache.wrap(projectId, `callers:${sig}`, async () =>
      this.unwrap(await this.aiEngine.graphCallers(projectId, sig)),
    );
  }

  async callees(userId: string, projectId: string, sig: string): Promise<GraphFunctionList> {
    await this.assertProjectRole(userId, projectId);
    return this.cache.wrap(projectId, `callees:${sig}`, async () =>
      this.unwrap(await this.aiEngine.graphCallees(projectId, sig)),
    );
  }

  async impact(
    userId: string,
    projectId: string,
    sig: string,
    depth: number,
  ): Promise<GraphImpactResult> {
    await this.assertProjectRole(userId, projectId);
    return this.cache.wrap(projectId, `impact:${depth}:${sig}`, async () =>
      this.unwrap(await this.aiEngine.graphImpact(projectId, sig, depth)),
    );
  }

  async overview(userId: string, projectId: string): Promise<GraphOverview> {
    await this.assertProjectRole(userId, projectId);
    return this.cache.wrap(projectId, "overview", async () =>
      this.unwrap(await this.aiEngine.graphOverview(projectId)),
    );
  }

  private unwrap<T>(value: T | null): T {
    if (value === null) {
      throw new AppError(ErrorCode.UPSTREAM_ERROR, "The AI engine is unavailable.");
    }
    return value;
  }

  private async assertProjectRole(userId: string, projectId: string): Promise<string> {
    const orgId = await this.repo.findProjectOrgId(projectId);
    if (!orgId) throw new AppError(ErrorCode.NOT_FOUND, "Project not found.");
    await assertRole(this.prisma, userId, orgId, MembershipRole.MEMBER);
    return orgId;
  }
}

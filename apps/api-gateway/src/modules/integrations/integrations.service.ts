import { MembershipRole, type Integration, type PrismaClient, type RepoProvider } from "@rudra/db";
import { AuditAction } from "@rudra/events";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import { type SecretBox, last4 } from "../../lib/secret-box.js";
import type { IntegrationsRepository } from "./integrations.repository.js";

/** Safe, token-free view returned to clients (Milestone 4 §3). */
export interface IntegrationDto {
  provider: RepoProvider;
  last4: string | null;
  meta: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface RequestContext {
  ip?: string;
}

function toDto(i: Integration): IntegrationDto {
  const meta = (i.meta ?? null) as Record<string, unknown> | null;
  const preview = meta && typeof meta.last4 === "string" ? meta.last4 : null;
  return {
    provider: i.provider,
    last4: preview,
    meta,
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  };
}

export class IntegrationsService {
  constructor(
    private readonly repo: IntegrationsRepository,
    private readonly prisma: PrismaClient,
    private readonly secretBox: SecretBox,
    private readonly log: Logger,
  ) {}

  /** FR-4: list configured providers (never the token). */
  async listIntegrations(userId: string, projectId: string): Promise<IntegrationDto[]> {
    await this.assertProjectRole(userId, projectId, MembershipRole.MEMBER);
    const rows = await this.repo.listByProject(projectId);
    return rows.map(toDto);
  }

  /** FR-5: set/rotate a token (ADMIN+). Encrypts at rest; returns the safe view only. */
  async setIntegration(
    userId: string,
    projectId: string,
    provider: RepoProvider,
    token: string,
    ctx: RequestContext,
  ): Promise<IntegrationDto> {
    const orgId = await this.assertProjectRole(userId, projectId, MembershipRole.ADMIN);

    const encryptedToken = this.secretBox.encrypt(token);
    const meta = { last4: last4(token) };
    const integration = await this.repo.upsert(projectId, provider, encryptedToken, meta);

    // Audit records the action + last4 only — never the plaintext token.
    await this.repo.writeAudit({
      action: AuditAction.IntegrationSet,
      targetType: "integration",
      targetId: integration.id,
      actorUserId: userId,
      orgId,
      ip: ctx.ip,
      meta: { provider, last4: meta.last4 },
    });
    this.log.info("integration set", { projectId, provider, actorUserId: userId });
    return toDto(integration);
  }

  /** FR-6: remove credentials (ADMIN+). */
  async removeIntegration(
    userId: string,
    projectId: string,
    provider: RepoProvider,
    ctx: RequestContext,
  ): Promise<void> {
    const orgId = await this.assertProjectRole(userId, projectId, MembershipRole.ADMIN);
    const existing = await this.repo.findByProjectProvider(projectId, provider);
    if (!existing) throw new AppError(ErrorCode.NOT_FOUND, "No such integration.");

    await this.repo.delete(projectId, provider);
    await this.repo.writeAudit({
      action: AuditAction.IntegrationRemoved,
      targetType: "integration",
      targetId: existing.id,
      actorUserId: userId,
      orgId,
      ip: ctx.ip,
      meta: { provider },
    });
    this.log.info("integration removed", { projectId, provider, actorUserId: userId });
  }

  /**
   * Server-only: decrypt a stored token for later milestones (Git tools, graph sync). NOT
   * exposed via any HTTP route. Returns null if no credential is configured.
   */
  async getDecryptedToken(projectId: string, provider: RepoProvider): Promise<string | null> {
    const row = await this.repo.findByProjectProvider(projectId, provider);
    return row ? this.secretBox.decrypt(row.encryptedToken) : null;
  }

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

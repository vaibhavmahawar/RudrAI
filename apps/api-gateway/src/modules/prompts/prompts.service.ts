import { type Prompt, type RoleType } from "@rudra/db";
import { AuditAction } from "@rudra/events";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import type { AiEngineClient } from "../../lib/ai-engine.client.js";
import type { PromptsRepository } from "./prompts.repository.js";
import type { CreatePromptRequest, RenderPromptRequest } from "./prompts.schema.js";

export interface RequestContext {
  ip?: string;
}

export interface PromptVersionDto {
  id: string;
  key: string;
  version: number;
  roleType: RoleType | null;
  content: string;
  variables: string[];
  isActive: boolean;
  createdAt: string;
}

export interface PromptKeyDto {
  key: string;
  roleType: RoleType | null;
  activeVersion: number | null;
  latestVersion: number;
  versionCount: number;
}

export interface RenderDto {
  key: string;
  version: number;
  rendered: string;
}

/** `{{ name }}` placeholder grammar — kept in lock-step with ai-engine's extractor (Level 8 §3). */
const PLACEHOLDER = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;

export function extractVariables(content: string): string[] {
  const seen = new Set<string>();
  for (const match of content.matchAll(PLACEHOLDER)) seen.add(match[1]!);
  return [...seen];
}

function toVersionDto(p: Prompt): PromptVersionDto {
  return {
    id: p.id,
    key: p.key,
    version: p.version,
    roleType: p.roleType,
    content: p.content,
    variables: Array.isArray(p.variables) ? (p.variables as string[]) : [],
    isActive: p.isActive,
    createdAt: p.createdAt.toISOString(),
  };
}

export class PromptsService {
  constructor(
    private readonly repo: PromptsRepository,
    private readonly aiEngine: AiEngineClient,
    private readonly log: Logger,
  ) {}

  /** FR-1: one summary row per key. */
  async listKeys(): Promise<PromptKeyDto[]> {
    const rows = await this.repo.listAll(); // key asc, version desc
    const byKey = new Map<string, Prompt[]>();
    for (const row of rows) {
      const list = byKey.get(row.key) ?? [];
      list.push(row);
      byKey.set(row.key, list);
    }
    return [...byKey.entries()].map(([key, versions]) => {
      const active = versions.find((v) => v.isActive) ?? null;
      return {
        key,
        roleType: versions[0]!.roleType,
        activeVersion: active ? active.version : null,
        latestVersion: versions[0]!.version, // sorted desc
        versionCount: versions.length,
      };
    });
  }

  /** FR-2: all versions of a key (404 if the key is unknown). */
  async listVersions(key: string): Promise<PromptVersionDto[]> {
    const versions = await this.repo.listVersions(key);
    if (versions.length === 0) throw new AppError(ErrorCode.NOT_FOUND, "Prompt key not found.");
    return versions.map(toVersionDto);
  }

  /** FR-3: the active version of a key. */
  async getActive(key: string): Promise<PromptVersionDto> {
    const active = await this.repo.findActive(key);
    if (!active) throw new AppError(ErrorCode.NOT_FOUND, "Prompt key not found.");
    return toVersionDto(active);
  }

  /** FR-4: create the next version; variables are derived from the content (cannot drift). */
  async createVersion(
    userId: string,
    input: CreatePromptRequest,
    ctx: RequestContext,
  ): Promise<PromptVersionDto> {
    const variables = extractVariables(input.content);
    const created = await this.repo.createVersion({
      key: input.key,
      roleType: input.roleType ?? null,
      content: input.content,
      variables,
    });
    await this.repo.writeAudit({
      action: AuditAction.PromptVersionCreated,
      targetType: "prompt",
      targetId: created.id,
      actorUserId: userId,
      ip: ctx.ip,
      meta: { key: created.key, version: created.version, roleType: created.roleType },
    });
    this.log.info("prompt version created", {
      key: created.key,
      version: created.version,
      actorUserId: userId,
    });
    return toVersionDto(created);
  }

  /** FR-5: activate an existing version (roll back/forward). */
  async activate(
    userId: string,
    key: string,
    version: number,
    ctx: RequestContext,
  ): Promise<PromptVersionDto> {
    const activated = await this.repo.activate(key, version);
    if (!activated) throw new AppError(ErrorCode.NOT_FOUND, "Prompt version not found.");
    await this.repo.writeAudit({
      action: AuditAction.PromptActivated,
      targetType: "prompt",
      targetId: activated.id,
      actorUserId: userId,
      ip: ctx.ip,
      meta: { key, version },
    });
    this.log.info("prompt activated", { key, version, actorUserId: userId });
    return toVersionDto(activated);
  }

  /** FR-6: render a version through ai-engine (exercises the M5 internal seam). */
  async render(key: string, input: RenderPromptRequest): Promise<RenderDto> {
    const prompt = input.version
      ? await this.repo.findByKeyVersion(key, input.version)
      : await this.repo.findActive(key);
    if (!prompt) throw new AppError(ErrorCode.NOT_FOUND, "Prompt version not found.");

    const result = await this.aiEngine.renderPrompt({
      content: prompt.content,
      variables: input.variables,
    });
    if (!result.ok) {
      if (result.kind === "invalid") {
        throw new AppError(
          ErrorCode.VALIDATION_FAILED,
          "Missing values for required variables.",
          result.missing.map((field) => ({ field, issue: "required" })),
        );
      }
      throw new AppError(ErrorCode.UPSTREAM_ERROR, "The AI engine is unavailable.");
    }
    return { key: prompt.key, version: prompt.version, rendered: result.rendered };
  }
}

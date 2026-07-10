import { MembershipRole, type Project, type PrismaClient } from "@rudra/db";
import { AuditAction } from "@rudra/events";
import { AppError, ErrorCode, type Logger } from "@rudra/shared";
import { assertRole } from "../../lib/authorize.js";
import { baseSlugify } from "../../lib/slug.js";
import type { ProjectsRepository } from "./projects.repository.js";
import type { CreateProjectRequest, UpdateProjectRequest } from "./projects.schema.js";

export interface ProjectDto {
  id: string;
  orgId: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RequestContext {
  ip?: string;
}

function toDto(p: Project): ProjectDto {
  return {
    id: p.id,
    orgId: p.orgId,
    name: p.name,
    slug: p.slug,
    description: p.description,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export class ProjectsService {
  constructor(
    private readonly repo: ProjectsRepository,
    private readonly prisma: PrismaClient,
    private readonly log: Logger,
  ) {}

  /** FR-1: projects in an org the caller belongs to (soft-deleted excluded by the repo). */
  async listProjects(userId: string, orgId: string): Promise<ProjectDto[]> {
    await assertRole(this.prisma, userId, orgId, MembershipRole.MEMBER);
    const projects = await this.repo.listByOrg(orgId);
    return projects.map(toDto);
  }

  /** FR-2: any member may create; slug is unique per org (auto-suffixed on collision). */
  async createProject(
    userId: string,
    orgId: string,
    input: CreateProjectRequest,
    ctx: RequestContext,
  ): Promise<ProjectDto> {
    await assertRole(this.prisma, userId, orgId, MembershipRole.MEMBER);

    let slug: string;
    if (input.slug) {
      if (await this.repo.slugExists(orgId, input.slug)) {
        throw new AppError(ErrorCode.ALREADY_EXISTS, "A project with that slug already exists.");
      }
      slug = input.slug;
    } else {
      slug = await this.uniqueSlug(orgId, baseSlugify(input.name) || "project");
    }

    const project = await this.repo.create({
      orgId,
      name: input.name,
      slug,
      description: input.description,
    });
    await this.repo.writeAudit({
      action: AuditAction.ProjectCreated,
      targetType: "project",
      targetId: project.id,
      actorUserId: userId,
      orgId,
      ip: ctx.ip,
      meta: { name: project.name, slug: project.slug },
    });
    this.log.info("project created", { projectId: project.id, orgId, actorUserId: userId });
    return toDto(project);
  }

  /** FR-3: any member of the owning org may read. */
  async getProject(userId: string, projectId: string): Promise<ProjectDto> {
    const project = await this.loadForRole(userId, projectId, MembershipRole.MEMBER);
    return toDto(project);
  }

  /** FR-4: any member may update name/description (slug is stable). */
  async updateProject(
    userId: string,
    projectId: string,
    input: UpdateProjectRequest,
    ctx: RequestContext,
  ): Promise<ProjectDto> {
    const project = await this.loadForRole(userId, projectId, MembershipRole.MEMBER);
    const updated = await this.repo.update(project.id, {
      name: input.name,
      description: input.description,
    });
    await this.repo.writeAudit({
      action: AuditAction.ProjectUpdated,
      targetType: "project",
      targetId: project.id,
      actorUserId: userId,
      orgId: project.orgId,
      ip: ctx.ip,
      meta: { name: input.name, description: input.description },
    });
    this.log.info("project updated", { projectId: project.id, actorUserId: userId });
    return toDto(updated);
  }

  /** FR-5: ADMIN+ soft-deletes (row persists, invisible to reads). */
  async deleteProject(userId: string, projectId: string, ctx: RequestContext): Promise<void> {
    const project = await this.loadForRole(userId, projectId, MembershipRole.ADMIN);
    await this.repo.softDelete(project.id);
    await this.repo.writeAudit({
      action: AuditAction.ProjectDeleted,
      targetType: "project",
      targetId: project.id,
      actorUserId: userId,
      orgId: project.orgId,
      ip: ctx.ip,
    });
    this.log.info("project deleted", { projectId: project.id, actorUserId: userId });
  }

  /** Load a live project then enforce the caller's role in its owning org. */
  private async loadForRole(
    userId: string,
    projectId: string,
    minRole: MembershipRole,
  ): Promise<Project> {
    const project = await this.repo.findById(projectId);
    if (!project) throw new AppError(ErrorCode.NOT_FOUND, "Project not found.");
    await assertRole(this.prisma, userId, project.orgId, minRole);
    return project;
  }

  private async uniqueSlug(orgId: string, base: string): Promise<string> {
    let candidate = base;
    let n = 2;
    while (await this.repo.slugExists(orgId, candidate)) {
      candidate = `${base}-${n}`;
      n += 1;
    }
    return candidate;
  }
}

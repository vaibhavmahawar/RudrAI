import { beforeEach, describe, expect, it } from "vitest";
import { createLogger, ErrorCode } from "@rudra/shared";
import { AuditAction } from "@rudra/events";
import { MembershipRole, type Project, type PrismaClient } from "@rudra/db";
import { ProjectsService } from "./projects.service.js";
import type {
  CreateProjectData,
  ProjectsRepository,
  UpdateProjectData,
} from "./projects.repository.js";

const log = createLogger("test", "error");

interface MembershipRow {
  userId: string;
  orgId: string;
  role: MembershipRole;
}

class Model {
  memberships: MembershipRow[] = [];
  projects: Project[] = [];
  audits: string[] = [];
  private seq = 0;

  nextId(): string {
    this.seq += 1;
    return `p${this.seq}`;
  }
}

function fakeRepo(model: Model): ProjectsRepository {
  const repo: Partial<ProjectsRepository> = {
    async listByOrg(orgId) {
      return model.projects.filter((p) => p.orgId === orgId && p.deletedAt === null);
    },
    async findById(projectId) {
      return model.projects.find((p) => p.id === projectId && p.deletedAt === null) ?? null;
    },
    async slugExists(orgId, slug) {
      return model.projects.some((p) => p.orgId === orgId && p.slug === slug);
    },
    async create(data: CreateProjectData) {
      const now = new Date();
      const project: Project = {
        id: model.nextId(),
        orgId: data.orgId,
        name: data.name,
        slug: data.slug,
        description: data.description ?? null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      model.projects.push(project);
      return project;
    },
    async update(projectId, data: UpdateProjectData) {
      const p = model.projects.find((x) => x.id === projectId)!;
      if (data.name !== undefined) p.name = data.name;
      if (data.description !== undefined) p.description = data.description;
      p.updatedAt = new Date();
      return p;
    },
    async softDelete(projectId) {
      const p = model.projects.find((x) => x.id === projectId)!;
      p.deletedAt = new Date();
      return p;
    },
    async writeAudit(entry) {
      model.audits.push(entry.action);
    },
  };
  return repo as ProjectsRepository;
}

function fakePrisma(model: Model): PrismaClient {
  return {
    membership: {
      findUnique: async ({ where }: { where: { userId_orgId: { userId: string; orgId: string } } }) => {
        const { userId, orgId } = where.userId_orgId;
        const m = model.memberships.find((x) => x.userId === userId && x.orgId === orgId);
        return m ? { ...m, id: `m_${userId}_${orgId}` } : null;
      },
    },
  } as unknown as PrismaClient;
}

function setup(): { model: Model; service: ProjectsService } {
  const model = new Model();
  model.memberships.push({ userId: "member", orgId: "orgA", role: MembershipRole.MEMBER });
  model.memberships.push({ userId: "admin", orgId: "orgA", role: MembershipRole.ADMIN });
  const service = new ProjectsService(fakeRepo(model), fakePrisma(model), log);
  return { model, service };
}

describe("ProjectsService.createProject", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("derives a slug from the name and audits creation", async () => {
    const p = await ctx.service.createProject("member", "orgA", { name: "Payments" }, {});
    expect(p.slug).toBe("payments");
    expect(ctx.model.audits).toContain(AuditAction.ProjectCreated);
  });

  it("auto-suffixes the slug on collision within the org", async () => {
    await ctx.service.createProject("member", "orgA", { name: "Payments" }, {});
    const second = await ctx.service.createProject("member", "orgA", { name: "Payments" }, {});
    expect(second.slug).toBe("payments-2");
    const third = await ctx.service.createProject("member", "orgA", { name: "Payments" }, {});
    expect(third.slug).toBe("payments-3");
  });

  it("rejects a client-supplied slug that already exists (409)", async () => {
    await ctx.service.createProject("member", "orgA", { name: "Payments", slug: "pay" }, {});
    await expect(
      ctx.service.createProject("member", "orgA", { name: "Other", slug: "pay" }, {}),
    ).rejects.toMatchObject({ code: ErrorCode.ALREADY_EXISTS });
  });

  it("blocks a non-member from creating (403 CROSS_TENANT)", async () => {
    await expect(
      ctx.service.createProject("stranger", "orgA", { name: "Nope" }, {}),
    ).rejects.toMatchObject({ code: ErrorCode.CROSS_TENANT });
  });
});

describe("ProjectsService reads & tenancy", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("excludes soft-deleted projects from list and get", async () => {
    const p = await ctx.service.createProject("admin", "orgA", { name: "Temp" }, {});
    await ctx.service.deleteProject("admin", p.id, {});
    const list = await ctx.service.listProjects("member", "orgA");
    expect(list).toHaveLength(0);
    await expect(ctx.service.getProject("member", p.id)).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });

  it("returns 404 for a project the caller cannot see", async () => {
    await expect(ctx.service.getProject("member", "missing")).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });
});

describe("ProjectsService.deleteProject", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("forbids a non-ADMIN member from deleting (403 FORBIDDEN)", async () => {
    const p = await ctx.service.createProject("member", "orgA", { name: "Keep" }, {});
    await expect(ctx.service.deleteProject("member", p.id, {})).rejects.toMatchObject({
      code: ErrorCode.FORBIDDEN,
    });
  });

  it("soft-deletes as ADMIN and records an audit row", async () => {
    const p = await ctx.service.createProject("admin", "orgA", { name: "Gone" }, {});
    await ctx.service.deleteProject("admin", p.id, {});
    expect(ctx.model.projects[0]!.deletedAt).not.toBeNull();
    expect(ctx.model.audits).toContain(AuditAction.ProjectDeleted);
  });
});

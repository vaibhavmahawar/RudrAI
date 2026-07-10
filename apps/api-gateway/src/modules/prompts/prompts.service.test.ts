import { beforeEach, describe, expect, it } from "vitest";
import { createLogger, ErrorCode } from "@rudra/shared";
import { AuditAction } from "@rudra/events";
import { type Prompt } from "@rudra/db";
import { PromptsService, extractVariables } from "./prompts.service.js";
import type { CreateVersionData, PromptsRepository } from "./prompts.repository.js";
import type { AiEngineClient, RenderResult } from "../../lib/ai-engine.client.js";

const log = createLogger("test", "error");

class Model {
  prompts: Prompt[] = [];
  audits: string[] = [];
  private seq = 0;
  nextId(): string {
    this.seq += 1;
    return `p${this.seq}`;
  }
}

function fakeRepo(model: Model): PromptsRepository {
  const repo: Partial<PromptsRepository> = {
    async listAll() {
      return [...model.prompts].sort((a, b) =>
        a.key === b.key ? b.version - a.version : a.key < b.key ? -1 : 1,
      );
    },
    async listVersions(key) {
      return model.prompts.filter((p) => p.key === key).sort((a, b) => b.version - a.version);
    },
    async findActive(key) {
      return model.prompts.find((p) => p.key === key && p.isActive) ?? null;
    },
    async findByKeyVersion(key, version) {
      return model.prompts.find((p) => p.key === key && p.version === version) ?? null;
    },
    async createVersion(data: CreateVersionData) {
      const max = model.prompts
        .filter((p) => p.key === data.key)
        .reduce((m, p) => Math.max(m, p.version), 0);
      model.prompts.forEach((p) => {
        if (p.key === data.key) p.isActive = false;
      });
      const row: Prompt = {
        id: model.nextId(),
        key: data.key,
        version: max + 1,
        roleType: data.roleType ?? null,
        content: data.content,
        variables: data.variables,
        isActive: true,
        createdAt: new Date(),
      };
      model.prompts.push(row);
      return row;
    },
    async activate(key, version) {
      const row = model.prompts.find((p) => p.key === key && p.version === version);
      if (!row) return null;
      model.prompts.forEach((p) => {
        if (p.key === key) p.isActive = false;
      });
      row.isActive = true;
      return row;
    },
    async writeAudit(entry) {
      model.audits.push(entry.action);
    },
  };
  return repo as PromptsRepository;
}

function fakeAiEngine(result: RenderResult): AiEngineClient {
  return {
    async models() {
      return { providers: ["mock"], default: "mock" };
    },
    async renderPrompt() {
      return result;
    },
    async complete() {
      return null;
    },
    async embed() {
      return null;
    },
    async runStep() {
      return null;
    },
    async syncGraph() {
      return null;
    },
    async graphSearch() {
      return null;
    },
    async graphCallers() {
      return null;
    },
    async graphCallees() {
      return null;
    },
    async graphImpact() {
      return null;
    },
    async graphOverview() {
      return null;
    },
    async listStacks() {
      return null;
    },
    async classifyStack() {
      return null;
    },
    async judge() {
      return null;
    },
  };
}

function setup(render: RenderResult = { ok: true, rendered: "" }) {
  const model = new Model();
  const service = new PromptsService(fakeRepo(model), fakeAiEngine(render), log);
  return { model, service };
}

describe("extractVariables", () => {
  it("returns ordered, de-duplicated placeholder names", () => {
    expect(extractVariables("Hi {{name}} and {{ name }} then {{other}}")).toEqual([
      "name",
      "other",
    ]);
    expect(extractVariables("none")).toEqual([]);
  });
});

describe("PromptsService", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("creates v1 active with derived variables and audits", async () => {
    const v = await ctx.service.createVersion("u1", { key: "demo.greet", content: "Hi {{name}}" }, {});
    expect(v.version).toBe(1);
    expect(v.isActive).toBe(true);
    expect(v.variables).toEqual(["name"]);
    expect(ctx.model.audits).toContain(AuditAction.PromptVersionCreated);
  });

  it("appends v2 as active and deactivates v1", async () => {
    await ctx.service.createVersion("u1", { key: "demo.greet", content: "Hi {{name}}" }, {});
    const v2 = await ctx.service.createVersion("u1", { key: "demo.greet", content: "Yo {{name}}" }, {});
    expect(v2.version).toBe(2);
    const versions = await ctx.service.listVersions("demo.greet");
    expect(versions.map((v) => v.isActive)).toEqual([true, false]); // v2 active, v1 not
    const active = await ctx.service.getActive("demo.greet");
    expect(active.version).toBe(2);
  });

  it("activate rolls back to an older version", async () => {
    await ctx.service.createVersion("u1", { key: "demo.greet", content: "v1 {{name}}" }, {});
    await ctx.service.createVersion("u1", { key: "demo.greet", content: "v2 {{name}}" }, {});
    const back = await ctx.service.activate("u1", "demo.greet", 1, {});
    expect(back.version).toBe(1);
    expect((await ctx.service.getActive("demo.greet")).version).toBe(1);
    expect(ctx.model.audits).toContain(AuditAction.PromptActivated);
  });

  it("listKeys summarizes active/latest/count", async () => {
    await ctx.service.createVersion("u1", { key: "a.one", content: "x" }, {});
    await ctx.service.createVersion("u1", { key: "a.one", content: "y" }, {});
    await ctx.service.createVersion("u1", { key: "b.two", content: "z" }, {});
    const keys = await ctx.service.listKeys();
    const a = keys.find((k) => k.key === "a.one")!;
    expect(a).toMatchObject({ activeVersion: 2, latestVersion: 2, versionCount: 2 });
  });

  it("getActive / listVersions 404 for unknown key", async () => {
    await expect(ctx.service.getActive("nope")).rejects.toMatchObject({ code: ErrorCode.NOT_FOUND });
    await expect(ctx.service.listVersions("nope")).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });

  it("activate 404 for unknown version", async () => {
    await ctx.service.createVersion("u1", { key: "demo.greet", content: "v1" }, {});
    await expect(ctx.service.activate("u1", "demo.greet", 9, {})).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });

  it("render returns text on success", async () => {
    const { service } = setup({ ok: true, rendered: "Hello Ada" });
    await service.createVersion("u1", { key: "demo.greet", content: "Hello {{name}}" }, {});
    const res = await service.render("demo.greet", { variables: { name: "Ada" } });
    expect(res).toMatchObject({ key: "demo.greet", version: 1, rendered: "Hello Ada" });
  });

  it("render maps missing variables to VALIDATION_FAILED with details", async () => {
    const { service } = setup({ ok: false, kind: "invalid", missing: ["name"] });
    await service.createVersion("u1", { key: "demo.greet", content: "Hello {{name}}" }, {});
    await expect(service.render("demo.greet", { variables: {} })).rejects.toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      details: [{ field: "name", issue: "required" }],
    });
  });

  it("render maps an unreachable engine to UPSTREAM_ERROR", async () => {
    const { service } = setup({ ok: false, kind: "upstream" });
    await service.createVersion("u1", { key: "demo.greet", content: "Hello {{name}}" }, {});
    await expect(service.render("demo.greet", { variables: { name: "Ada" } })).rejects.toMatchObject(
      { code: ErrorCode.UPSTREAM_ERROR },
    );
  });

  it("render 404 when key has no version", async () => {
    await expect(ctx.service.render("ghost", { variables: {} })).rejects.toMatchObject({
      code: ErrorCode.NOT_FOUND,
    });
  });
});

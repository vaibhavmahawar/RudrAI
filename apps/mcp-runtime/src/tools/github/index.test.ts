import { beforeEach, describe, expect, it } from "vitest";
import type {
  GitHubFile,
  GitHubRepoInfo,
  GitHubToolClient,
  OpenPrInput,
  OpenPrResult,
  CommentResult,
} from "@rudra/shared";
import { ToolRegistry } from "../../registry/index.js";
import type { ToolContext, ToolDescriptor } from "../../registry/types.js";
import type { GitHubResolver } from "./resolver.js";
import { registerGitHubTools } from "./index.js";

const TARGET = { owner: "acme", repo: "api", token: "ghp_x" };

interface Calls {
  openPR?: { owner: string; repo: string; input: OpenPrInput; token: string };
  comment?: { owner: string; repo: string; issueNumber: number; body: string; token: string };
  getContent?: { path: string; ref: string | undefined };
}

let calls: Calls;
let registry: ToolRegistry;

const fakeClient: GitHubToolClient = {
  async getRepo(): Promise<GitHubRepoInfo> {
    return { fullName: "acme/api", defaultBranch: "trunk", private: true, externalId: "1" };
  },
  async getContent(owner, repo, path, ref): Promise<GitHubFile> {
    calls.getContent = { path, ref };
    return { path, content: "file body", size: 9 };
  },
  async openPR(owner, repo, input, token): Promise<OpenPrResult> {
    calls.openPR = { owner, repo, input, token };
    return { number: 7, url: "https://github.com/acme/api/pull/7" };
  },
  async comment(owner, repo, issueNumber, body, token): Promise<CommentResult> {
    calls.comment = { owner, repo, issueNumber, body, token };
    return { id: 99, url: "https://github.com/acme/api/issues/7#issuecomment-99" };
  },
};

const fakeResolver = { async resolve() { return TARGET; } } as unknown as GitHubResolver;

function ctx(): ToolContext {
  return { runStepId: "s1", runId: "r1", projectId: "prj1", signal: new AbortController().signal };
}

async function call<O = unknown>(name: string, input: unknown): Promise<O> {
  const tool = registry.get(name) as ToolDescriptor<unknown, O>;
  return tool.handler(input, ctx());
}

beforeEach(() => {
  calls = {};
  registry = new ToolRegistry();
  registerGitHubTools(registry, fakeClient, fakeResolver);
});

describe("github tools", () => {
  it("registers the three tools with the right scopes and idempotency", () => {
    expect(registry.list().map((t) => t.name)).toEqual(
      expect.arrayContaining(["github.readRepo", "github.openPR", "github.comment"]),
    );
    expect(registry.get("github.readRepo")!.requiredPermissions).toEqual(["github:read"]);
    expect(registry.get("github.readRepo")!.idempotent).toBe(true);
    expect(registry.get("github.openPR")!.requiredPermissions).toEqual(["github:pr"]);
    expect(registry.get("github.openPR")!.idempotent).toBe(false);
    expect(registry.get("github.comment")!.requiredPermissions).toEqual(["github:pr"]);
  });

  it("readRepo returns metadata when no path is given", async () => {
    const res = await call<{ repo: string; defaultBranch: string; private: boolean }>(
      "github.readRepo",
      {},
    );
    expect(res).toEqual({ repo: "acme/api", defaultBranch: "trunk", private: true });
  });

  it("readRepo returns file contents when a path is given", async () => {
    const res = await call<{ repo: string; path: string; content: string }>("github.readRepo", {
      path: "src/main.ts",
      ref: "dev",
    });
    expect(res).toEqual({ repo: "acme/api", path: "src/main.ts", content: "file body" });
    expect(calls.getContent).toEqual({ path: "src/main.ts", ref: "dev" });
  });

  it("openPR opens a PR and defaults base to the repo default branch", async () => {
    const res = await call<OpenPrResult>("github.openPR", {
      title: "Add feature",
      head: "feature-x",
      body: "why",
    });
    expect(res).toEqual({ number: 7, url: "https://github.com/acme/api/pull/7" });
    expect(calls.openPR!.input).toEqual({
      title: "Add feature",
      head: "feature-x",
      base: "trunk",
      body: "why",
    });
  });

  it("openPR uses an explicit base when provided", async () => {
    await call("github.openPR", { title: "t", head: "h", base: "release" });
    expect(calls.openPR!.input.base).toBe("release");
  });

  it("comment posts to the given issue number", async () => {
    const res = await call<CommentResult>("github.comment", { issueNumber: 7, body: "LGTM" });
    expect(res.id).toBe(99);
    expect(calls.comment).toMatchObject({ issueNumber: 7, body: "LGTM", token: "ghp_x" });
  });
});

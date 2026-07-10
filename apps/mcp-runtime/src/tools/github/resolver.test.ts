import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@rudra/db";
import { SecretBox } from "@rudra/shared";
import { GitHubResolver } from "./resolver.js";

const secretBox = new SecretBox("test-integration-encryption-key");

interface FakeData {
  integration?: { encryptedToken: string } | null;
  repository?: { url: string; deletedAt: Date | null } | null;
}

function fakePrisma(data: FakeData): PrismaClient {
  return {
    integration: {
      async findUnique() {
        return data.integration ?? null;
      },
    },
    repository: {
      async findFirst() {
        return data.repository ?? null;
      },
    },
  } as unknown as PrismaClient;
}

describe("GitHubResolver", () => {
  it("returns owner/repo and the decrypted token", async () => {
    const prisma = fakePrisma({
      integration: { encryptedToken: secretBox.encrypt("ghp_secret") },
      repository: { url: "https://github.com/acme/api", deletedAt: null },
    });
    const target = await new GitHubResolver(prisma, secretBox).resolve("prj1");
    expect(target).toEqual({ owner: "acme", repo: "api", token: "ghp_secret" });
  });

  it("parses a .git ssh-style URL", async () => {
    const prisma = fakePrisma({
      integration: { encryptedToken: secretBox.encrypt("t") },
      repository: { url: "git@github.com:acme/api.git", deletedAt: null },
    });
    const target = await new GitHubResolver(prisma, secretBox).resolve("prj1");
    expect(target.owner).toBe("acme");
    expect(target.repo).toBe("api");
  });

  it("throws when the project has no GitHub integration", async () => {
    const prisma = fakePrisma({ integration: null });
    await expect(new GitHubResolver(prisma, secretBox).resolve("prj1")).rejects.toThrow(
      "no GitHub integration",
    );
  });

  it("throws when no repository is connected", async () => {
    const prisma = fakePrisma({
      integration: { encryptedToken: secretBox.encrypt("t") },
      repository: null,
    });
    await expect(new GitHubResolver(prisma, secretBox).resolve("prj1")).rejects.toThrow(
      "no repository connected",
    );
  });

  it("throws when the repo URL is not a GitHub URL", async () => {
    const prisma = fakePrisma({
      integration: { encryptedToken: secretBox.encrypt("t") },
      repository: { url: "https://gitlab.com/acme/api", deletedAt: null },
    });
    await expect(new GitHubResolver(prisma, secretBox).resolve("prj1")).rejects.toThrow(
      "not a GitHub URL",
    );
  });
});

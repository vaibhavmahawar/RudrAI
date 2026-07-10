import { RepoProvider, type PrismaClient } from "@rudra/db";
import { type SecretBox, parseRepoUrl } from "@rudra/shared";

export interface GitHubTarget {
  owner: string;
  repo: string;
  token: string;
}

/**
 * Resolves the GitHub target for a project (Level 9 §4 resource scoping): its connected repository
 * (owner/repo) plus the decrypted integration token. Reads the M4 `Integration` + `Repository`
 * rows directly via mcp-runtime's own Prisma client — no api-gateway hop for secrets.
 */
export class GitHubResolver {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly secretBox: SecretBox,
  ) {}

  async resolve(projectId: string): Promise<GitHubTarget> {
    const integration = await this.prisma.integration.findUnique({
      where: { projectId_provider: { projectId, provider: RepoProvider.GITHUB } },
    });
    if (!integration) throw new Error("no GitHub integration for this project");

    const repository = await this.prisma.repository.findFirst({
      where: { projectId, provider: RepoProvider.GITHUB, deletedAt: null },
      orderBy: { createdAt: "desc" },
    });
    if (!repository) throw new Error("no repository connected to this project");

    const parsed = parseRepoUrl(repository.url);
    if (!parsed) throw new Error("connected repository URL is not a GitHub URL");

    const token = this.secretBox.decrypt(integration.encryptedToken);
    return { owner: parsed.owner, repo: parsed.repo, token };
  }

  /**
   * Just the decrypted GitHub token for a project — used when publishing to a *new* repo (P3),
   * where no repository is connected yet. `null` if the project has no GitHub integration.
   */
  async resolveToken(projectId: string): Promise<string | null> {
    const integration = await this.prisma.integration.findUnique({
      where: { projectId_provider: { projectId, provider: RepoProvider.GITHUB } },
    });
    return integration ? this.secretBox.decrypt(integration.encryptedToken) : null;
  }
}

import { promises as fs } from "node:fs";
import path from "node:path";
import { exec } from "node:child_process";
import { promisify } from "node:util";
import { ensureWorkspace } from "./workspace";

const execAsync = promisify(exec);

export type ExportResult = { url: string; owner: string; repo: string };

export type GitHubStatus = {
  configured: boolean;
  account?: string;
  error?: string;
};

/**
 * Reports whether GitHub export is configured (a GITHUB_TOKEN is present and
 * valid) and, if so, which account repos will be pushed to. Used by the UI to
 * warn before pushing instead of silently creating a repo.
 */
export async function getGitHubStatus(): Promise<GitHubStatus> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return { configured: false };
  try {
    const me = await githubApi(token, "/user");
    const account = (me.login as string) || undefined;
    return { configured: Boolean(account), account };
  } catch (e) {
    return {
      configured: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

type Json = Record<string, unknown>;

async function githubApi(
  token: string,
  endpoint: string,
  body?: unknown,
): Promise<Json> {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok) {
    throw new Error((data.message as string) || `GitHub API error ${res.status}`);
  }
  return data;
}

function sanitizeRepoName(name: string): string {
  return (
    name
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, "-")
      .replace(/^-+|-+$/g, "") || "rudra-app"
  );
}

export async function exportToGitHub(
  workspaceId: string,
  repoNameInput: string,
  isPrivate: boolean,
): Promise<ExportResult> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    throw new Error(
      "GITHUB_TOKEN is not set. Create a GitHub personal access token with 'repo' scope, add it to rudra-ai/.env.local as GITHUB_TOKEN=..., then restart the dev server.",
    );
  }

  const dir = await ensureWorkspace(workspaceId);
  const entries = await fs.readdir(dir).catch(() => [] as string[]);
  if (entries.length === 0) {
    throw new Error("Workspace is empty — build something before exporting.");
  }

  const repo = sanitizeRepoName(repoNameInput);

  const me = await githubApi(token, "/user");
  const owner = me.login as string;
  if (!owner) throw new Error("Could not resolve GitHub account from token.");

  const created = await githubApi(token, "/user/repos", {
    name: repo,
    private: isPrivate,
    auto_init: false,
  });
  const cloneUrl = created.clone_url as string;
  const htmlUrl = created.html_url as string;

  await fs.writeFile(
    path.join(dir, ".gitignore"),
    ["node_modules/", ".next/", "dist/", "build/", ".env*", ""].join("\n"),
    "utf8",
  );

  // Safety net: guarantee a README exists so the pushed repo is presentable,
  // even if the agent skipped it.
  const hasReadme = entries.some((e) => e.toLowerCase() === "readme.md");
  if (!hasReadme) {
    const title = repo.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    await fs.writeFile(
      path.join(dir, "README.md"),
      [
        `# ${title}`,
        "",
        "Generated with [RudrAI](https://github.com/vaibhavmahawar/RudrAI) — an AI software engineering assistant.",
        "",
        "## Getting Started",
        "",
        "```bash",
        "npm install",
        "npm run dev",
        "```",
        "",
      ].join("\n"),
      "utf8",
    );
  }

  const authRemote = cloneUrl.replace(
    "https://",
    `https://${owner}:${token}@`,
  );
  const opts = {
    cwd: dir,
    env: process.env,
    timeout: 120_000,
    maxBuffer: 10 * 1024 * 1024,
  };
  const identity = '-c user.email="rudra-ai@local" -c user.name="RudrAI"';

  await execAsync("git init", opts);
  await execAsync("git add -A", opts);
  await execAsync(`git ${identity} commit -m "Initial commit from RudrAI"`, opts);
  await execAsync("git branch -M main", opts);
  // Remove any prior origin (re-export), then add the token-authenticated one.
  await execAsync(`git remote remove origin`, opts).catch(() => {});
  await execAsync(`git remote add origin "${authRemote}"`, opts);
  await execAsync("git push -u origin main", opts);
  // Strip the token from the stored remote so it isn't left on disk.
  await execAsync(`git remote set-url origin "${cloneUrl}"`, opts).catch(
    () => {},
  );

  return { url: htmlUrl, owner, repo };
}

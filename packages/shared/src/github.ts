export interface GitHubRepoInfo {
  fullName: string;
  defaultBranch: string;
  private: boolean;
  externalId: string;
}

export interface GitHubFile {
  path: string;
  content: string;
  size: number;
}

export interface OpenPrInput {
  title: string;
  head: string;
  base: string;
  body?: string;
}

export interface OpenPrResult {
  number: number;
  url: string;
}

export interface CommentResult {
  id: number;
  url: string;
}

/** Narrow read interface used by Milestone 4b repository validation (getRepo only). */
export interface GitHubClient {
  getRepo(owner: string, repo: string, token: string): Promise<GitHubRepoInfo>;
}

/** Wide interface used by the Milestone 11 tools (read + PR/comment writes). */
export interface GitHubToolClient extends GitHubClient {
  getContent(owner: string, repo: string, path: string, ref: string | undefined, token: string): Promise<GitHubFile>;
  openPR(owner: string, repo: string, input: OpenPrInput, token: string): Promise<OpenPrResult>;
  comment(owner: string, repo: string, issueNumber: number, body: string, token: string): Promise<CommentResult>;
}

/** A single file to publish (binary-safe; content is the raw bytes). */
export interface PublishFile {
  path: string;
  content: Buffer;
}

export interface PublishInput {
  name: string;
  description?: string;
  private: boolean;
  files: PublishFile[];
  commitMessage: string;
}

export interface PublishResult {
  owner: string;
  repo: string;
  url: string;
  branch: string;
}

/**
 * Publishing surface (P3): create a fresh repo under the token owner's account and push a whole
 * project as a single commit via the Git Data API. Separate from the tool client so mock/test
 * clients aren't forced to implement it.
 */
export interface GitHubPublishClient {
  publishProject(input: PublishInput, token: string): Promise<PublishResult>;
}

/** Carries the upstream HTTP status so callers can map it to a canonical error. */
export class GitHubApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "GitHubApiError";
  }
}

/** Parse `owner/repo` from a GitHub URL (https or ssh); null if it isn't one. */
export function parseRepoUrl(url: string): { owner: string; repo: string } | null {
  const m = url.match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  if (!m || !m[1] || !m[2]) return null;
  return { owner: m[1], repo: m[2] };
}

interface GitHubRepoResponse {
  id: number;
  full_name: string;
  default_branch: string;
  private: boolean;
}

interface GitHubContentResponse {
  type: string;
  path: string;
  size: number;
  content?: string;
  encoding?: string;
}

/**
 * Real GitHub client (Milestone 4b + 11). Injected at build time so tests swap in a fake and never
 * touch the network. Uses an AbortController timeout; maps non-2xx / network / timeout to
 * GitHubApiError with a status the caller can translate.
 */
export class HttpGitHubClient implements GitHubToolClient, GitHubPublishClient {
  constructor(
    private readonly baseUrl = "https://api.github.com",
    private readonly timeoutMs = 8000,
  ) {}

  private async request(path: string, token: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/vnd.github+json",
          "user-agent": "rudra-ai",
          "x-github-api-version": "2022-11-28",
          ...(init.body ? { "content-type": "application/json" } : {}),
        },
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new GitHubApiError(408, "GitHub request timed out");
      }
      throw new GitHubApiError(0, "GitHub request failed");
    } finally {
      clearTimeout(timer);
    }
  }

  async getRepo(owner: string, repo: string, token: string): Promise<GitHubRepoInfo> {
    const res = await this.request(`/repos/${owner}/${repo}`, token);
    if (!res.ok) throw new GitHubApiError(res.status, `GitHub responded ${res.status}`);
    const body = (await res.json()) as GitHubRepoResponse;
    return {
      fullName: body.full_name,
      defaultBranch: body.default_branch,
      private: body.private,
      externalId: String(body.id),
    };
  }

  async getContent(
    owner: string,
    repo: string,
    path: string,
    ref: string | undefined,
    token: string,
  ): Promise<GitHubFile> {
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
    const res = await this.request(`/repos/${owner}/${repo}/contents/${path}${query}`, token);
    if (!res.ok) throw new GitHubApiError(res.status, `GitHub responded ${res.status}`);
    const body = (await res.json()) as GitHubContentResponse | GitHubContentResponse[];
    if (Array.isArray(body) || body.type !== "file" || body.content === undefined) {
      throw new GitHubApiError(422, "path is not a file");
    }
    const content = Buffer.from(body.content, (body.encoding as BufferEncoding) ?? "base64").toString(
      "utf8",
    );
    return { path: body.path, content, size: body.size };
  }

  async openPR(
    owner: string,
    repo: string,
    input: OpenPrInput,
    token: string,
  ): Promise<OpenPrResult> {
    const res = await this.request(`/repos/${owner}/${repo}/pulls`, token, {
      method: "POST",
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new GitHubApiError(res.status, `GitHub responded ${res.status}`);
    const body = (await res.json()) as { number: number; html_url: string };
    return { number: body.number, url: body.html_url };
  }

  async comment(
    owner: string,
    repo: string,
    issueNumber: number,
    body: string,
    token: string,
  ): Promise<CommentResult> {
    const res = await this.request(`/repos/${owner}/${repo}/issues/${issueNumber}/comments`, token, {
      method: "POST",
      body: JSON.stringify({ body }),
    });
    if (!res.ok) throw new GitHubApiError(res.status, `GitHub responded ${res.status}`);
    const payload = (await res.json()) as { id: number; html_url: string };
    return { id: payload.id, url: payload.html_url };
  }

  /** POST/GET/PATCH helper that parses JSON and maps non-2xx to GitHubApiError. */
  private async json<T>(path: string, token: string, init?: RequestInit): Promise<T> {
    const res = await this.request(path, token, init ?? {});
    if (!res.ok) {
      let detail = `GitHub responded ${res.status}`;
      try {
        const body = (await res.json()) as { message?: string };
        if (body?.message) detail = body.message;
      } catch {
        // non-JSON body; keep the status-based detail
      }
      throw new GitHubApiError(res.status, detail);
    }
    return (await res.json()) as T;
  }

  async publishProject(input: PublishInput, token: string): Promise<PublishResult> {
    // Create the repo with an initial commit so there's a base tree/ref to build the push onto.
    const repo = await this.json<{
      name: string;
      html_url: string;
      default_branch: string;
      owner: { login: string };
    }>("/user/repos", token, {
      method: "POST",
      body: JSON.stringify({
        name: input.name,
        description: input.description ?? "Generated by Rudra AI",
        private: input.private,
        auto_init: true,
      }),
    });

    const owner = repo.owner.login;
    const name = repo.name;
    const branch = repo.default_branch || "main";

    // The initial commit/ref can lag a moment after repo creation; poll briefly.
    const head = await this.headWithRetry(owner, name, branch, token);
    const baseCommit = await this.json<{ tree: { sha: string } }>(
      `/repos/${owner}/${name}/git/commits/${head}`,
      token,
    );

    const tree: { path: string; mode: "100644"; type: "blob"; sha: string }[] = [];
    for (const file of input.files) {
      const blob = await this.json<{ sha: string }>(`/repos/${owner}/${name}/git/blobs`, token, {
        method: "POST",
        body: JSON.stringify({ content: file.content.toString("base64"), encoding: "base64" }),
      });
      tree.push({ path: file.path, mode: "100644", type: "blob", sha: blob.sha });
    }

    const newTree = await this.json<{ sha: string }>(`/repos/${owner}/${name}/git/trees`, token, {
      method: "POST",
      body: JSON.stringify({ base_tree: baseCommit.tree.sha, tree }),
    });
    const commit = await this.json<{ sha: string }>(`/repos/${owner}/${name}/git/commits`, token, {
      method: "POST",
      body: JSON.stringify({ message: input.commitMessage, tree: newTree.sha, parents: [head] }),
    });
    await this.json(`/repos/${owner}/${name}/git/refs/heads/${branch}`, token, {
      method: "PATCH",
      body: JSON.stringify({ sha: commit.sha, force: true }),
    });

    return { owner, repo: name, url: repo.html_url, branch };
  }

  private async headWithRetry(
    owner: string,
    repo: string,
    branch: string,
    token: string,
  ): Promise<string> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const ref = await this.json<{ object: { sha: string } }>(
          `/repos/${owner}/${repo}/git/ref/heads/${branch}`,
          token,
        );
        return ref.object.sha;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    throw lastErr instanceof Error ? lastErr : new GitHubApiError(0, "could not resolve HEAD");
  }
}

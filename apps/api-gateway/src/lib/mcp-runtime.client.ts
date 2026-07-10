/**
 * Client for the mcp-runtime internal seam (Preview/Run stage). The gateway checks project
 * membership, then proxies here to start/stop/inspect a workspace preview server. Every call
 * carries `X-Internal-Token`; `fetch` is injectable so tests run without a live runtime.
 */

export type PreviewPhase = "installing" | "starting" | "running" | "failed";

export interface PreviewServiceInfo {
  name: string;
  url: string;
}

export interface PreviewInfo {
  projectId: string;
  runId: string;
  status: "running";
  phase: PreviewPhase;
  url: string;
  port: number | null;
  kind: "app" | "browser";
  fileCount: number;
  services: PreviewServiceInfo[];
  logs: string[];
  error: string | null;
  startedAt: string;
}

export type PreviewStatus = PreviewInfo | { status: "stopped" };

/** Result of loading a running preview in a headless browser (see mcp-runtime preview/verify). */
export interface RuntimeVerifyResult {
  ok: boolean;
  errors: string[];
  verified: boolean;
}

/** No workspace exists on disk for the run (it produced no files / predates run isolation). */
export interface PreviewNoWorkspace {
  status: "not_found";
}

export type StartPreviewResult = PreviewInfo | PreviewNoWorkspace | null;

export interface SeedWorkspaceResult {
  seeded: boolean;
  fileCount: number;
}

/** `ok` ⇒ zip bytes; `not_found` ⇒ no workspace; `null` ⇒ runtime unreachable. */
export type ArchiveResult = { status: "ok"; data: Buffer } | { status: "not_found" } | null;

export interface GitHubPushResult {
  owner: string;
  repo: string;
  url: string;
  branch: string;
}

export type PushOutcome =
  | { status: "ok"; result: GitHubPushResult }
  | { status: "no_integration" }
  | { status: "not_found" }
  | { status: "github_error"; message: string }
  | null;

export interface PushInput {
  name?: string;
  private?: boolean;
}

export interface McpRuntimeClient {
  /**
   * Seed a run's workspace with its stack skeleton before any role runs. `null` ⇒ runtime
   * unreachable (best-effort; the run still proceeds building from an empty workspace).
   */
  seedWorkspace(
    projectId: string,
    runId: string,
    stack?: string,
  ): Promise<SeedWorkspaceResult | null>;
  /**
   * Start (or fetch the already-running) preview for a run. `null` ⇒ runtime unreachable;
   * `{ error: "not_found" }` ⇒ the run has no workspace to serve.
   */
  startPreview(projectId: string, runId: string, stack?: string): Promise<StartPreviewResult>;
  /** Current preview state; null only if the runtime is unreachable (stopped is a normal value). */
  getPreview(projectId: string, runId: string): Promise<PreviewStatus | null>;
  /** Stop the preview; returns whether one was running, or null if the runtime is unreachable. */
  stopPreview(projectId: string, runId: string): Promise<{ stopped: boolean } | null>;
  /**
   * Load a running preview in a headless browser and report real runtime errors. `verified: false`
   * ⇒ couldn't check (no browser); `null` ⇒ runtime unreachable. Both are non-blocking.
   */
  verifyPreview(projectId: string, runId: string): Promise<RuntimeVerifyResult | null>;
  /** Download the run's generated source as a zip archive. */
  downloadArchive(projectId: string, runId: string): Promise<ArchiveResult>;
  /** Publish the run's generated project to a fresh GitHub repo. */
  pushToGitHub(projectId: string, runId: string, input: PushInput): Promise<PushOutcome>;
}

type FetchLike = typeof fetch;

export class HttpMcpRuntimeClient implements McpRuntimeClient {
  constructor(
    private readonly baseUrl: string,
    private readonly internalToken: string,
    private readonly timeoutMs = 10000,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/$/, "")}${path}`;
  }

  async seedWorkspace(
    projectId: string,
    runId: string,
    stack?: string,
  ): Promise<SeedWorkspaceResult | null> {
    return this.post<SeedWorkspaceResult>("/internal/workspace/seed", { projectId, runId, stack });
  }

  async startPreview(
    projectId: string,
    runId: string,
    stack?: string,
  ): Promise<StartPreviewResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(this.url("/internal/preview/start"), {
        method: "POST",
        headers: { "content-type": "application/json", "x-internal-token": this.internalToken },
        body: JSON.stringify({ projectId, runId, stack }),
        signal: controller.signal,
      });
      if (res.status === 404) return { status: "not_found" };
      if (!res.ok) return null;
      return (await res.json()) as PreviewInfo;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async getPreview(projectId: string, runId: string): Promise<PreviewStatus | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(
        this.url(
          `/internal/preview/${encodeURIComponent(projectId)}/${encodeURIComponent(runId)}`,
        ),
        { headers: { "x-internal-token": this.internalToken }, signal: controller.signal },
      );
      if (!res.ok) return null;
      return (await res.json()) as PreviewStatus;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async stopPreview(projectId: string, runId: string): Promise<{ stopped: boolean } | null> {
    return this.post<{ stopped: boolean }>("/internal/preview/stop", { projectId, runId });
  }

  async verifyPreview(projectId: string, runId: string): Promise<RuntimeVerifyResult | null> {
    // Headless-browser launch + navigation + settle can take a while; allow more than a control call.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 45000));
    try {
      const res = await this.fetchImpl(this.url("/internal/preview/verify"), {
        method: "POST",
        headers: { "content-type": "application/json", "x-internal-token": this.internalToken },
        body: JSON.stringify({ projectId, runId }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as RuntimeVerifyResult;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async downloadArchive(projectId: string, runId: string): Promise<ArchiveResult> {
    const controller = new AbortController();
    // Archiving reads the whole workspace; allow more time than a normal control-plane call.
    const timer = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 30000));
    try {
      const res = await this.fetchImpl(
        this.url(
          `/internal/workspace/${encodeURIComponent(projectId)}/${encodeURIComponent(runId)}/archive`,
        ),
        { headers: { "x-internal-token": this.internalToken }, signal: controller.signal },
      );
      if (res.status === 404) return { status: "not_found" };
      if (!res.ok) return null;
      return { status: "ok", data: Buffer.from(await res.arrayBuffer()) };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async pushToGitHub(projectId: string, runId: string, input: PushInput): Promise<PushOutcome> {
    const controller = new AbortController();
    // Creating a repo + pushing every file is a multi-request GitHub round-trip; give it room.
    const timer = setTimeout(() => controller.abort(), 120000);
    try {
      const res = await this.fetchImpl(this.url("/internal/github/push"), {
        method: "POST",
        headers: { "content-type": "application/json", "x-internal-token": this.internalToken },
        body: JSON.stringify({ projectId, runId, name: input.name, private: input.private }),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => null)) as
        | (GitHubPushResult & { error?: string; message?: string })
        | null;
      if (res.ok && body) return { status: "ok", result: body };
      if (res.status === 400 && body?.error === "no_github_integration") {
        return { status: "no_integration" };
      }
      if (res.status === 404) return { status: "not_found" };
      return { status: "github_error", message: body?.message ?? "GitHub push failed" };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async post<T>(path: string, body: unknown): Promise<T | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(this.url(path), {
        method: "POST",
        headers: { "content-type": "application/json", "x-internal-token": this.internalToken },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Client for the Python ai-engine internal seam (Milestone 5, Level 6 §6.1). Every call carries
 * `X-Internal-Token`. `fetch` is injectable so tests can run without a live service, and calls
 * use an AbortController timeout so a slow/absent ai-engine never hangs the gateway.
 */

export interface ModelsInfo {
  providers: string[];
  default: string;
}

/** Render outcome: ok with text, a validation failure (missing vars), or an unreachable/upstream error. */
export type RenderResult =
  | { ok: true; rendered: string }
  | { ok: false; kind: "invalid"; missing: string[] }
  | { ok: false; kind: "upstream" };

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CompletionResult {
  model: string;
  provider: string;
  content: string;
  finishReason: string;
  usage: { promptTokens: number; completionTokens: number };
}

export interface EmbedResult {
  model: string;
  provider: string;
  dim: number;
  vectors: number[][];
}

export interface GraphSyncResult {
  filesScanned: number;
  filesChanged: number;
  filesDeleted: number;
  functionsUpserted: number;
}

export interface PlanStepRef {
  roleType: string;
  title: string;
}

export interface AgentStepInput {
  roleType: string;
  model: string;
  requirement: string;
  title?: string;
  stack?: string;
  projectId?: string;
  runStepId?: string;
  roleFlow?: string[];
  plan?: PlanStepRef[];
  priorSteps?: { roleType: string; title: string; output: Record<string, unknown> }[];
  maxTokens?: number;
  /** Self-healing loop: "repair" runs the Fixer role with `errorLog` as the failure to fix. */
  task?: string;
  errorLog?: string;
}

export interface StackOption {
  id: string;
  label: string;
  category: string;
  preview: string;
}

export interface StackClassification {
  stack: string;
  rationale: string;
}

export interface AgentStepResult {
  roleType: string;
  output: Record<string, unknown>;
  reasoningSummary: string;
  promptKey: string;
  promptVersion: number;
  provider: string;
  model: string;
  usage: { promptTokens: number; completionTokens: number };
}

export interface GraphNodeRef {
  signatureId: string;
  name: string;
  path: string | null;
  visibility?: string;
}

export interface GraphSearchResult {
  results: { kind: string; id: string; name: string; path: string | null }[];
}

export interface GraphFunctionList {
  functions: GraphNodeRef[];
}

export interface GraphImpactResult {
  functions: (GraphNodeRef & { distance: number })[];
}

export interface GraphOverview {
  files: number;
  functions: number;
  calls: number;
  topFunctions: { signatureId: string; name: string; callers: number }[];
}

export interface JudgeCriterion {
  key: string;
  description?: string;
}

export interface JudgeInput {
  model: string;
  requirement: string;
  transcript: string;
  criteria: JudgeCriterion[];
  maxTokens?: number;
}

export interface JudgeScore {
  key: string;
  score: number | null;
  rationale: string;
}

export interface JudgeResult {
  scores: JudgeScore[];
  summary: string;
  promptKey: string;
  promptVersion: number;
  provider: string;
  model: string;
  usage: { promptTokens: number; completionTokens: number };
}

export interface AiEngineClient {
  /** Token-authenticated seam probe; returns the configured providers or null if unreachable. */
  models(): Promise<ModelsInfo | null>;
  /** Deterministic template render via ai-engine (Milestone 6). */
  renderPrompt(input: { content: string; variables: Record<string, string> }): Promise<RenderResult>;
  /** Run a model completion (Milestone 7 run executor); null if ai-engine is unreachable/errors. */
  complete(input: {
    model: string;
    messages: ChatMessage[];
    maxTokens?: number;
    temperature?: number;
  }): Promise<CompletionResult | null>;
  /** Embed texts (Milestone 8 memory); null if ai-engine is unreachable/errors. */
  embed(input: { model: string; texts: string[] }): Promise<EmbedResult | null>;
  /** Run one Engineering Role step (Milestone 14); null if ai-engine is unreachable/errors. */
  runStep(input: AgentStepInput): Promise<AgentStepResult | null>;
  /** Catalogue of target-stack presets for the run's stack selector; null if unreachable. */
  listStacks(): Promise<StackOption[] | null>;
  /** Propose the best target stack for a requirement (agent proposes → user approves); null if
   * ai-engine is unreachable/errors, so the caller falls back to the requested stack. */
  classifyStack(input: {
    requirement: string;
    model: string;
    stack?: string;
  }): Promise<StackClassification | null>;
  /** LLM-as-judge scoring of a run's work against a rubric (Milestone 25); null if unreachable. */
  judge(input: JudgeInput): Promise<JudgeResult | null>;
  /** Sync the code knowledge graph (Milestone 12); null if ai-engine is unreachable/errors. */
  syncGraph(input: {
    projectId: string;
    repositoryId: string;
    repositoryName?: string;
    defaultBranch?: string;
  }): Promise<GraphSyncResult | null>;
  /** Graph read traversals (Milestone 13); null if ai-engine is unreachable/errors. */
  graphSearch(projectId: string, q: string, limit: number): Promise<GraphSearchResult | null>;
  graphCallers(projectId: string, signatureId: string): Promise<GraphFunctionList | null>;
  graphCallees(projectId: string, signatureId: string): Promise<GraphFunctionList | null>;
  graphImpact(
    projectId: string,
    signatureId: string,
    depth: number,
  ): Promise<GraphImpactResult | null>;
  graphOverview(projectId: string): Promise<GraphOverview | null>;
}

type FetchLike = typeof fetch;

export class HttpAiEngineClient implements AiEngineClient {
  constructor(
    private readonly baseUrl: string,
    private readonly internalToken: string,
    private readonly timeoutMs = 3000,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  async models(): Promise<ModelsInfo | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, "")}/internal/models`, {
        headers: { "x-internal-token": this.internalToken },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as ModelsInfo;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async renderPrompt(input: {
    content: string;
    variables: Record<string, string>;
  }): Promise<RenderResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(
        `${this.baseUrl.replace(/\/$/, "")}/internal/prompts/render`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-internal-token": this.internalToken },
          body: JSON.stringify(input),
          signal: controller.signal,
        },
      );
      if (res.status === 200) {
        const body = (await res.json()) as { rendered: string };
        return { ok: true, rendered: body.rendered };
      }
      if (res.status === 422) {
        const body = (await res.json()) as { detail?: { missing?: string[] } };
        return { ok: false, kind: "invalid", missing: body.detail?.missing ?? [] };
      }
      return { ok: false, kind: "upstream" };
    } catch {
      return { ok: false, kind: "upstream" };
    } finally {
      clearTimeout(timer);
    }
  }

  async complete(input: {
    model: string;
    messages: ChatMessage[];
    maxTokens?: number;
    temperature?: number;
  }): Promise<CompletionResult | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(
        `${this.baseUrl.replace(/\/$/, "")}/internal/models/complete`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-internal-token": this.internalToken },
          body: JSON.stringify({
            model: input.model,
            messages: input.messages,
            max_tokens: input.maxTokens ?? 512,
            temperature: input.temperature ?? 0,
          }),
          signal: controller.signal,
        },
      );
      if (!res.ok) return null;
      const body = (await res.json()) as {
        model: string;
        provider: string;
        content: string;
        finish_reason: string;
        usage: { prompt_tokens: number; completion_tokens: number };
      };
      return {
        model: body.model,
        provider: body.provider,
        content: body.content,
        finishReason: body.finish_reason,
        usage: {
          promptTokens: body.usage.prompt_tokens,
          completionTokens: body.usage.completion_tokens,
        },
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async runStep(input: AgentStepInput): Promise<AgentStepResult | null> {
    const controller = new AbortController();
    // A tool-using role runs a multi-iteration tool loop (several model round-trips + tool calls),
    // plus provider retries/fallback — far longer than the 3s seam default. Give it a generous
    // floor so the gateway doesn't abort a real LLM step mid-flight (mirrors the judge seam).
    const timer = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 120000));
    try {
      const res = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, "")}/internal/agents/step`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-internal-token": this.internalToken },
        body: JSON.stringify({
          role_type: input.roleType,
          model: input.model,
          requirement: input.requirement,
          title: input.title ?? "",
          stack: input.stack ?? null,
          project_id: input.projectId ?? null,
          run_step_id: input.runStepId ?? null,
          role_flow: input.roleFlow ?? null,
          plan: (input.plan ?? []).map((p) => ({ role_type: p.roleType, title: p.title })),
          prior_steps: (input.priorSteps ?? []).map((p) => ({
            role_type: p.roleType,
            title: p.title,
            output: p.output,
          })),
          max_tokens: input.maxTokens ?? 1024,
          task: input.task ?? null,
          error_log: input.errorLog ?? null,
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const body = (await res.json()) as {
        role_type: string;
        output: Record<string, unknown>;
        reasoning_summary: string;
        prompt_key: string;
        prompt_version: number;
        provider: string;
        model: string;
        usage: { prompt_tokens: number; completion_tokens: number };
      };
      return {
        roleType: body.role_type,
        output: body.output,
        reasoningSummary: body.reasoning_summary,
        promptKey: body.prompt_key,
        promptVersion: body.prompt_version,
        provider: body.provider,
        model: body.model,
        usage: {
          promptTokens: body.usage.prompt_tokens,
          completionTokens: body.usage.completion_tokens,
        },
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async listStacks(): Promise<StackOption[] | null> {
    const body = await this.getJson<{ stacks: StackOption[] }>("/internal/stacks");
    return body?.stacks ?? null;
  }

  async classifyStack(input: {
    requirement: string;
    model: string;
    stack?: string;
  }): Promise<StackClassification | null> {
    const controller = new AbortController();
    // One short model round-trip; give it a modest floor above the 3s seam default so a cold
    // provider call doesn't get aborted, but far less than a full building step.
    const timer = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 30000));
    try {
      const res = await this.fetchImpl(
        `${this.baseUrl.replace(/\/$/, "")}/internal/agents/classify-stack`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-internal-token": this.internalToken },
          body: JSON.stringify({
            requirement: input.requirement,
            model: input.model,
            stack: input.stack ?? null,
          }),
          signal: controller.signal,
        },
      );
      if (!res.ok) return null;
      const body = (await res.json()) as { stack: string; rationale: string };
      return { stack: body.stack, rationale: body.rationale };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async judge(input: JudgeInput): Promise<JudgeResult | null> {
    const controller = new AbortController();
    // Judging reads a whole run transcript; give the model more room than a normal seam call.
    const timer = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 30000));
    try {
      const res = await this.fetchImpl(
        `${this.baseUrl.replace(/\/$/, "")}/internal/evaluations/judge`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-internal-token": this.internalToken },
          body: JSON.stringify({
            model: input.model,
            requirement: input.requirement,
            transcript: input.transcript,
            criteria: input.criteria.map((c) => ({ key: c.key, description: c.description ?? "" })),
            max_tokens: input.maxTokens ?? 1024,
          }),
          signal: controller.signal,
        },
      );
      if (!res.ok) return null;
      const body = (await res.json()) as {
        scores: { key: string; score: number | null; rationale: string }[];
        summary: string;
        prompt_key: string;
        prompt_version: number;
        provider: string;
        model: string;
        usage: { prompt_tokens: number; completion_tokens: number };
      };
      return {
        scores: body.scores.map((s) => ({ key: s.key, score: s.score, rationale: s.rationale })),
        summary: body.summary,
        promptKey: body.prompt_key,
        promptVersion: body.prompt_version,
        provider: body.provider,
        model: body.model,
        usage: {
          promptTokens: body.usage.prompt_tokens,
          completionTokens: body.usage.completion_tokens,
        },
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async embed(input: { model: string; texts: string[] }): Promise<EmbedResult | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, "")}/internal/embeddings`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-internal-token": this.internalToken },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as EmbedResult;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async syncGraph(input: {
    projectId: string;
    repositoryId: string;
    repositoryName?: string;
    defaultBranch?: string;
  }): Promise<GraphSyncResult | null> {
    const controller = new AbortController();
    // Parsing a tree can take longer than a normal seam call; give it room.
    const timer = setTimeout(() => controller.abort(), Math.max(this.timeoutMs, 60000));
    try {
      const res = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, "")}/internal/graph/sync`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-internal-token": this.internalToken },
        body: JSON.stringify({
          project_id: input.projectId,
          repository_id: input.repositoryId,
          repository_name: input.repositoryName ?? "",
          default_branch: input.defaultBranch ?? "main",
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const body = (await res.json()) as {
        files_scanned: number;
        files_changed: number;
        files_deleted: number;
        functions_upserted: number;
      };
      return {
        filesScanned: body.files_scanned,
        filesChanged: body.files_changed,
        filesDeleted: body.files_deleted,
        functionsUpserted: body.functions_upserted,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async getJson<T>(path: string): Promise<T | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, "")}${path}`, {
        headers: { "x-internal-token": this.internalToken },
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

  async graphSearch(projectId: string, q: string, limit: number): Promise<GraphSearchResult | null> {
    const qs = new URLSearchParams({ projectId, q, limit: String(limit) });
    return this.getJson<GraphSearchResult>(`/internal/graph/search?${qs.toString()}`);
  }

  async graphCallers(projectId: string, signatureId: string): Promise<GraphFunctionList | null> {
    const qs = new URLSearchParams({ projectId });
    return this.getJson<GraphFunctionList>(
      `/internal/graph/functions/${encodeURIComponent(signatureId)}/callers?${qs.toString()}`,
    );
  }

  async graphCallees(projectId: string, signatureId: string): Promise<GraphFunctionList | null> {
    const qs = new URLSearchParams({ projectId });
    return this.getJson<GraphFunctionList>(
      `/internal/graph/functions/${encodeURIComponent(signatureId)}/callees?${qs.toString()}`,
    );
  }

  async graphImpact(
    projectId: string,
    signatureId: string,
    depth: number,
  ): Promise<GraphImpactResult | null> {
    const qs = new URLSearchParams({ projectId, depth: String(depth) });
    return this.getJson<GraphImpactResult>(
      `/internal/graph/functions/${encodeURIComponent(signatureId)}/impact?${qs.toString()}`,
    );
  }

  async graphOverview(projectId: string): Promise<GraphOverview | null> {
    const qs = new URLSearchParams({ projectId });
    return this.getJson<GraphOverview>(`/internal/graph/overview?${qs.toString()}`);
  }
}

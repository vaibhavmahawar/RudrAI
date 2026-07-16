"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { signOut } from "next-auth/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ThemeToggle } from "../components/ThemeProvider";
import { WorkspacePanel } from "../components/WorkspacePanel";
import { McpSettings, type ProjectMcpSelection } from "../components/McpSettings";
import { ApiKeySettings, useApiKeys } from "../components/ApiKeySettings";
import { StatsWidget } from "../components/StatsWidget";
import { BrandMark } from "../components/BrandMark";
import { AgentWorking } from "../components/AgentWorking";

const MAX_AUTO_FIX = 2;
// How many automatic Builder fix passes the Reviewer may trigger before it
// stops and just shows the remaining issues (keeps token usage bounded).
const MAX_REVIEW_ROUNDS = 1;

type Scope = "fullstack" | "frontend" | "backend" | "mobile";

const SCOPES: { id: Scope; label: string }[] = [
  { id: "frontend", label: "Frontend" },
  { id: "backend", label: "Backend" },
  { id: "fullstack", label: "Full Stack" },
  { id: "mobile", label: "Mobile" },
];

type ProjectSummary = {
  id: string;
  name: string;
  scope: Scope;
  stack: string | null;
  workspaceId: string;
  updatedAt: string;
};

type ProposedPlan = {
  title?: string;
  summary?: string;
  steps: { title: string; detail?: string }[];
};

type ReviewIssue = {
  severity: "blocker" | "major" | "minor";
  title: string;
  detail: string;
  file?: string;
};

type Review = {
  verdict: "approved" | "changes_requested";
  summary: string;
  issues: ReviewIssue[];
};

type ReviewState = {
  loading: boolean;
  data: Review | null;
  error: boolean;
  fixing: boolean;
};

type ToolPart = {
  type: string;
  toolName?: string;
  state?: string;
  input?: Record<string, unknown>;
  output?: { ok?: boolean } & Record<string, unknown>;
};

// Per-run telemetry attached to each assistant message by the chat route.
type UsageMeta = {
  provider?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  costUsd?: number;
  durationMs?: number;
};

type ProviderOption = {
  id: string;
  label: string;
  hasServerKey: boolean;
  available: boolean;
};

function fmtTokens(n?: number): string {
  if (n == null) return "0";
  if (n < 1000) return String(n);
  return (n / 1000).toFixed(n < 10000 ? 1 : 0) + "k";
}

function fmtCost(usd?: number): string {
  if (!usd) return "$0";
  if (usd < 0.01) return "<$0.01";
  return "$" + usd.toFixed(usd < 1 ? 3 : 2);
}

function fmtDuration(ms?: number): string {
  if (!ms) return "";
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

function messageUsage(m: UIMessage): UsageMeta | null {
  const meta = (m as { metadata?: unknown }).metadata as UsageMeta | undefined;
  if (!meta || typeof meta !== "object") return null;
  const hasData =
    meta.inputTokens != null ||
    meta.outputTokens != null ||
    meta.durationMs != null;
  return hasData ? meta : null;
}

function UsageChip({ meta }: { meta: UsageMeta }) {
  const tokens = meta.totalTokens ?? (meta.inputTokens ?? 0) + (meta.outputTokens ?? 0);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[10px] text-on-surface-variant opacity-70">
      <span className="flex items-center gap-1" title="Model">
        <span className="material-symbols-outlined !text-[12px]">memory</span>
        {meta.model ?? meta.provider ?? "model"}
      </span>
      <span title="Input / output tokens">
        ↑{fmtTokens(meta.inputTokens)} ↓{fmtTokens(meta.outputTokens)}
        {tokens ? ` · ${fmtTokens(tokens)} tok` : ""}
      </span>
      {meta.costUsd != null && (
        <span title="Estimated cost">{fmtCost(meta.costUsd)}</span>
      )}
      {meta.durationMs != null && (
        <span title="Latency">{fmtDuration(meta.durationMs)}</span>
      )}
    </div>
  );
}

// The AI SDK surfaces a failed request as an Error whose message often embeds
// the server's JSON body. Pull out our human-readable { message } when present.
function extractServerMessage(raw?: string): string | null {
  if (!raw) return null;
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as { message?: string };
    return parsed?.message ?? null;
  } catch {
    return null;
  }
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function parseMcpConfig(raw?: string | null): ProjectMcpSelection | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function deriveName(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "Untitled Project";
  return clean.length > 40 ? clean.slice(0, 40) + "…" : clean;
}

// Whether the current project name is still an auto-generated placeholder (the
// default "Untitled Project" or the raw-prompt derivation), so it's safe to
// replace with a nicer planner-generated title. A manual rename is preserved.
function isAutoName(current: string, prompt: string): boolean {
  const c = current.trim();
  return c === "" || c === "Untitled Project" || c === deriveName(prompt);
}

// Greetings / small-talk / fillers that shouldn't trigger a build plan. The
// assistant should just respond conversationally and ask what to build.
const TRIVIAL_MESSAGE_RE =
  /^(hi+|hey+|hello+|yo+|sup|hola|namaste|thanks?|thank you|thx|ok(ay)?|k|cool|nice|great|test(ing)?|ping|hmm+|good\s+(morning|afternoon|evening|night)|how\s+are\s+you|how'?s\s+it\s+going|what'?s\s+up|who\s+are\s+you|what\s+can\s+you\s+do|help|\?+|\.+|!+)[\s!.?]*$/i;

function isTrivialMessage(text: string): boolean {
  return TRIVIAL_MESSAGE_RE.test(text.trim());
}

function isWriteFilePart(p: { type: string; toolName?: string; state?: string }) {
  const isWrite =
    p.type === "tool-writeFile" ||
    (p.type === "dynamic-tool" && p.toolName === "writeFile");
  return isWrite && p.state === "output-available";
}

function messageHasFiles(m: UIMessage): boolean {
  return m.role === "assistant" && m.parts.some((p) => isWriteFilePart(p as ToolPart));
}

type PlanStepState = {
  title: string;
  status: "pending" | "in_progress" | "done";
};

function partToolName(p: ToolPart): string | null {
  if (p.type === "dynamic-tool") return p.toolName ?? null;
  if (p.type.startsWith("tool-")) return p.type.replace(/^tool-/, "");
  return null;
}

// Reconstruct the live run state from an assistant message's tool parts: the
// createPlan call defines the steps, and each updateStep call advances one.
function extractPlan(m: UIMessage): PlanStepState[] | null {
  let steps: PlanStepState[] | null = null;
  for (const part of m.parts as ToolPart[]) {
    if (partToolName(part) === "createPlan") {
      const raw = part.input?.steps as { title?: string }[] | undefined;
      if (Array.isArray(raw) && raw.length) {
        steps = raw.map((s) => ({
          title: s?.title ?? "",
          status: "pending" as const,
        }));
      }
    }
  }
  if (!steps) return null;
  for (const part of m.parts as ToolPart[]) {
    if (partToolName(part) === "updateStep") {
      const idx = part.input?.index;
      const st = part.input?.status;
      if (
        typeof idx === "number" &&
        steps[idx] &&
        (st === "in_progress" || st === "done")
      ) {
        steps[idx].status = st;
      }
    }
  }
  return steps;
}

function PlanCard({ steps }: { steps: PlanStepState[] }) {
  const done = steps.filter((s) => s.status === "done").length;
  return (
    <div className="rounded-xl border border-outline-variant bg-surface-container-low p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2 text-label-sm font-semibold text-on-surface">
          <span className="material-symbols-outlined !text-[16px] text-primary">
            checklist
          </span>
          Plan
        </div>
        <span className="text-[10px] text-on-surface-variant">
          {done}/{steps.length}
        </span>
      </div>
      <ol className="space-y-1.5">
        {steps.map((s, i) => (
          <li key={i} className="flex items-center gap-2">
            <span
              className={`material-symbols-outlined !text-[16px] ${
                s.status === "done"
                  ? "text-primary"
                  : s.status === "in_progress"
                    ? "animate-spin text-secondary"
                    : "text-on-surface-variant opacity-40"
              }`}
            >
              {s.status === "done"
                ? "check_circle"
                : s.status === "in_progress"
                  ? "progress_activity"
                  : "radio_button_unchecked"}
            </span>
            <span
              className={`text-label-sm ${
                s.status === "done"
                  ? "text-on-surface-variant line-through opacity-70"
                  : "text-on-surface"
              }`}
            >
              {s.title}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

const SEVERITY_STYLE: Record<ReviewIssue["severity"], string> = {
  blocker: "border-error/40 bg-error/10 text-error",
  major: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400",
  minor: "border-outline-variant/60 bg-surface-container-low text-on-surface-variant",
};

function ReviewCard({ review, fixing }: { review: Review; fixing: boolean }) {
  const approved = review.verdict === "approved";
  return (
    <div
      className={`rounded-xl border p-3 ${
        approved
          ? "border-primary/40 bg-primary/5"
          : "border-outline-variant bg-surface-container-low"
      }`}
    >
      <div className="mb-2 flex items-center gap-2">
        <span
          className={`material-symbols-outlined !text-[18px] ${
            approved ? "text-primary" : "text-amber-500"
          }`}
        >
          {approved ? "verified" : "rate_review"}
        </span>
        <span className="text-label-sm font-semibold text-on-surface">
          Reviewer
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] ${
            approved
              ? "bg-primary/15 text-primary"
              : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
          }`}
        >
          {approved ? "Approved" : "Changes requested"}
        </span>
        {fixing && (
          <span className="ml-auto flex items-center gap-1 text-[10px] text-on-surface-variant">
            <span className="material-symbols-outlined animate-spin !text-[14px]">
              progress_activity
            </span>
            fixing…
          </span>
        )}
      </div>
      {review.summary && (
        <p className="mb-2 text-label-sm text-on-surface-variant">
          {review.summary}
        </p>
      )}
      {review.issues.length > 0 && (
        <ul className="space-y-1.5">
          {review.issues.map((issue, i) => (
            <li
              key={i}
              className={`rounded-lg border px-2.5 py-1.5 ${SEVERITY_STYLE[issue.severity]}`}
            >
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-bold uppercase tracking-wide opacity-80">
                  {issue.severity}
                </span>
                <span className="text-label-sm font-semibold text-on-surface">
                  {issue.title}
                </span>
                {issue.file && (
                  <span className="truncate font-code-base text-[10px] opacity-70">
                    {issue.file}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-on-surface-variant">
                {issue.detail}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ToolChip({ part }: { part: ToolPart }) {
  const name =
    part.type === "dynamic-tool"
      ? (part.toolName ?? "tool")
      : part.type.replace(/^tool-/, "");
  const summary = (() => {
    const i = part.input ?? {};
    if (typeof i.path === "string") return i.path;
    if (typeof i.command === "string") return i.command;
    if (typeof i.dir === "string") return i.dir;
    return "";
  })();
  const done = part.state === "output-available";
  const failed = part.state === "output-error" || part.output?.ok === false;
  const icon = failed ? "error" : done ? "check_circle" : "progress_activity";
  return (
    <div
      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 font-code-base text-code-base ${
        failed
          ? "border-error/40 bg-error/10 text-error"
          : "border-outline-variant/60 bg-surface-container-low text-on-surface-variant"
      }`}
    >
      <span
        className={`material-symbols-outlined !text-[14px] ${!done && !failed ? "animate-spin" : ""}`}
      >
        {icon}
      </span>
      <span className="font-semibold text-on-surface">{name}</span>
      {summary && <span className="truncate opacity-80">{summary}</span>}
    </div>
  );
}

export default function Workspace() {
  const { apiKeys } = useApiKeys();
  const [apiKeysOpen, setApiKeysOpen] = useState(false);
  const [demoInfo, setDemoInfo] = useState<{
    enabled: boolean;
    used: number;
    limit: number;
    remaining: number;
  } | null>(null);
  const [demoExhausted, setDemoExhausted] = useState(false);
  const [me, setMe] = useState<{ name?: string | null; email?: string | null }>(
    {},
  );
  const [authDisabled, setAuthDisabled] = useState(false);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState("Untitled Project");
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>("fullstack");

  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [input, setInput] = useState("");
  const [tab, setTab] = useState<"files" | "preview">("files");
  const [panelOpen, setPanelOpen] = useState(false);
  const [restartSignal, setRestartSignal] = useState(0);
  const [fixPending, setFixPending] = useState(false);
  const [autoFix, setAutoFix] = useState(true);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [panelWidth, setPanelWidth] = useState(520);
  const [isDesktop, setIsDesktop] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mcpConfig, setMcpConfig] = useState<ProjectMcpSelection | null>(null);
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [provider, setProvider] = useState<string>("");
  const [planFirst, setPlanFirst] = useState(true);
  const [reviewEnabled, setReviewEnabled] = useState(true);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [planFeedback, setPlanFeedback] = useState("");
  const [planning, setPlanning] = useState<{
    prompt: string;
    plan: ProposedPlan | null;
    loading: boolean;
    error?: boolean;
    errorMessage?: string;
  } | null>(null);

  const fixAttemptsRef = useRef(0);
  const reviewRoundRef = useRef(0);
  const lastRequestRef = useRef("");
  const attemptedRef = useRef<Set<string>>(new Set());
  const autoOpenedRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  // True only when the user taps the mic to stop, so we don't auto-restart then.
  const micStopRef = useRef(false);
  const resizingRef = useRef(false);
  // Holds the latest fetchDemo so useChat callbacks (defined earlier) can call it.
  const fetchDemoRef = useRef<(() => void) | null>(null);

  const { messages, sendMessage, setMessages, status, error } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    onFinish: ({ message }) => {
      fetchDemoRef.current?.();
      if (fixPending) {
        setFixPending(false);
        setPanelOpen(true);
        setTab("preview");
        setRestartSignal((n) => n + 1);
        return;
      }
      // Builder finished a pass that wrote files → hand off to the Reviewer.
      if (reviewEnabled && projectId && message && messageHasFiles(message)) {
        runReview(projectId, lastRequestRef.current);
      }
    },
    onError: (err) => {
      if (/demo_limit_reached|429/.test(err?.message ?? "")) {
        setDemoExhausted(true);
      }
      fetchDemoRef.current?.();
    },
  });

  const busy = status === "submitted" || status === "streaming";

  const loadProjects = useCallback(async () => {
    const res = await fetch("/api/projects");
    if (!res.ok) return [] as ProjectSummary[];
    const data = (await res.json()) as { projects: ProjectSummary[] };
    setProjects(data.projects);
    return data.projects;
  }, []);

  const fetchDemo = useCallback(async () => {
    try {
      const res = await fetch("/api/demo");
      if (!res.ok) return;
      const data = (await res.json()) as {
        enabled: boolean;
        used: number;
        limit: number;
        remaining: number;
      };
      setDemoInfo(data);
      if (data.enabled && data.remaining <= 0) setDemoExhausted(true);
    } catch {
      /* non-fatal */
    }
  }, []);

  useEffect(() => {
    fetchDemoRef.current = fetchDemo;
  }, [fetchDemo]);

  const openProject = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/projects/${id}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        project: {
          id: string;
          name: string;
          scope: Scope;
          mcpConfig?: string | null;
          workspaceId: string;
        };
        messages: { id: string; role: string; parts: unknown }[];
      };
      autoOpenedRef.current = false;
      fixAttemptsRef.current = 0;
      reviewRoundRef.current = 0;
      lastRequestRef.current = "";
      attemptedRef.current.clear();
      setReview(null);
      setRenaming(false);
      setSidebarOpen(false);
      setProjectId(data.project.id);
      setProjectName(data.project.name);
      setWorkspaceId(data.project.workspaceId);
      setScope(data.project.scope);
      setMcpConfig(parseMcpConfig(data.project.mcpConfig));
      setPlanning(null);
      setPlanFeedback("");
      setMessages(
        data.messages.map(
          (m) =>
            ({
              id: m.id,
              role: m.role,
              parts: Array.isArray(m.parts) ? m.parts : [],
            }) as UIMessage,
        ),
      );
      const hasFiles = data.messages.some(
        (m) =>
          m.role === "assistant" &&
          Array.isArray(m.parts) &&
          (m.parts as ToolPart[]).some((p) => isWriteFilePart(p)),
      );
      setPanelOpen(hasFiles);
    },
    [setMessages],
  );

  // Initial load: user + projects, auto-select most recent.
  useEffect(() => {
    (async () => {
      const meRes = await fetch("/api/me");
      if (meRes.ok) {
        const d = (await meRes.json()) as {
          user: { name?: string; email?: string };
          authDisabled?: boolean;
        };
        setMe(d.user);
        setAuthDisabled(!!d.authDisabled);
      }
      const list = await loadProjects();
      if (list.length > 0) openProject(list[0].id);
      fetchDemo();
    })();
  }, [loadProjects, openProject, fetchDemo]);

  // Load the available model providers and pick the initial selection (a saved
  // choice if still available, otherwise the server default).
  useEffect(() => {
    (async () => {
      const res = await fetch("/api/providers");
      if (!res.ok) return;
      const data = (await res.json()) as {
        providers: ProviderOption[];
        default: string;
      };
      setProviders(data.providers);
      const saved = localStorage.getItem("rudra.provider");
      const known = (id: string) => data.providers.some((p) => p.id === id);
      setProvider(saved && known(saved) ? saved : data.default);
    })();
  }, []);

  const changeProvider = useCallback((id: string) => {
    setProvider(id);
    localStorage.setItem("rudra.provider", id);
  }, []);

  // A provider is ready to use if it's local Ollama, has a server key, or the
  // user supplied their own key (BYOK) for it. Used to prompt for a key before
  // wasting a request that the server would reject.
  const providerReady = useCallback(
    (id: string) => {
      if (id === "ollama") return true;
      const opt = providers.find((p) => p.id === id);
      if (opt?.hasServerKey) return true;
      return !!apiKeys[id]?.trim();
    },
    [providers, apiKeys],
  );

  // True when the user is relying on the shared demo allowance (demo mode is on
  // and they haven't supplied their own key for the active provider).
  const usingDemo =
    !!demoInfo?.enabled && provider !== "ollama" && !apiKeys[provider]?.trim();

  // Running session totals across all assistant messages with usage metadata.
  const sessionUsage = useMemo(() => {
    let tokens = 0;
    let cost = 0;
    let runs = 0;
    for (const m of messages) {
      const u = messageUsage(m);
      if (!u) continue;
      runs += 1;
      tokens += u.totalTokens ?? (u.inputTokens ?? 0) + (u.outputTokens ?? 0);
      cost += u.costUsd ?? 0;
    }
    return { tokens, cost, runs };
  }, [messages]);

  // Track desktop breakpoint (md+) so the workspace panel is a resizable column
  // on desktop and a full-height drawer on mobile.
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    const saved = Number(localStorage.getItem("rudra.panelWidth"));
    if (saved >= 320) setPanelWidth(saved);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Drag-to-resize the workspace panel (desktop).
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!resizingRef.current) return;
      const max = Math.min(1000, window.innerWidth - 360);
      const w = Math.min(Math.max(window.innerWidth - e.clientX, 340), max);
      setPanelWidth(w);
    };
    const onUp = () => {
      if (!resizingRef.current) return;
      resizingRef.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      localStorage.setItem("rudra.panelWidth", String(panelWidth));
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [panelWidth]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    resizingRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  // Auto-open the workspace panel the first time files are written this session.
  useEffect(() => {
    if (autoOpenedRef.current) return;
    if (messages.some((m) => messageHasFiles(m))) {
      autoOpenedRef.current = true;
      setPanelOpen(true);
      setTab("files");
    }
  }, [messages]);

  async function createProject(name: string, sc: Scope): Promise<ProjectSummary | null> {
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, scope: sc }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { project: ProjectSummary };
    setProjects((prev) => [data.project, ...prev]);
    return data.project;
  }

  async function handleNewProject() {
    const p = await createProject("Untitled Project", scope);
    if (!p) return;
    autoOpenedRef.current = false;
    reviewRoundRef.current = 0;
    lastRequestRef.current = "";
    setReview(null);
    setRenaming(false);
    setSidebarOpen(false);
    setProjectId(p.id);
    setProjectName(p.name);
    setWorkspaceId(p.workspaceId);
    setScope(p.scope);
    setMcpConfig(null);
    setPlanning(null);
    setPlanFeedback("");
    setMessages([]);
    setPanelOpen(false);
    setExportMsg(null);
  }

  async function handleDeleteProject(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!window.confirm("Delete this project and its files?")) return;
    await fetch(`/api/projects/${id}`, { method: "DELETE" });
    const remaining = projects.filter((p) => p.id !== id);
    setProjects(remaining);
    if (projectId === id) {
      if (remaining.length > 0) openProject(remaining[0].id);
      else {
        setProjectId(null);
        setWorkspaceId(null);
        setMessages([]);
        setPanelOpen(false);
      }
    }
  }

  async function renameProject(next: string) {
    const name = next.trim().slice(0, 80);
    setRenaming(false);
    if (!projectId || !name || name === projectName) return;
    setProjectName(name);
    setProjects((prev) =>
      prev.map((p) => (p.id === projectId ? { ...p, name } : p)),
    );
    await fetch(`/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }).catch(() => {});
  }

  // Persist an auto-generated project name (from the planner) without touching
  // the inline-rename UI state. Used to name a project from its first prompt.
  async function applyProjectName(pid: string, name: string) {
    const clean = name.trim().slice(0, 80);
    if (!clean) return;
    setProjectName(clean);
    setProjects((prev) =>
      prev.map((p) => (p.id === pid ? { ...p, name: clean } : p)),
    );
    await fetch(`/api/projects/${pid}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: clean }),
    }).catch(() => {});
  }

  async function handleScopeChange(sc: Scope) {
    setScope(sc);
    if (projectId) {
      await fetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: sc }),
      });
      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? { ...p, scope: sc } : p)),
      );
    }
  }

  async function generatePlan(
    pid: string,
    prompt: string,
    sc: Scope,
    opts?: { previousPlan?: ProposedPlan; feedback?: string },
  ) {
    setPlanning({ prompt, plan: opts?.previousPlan ?? null, loading: true });
    try {
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: pid,
          prompt,
          scope: sc,
          previousPlan: opts?.previousPlan,
          feedback: opts?.feedback,
          provider,
          apiKeys,
        }),
      });
      if (!res.ok) {
        let errorMessage = "Couldn't generate a plan.";
        try {
          const j = (await res.json()) as { message?: string };
          if (j?.message) errorMessage = j.message;
        } catch {
          /* non-JSON error */
        }
        setPlanning({ prompt, plan: null, loading: false, error: true, errorMessage });
        return;
      }
      const data = (await res.json()) as { plan: ProposedPlan };
      setPlanning({ prompt, plan: data.plan, loading: false });
      // Auto-name the project from the plan's title on the initial plan of an
      // empty project, unless the user already gave it a custom name.
      const title = data.plan.title?.trim();
      const isInitialPlan = !opts?.previousPlan && messages.length === 0;
      if (title && isInitialPlan && isAutoName(projectName, prompt)) {
        applyProjectName(pid, title.slice(0, 80));
      }
    } catch {
      setPlanning({ prompt, plan: null, loading: false, error: true });
    }
  }

  function startBuild(pid: string, prompt: string, approvedPlan?: ProposedPlan) {
    fixAttemptsRef.current = 0;
    reviewRoundRef.current = 0;
    lastRequestRef.current = prompt;
    attemptedRef.current.clear();
    setReview(null);
    sendMessage(
      { text: prompt },
      {
        body: approvedPlan
          ? { projectId: pid, approvedPlan, provider, apiKeys }
          : { projectId: pid, provider, apiKeys },
      },
    );
  }

  // Reviewer role: inspect the built app; if it finds blocking/major issues,
  // trigger ONE Builder fix pass (which re-reviews on finish) then stop.
  async function runReview(pid: string, requestText: string) {
    setReview({ loading: true, data: null, error: false, fixing: false });
    try {
      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: pid, request: requestText, provider, apiKeys }),
      });
      if (!res.ok) {
        setReview({ loading: false, data: null, error: true, fixing: false });
        return;
      }
      const data = (await res.json()) as { review: Review };
      const rv = data.review;
      const shouldFix =
        rv.verdict === "changes_requested" &&
        rv.issues.some((i) => i.severity === "blocker" || i.severity === "major") &&
        reviewRoundRef.current < MAX_REVIEW_ROUNDS;
      setReview({ loading: false, data: rv, error: false, fixing: shouldFix });
      if (shouldFix) {
        reviewRoundRef.current += 1;
        const list = rv.issues
          .map((i) => `- [${i.severity}] ${i.title}: ${i.detail}${i.file ? ` (${i.file})` : ""}`)
          .join("\n");
        sendMessage(
          {
            text: `A code review found issues that must be fixed. Address each one, then call verifyApp to confirm the app runs.\n\n${list}`,
          },
          { body: { projectId: pid, provider, apiKeys, internal: true } },
        );
      }
    } catch {
      setReview({ loading: false, data: null, error: true, fixing: false });
    }
  }

  function requestPlanChanges() {
    const fb = planFeedback.trim();
    if (!planning?.plan || !fb || !projectId) return;
    setPlanFeedback("");
    generatePlan(projectId, planning.prompt, scope, {
      previousPlan: planning.plan,
      feedback: fb,
    });
  }

  function approvePlan() {
    if (!planning?.plan || !projectId) return;
    const { prompt, plan } = planning;
    setPlanning(null);
    startBuild(projectId, prompt, plan);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy || planning) return;

    // Pre-flight: make sure the selected provider has a usable key before we
    // create a project or spend a request. Otherwise prompt the user to add one.
    if (!providerReady(provider)) {
      setApiKeysOpen(true);
      return;
    }

    // If relying on the demo allowance (no own key) and it's exhausted, prompt
    // the user instead of spending a request.
    if (usingDemo && demoInfo && demoInfo.remaining <= 0) {
      setDemoExhausted(true);
      return;
    }

    setInput("");

    let pid = projectId;
    if (!pid) {
      const p = await createProject(deriveName(text), scope);
      if (!p) return;
      pid = p.id;
      setProjectId(p.id);
      setProjectName(p.name);
      setWorkspaceId(p.workspaceId);
    }

    // Plan-first only for the INITIAL build of a project (empty conversation)
    // and only for a real build request — greetings/small talk skip planning and
    // just go to the assistant, which will ask what to build.
    if (planFirst && messages.length === 0 && !isTrivialMessage(text)) {
      generatePlan(pid, text, scope);
      return;
    }
    startBuild(pid, text);
  }

  function handleRequestFix(details: string) {
    if (busy || fixPending || !projectId) return;
    setFixPending(true);
    sendMessage(
      {
        text: `The app failed to run in preview. Diagnose and fix the project so it starts cleanly, then run \`npm install\` to validate.\n\n${details}`,
      },
      { body: { projectId, provider, apiKeys, internal: true } },
    );
  }

  function handleErrorDetected(details: string, signature: string) {
    if (!autoFix || busy || fixPending) return;
    if (fixAttemptsRef.current >= MAX_AUTO_FIX) return;
    if (attemptedRef.current.has(signature)) return;
    attemptedRef.current.add(signature);
    fixAttemptsRef.current += 1;
    handleRequestFix(details);
  }

  async function handleExport() {
    if (!workspaceId) return;

    // 1) Check that GitHub is actually configured before doing anything.
    setExportMsg("Checking GitHub configuration…");
    let status: { configured?: boolean; account?: string } | null = null;
    try {
      const r = await fetch("/api/export/github");
      status = (await r.json()) as { configured?: boolean; account?: string };
    } catch {
      setExportMsg("Export failed: couldn't reach the server.");
      return;
    }
    if (!status?.configured) {
      setExportMsg(
        "GitHub isn't configured. Add a personal access token with 'repo' scope as GITHUB_TOKEN in rudra-ai/.env.local, then restart the server.",
      );
      return;
    }

    // 2) Make it explicit which account the repo will be pushed to.
    const account = status.account ? `@${status.account}` : "the configured account";
    const repoName = window.prompt(
      `New GitHub repository name (created under ${account}):`,
      "rudra-app",
    );
    if (!repoName) {
      setExportMsg(null);
      return;
    }
    if (
      !window.confirm(
        `Create the repository "${repoName}" and push this project to ${account}?`,
      )
    ) {
      setExportMsg(null);
      return;
    }

    setExportMsg("Exporting to GitHub…");
    try {
      const res = await fetch("/api/export/github", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId, repoName, private: true }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        url?: string;
        error?: string;
      };
      setExportMsg(
        data.ok ? `Pushed to ${data.url}` : `Export failed: ${data.error}`,
      );
    } catch {
      setExportMsg("Export failed: network error.");
    }
  }

  function openPanel(t: "files" | "preview") {
    setTab(t);
    setPanelOpen(true);
  }

  // Web Speech API dictation into the prompt box.
  function toggleMic() {
    if (listening) {
      micStopRef.current = true;
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setExportMsg("Voice input is not supported in this browser.");
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = false;
    // Keep listening across natural pauses instead of stopping after one phrase.
    rec.continuous = true;
    // Append only the newly finalized segments (in continuous mode the event
    // carries all results, so use resultIndex + isFinal to avoid duplicates).
    rec.onresult = (ev: SpeechResultLike) => {
      let finalText = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) finalText += r[0].transcript;
      }
      const clean = finalText.trim();
      if (clean) setInput((prev) => (prev ? prev + " " : "") + clean);
    };
    rec.onend = () => {
      // Browsers stop recognition after a silence window; resume automatically
      // until the user taps the mic to stop.
      if (micStopRef.current) {
        setListening(false);
        return;
      }
      try {
        rec.start();
      } catch {
        setListening(false);
      }
    };
    rec.onerror = (ev: { error?: string }) => {
      // Permission/hardware errors are fatal; transient ones (e.g. "no-speech")
      // just end the segment and are handled by the auto-restart in onend.
      if (
        ev.error === "not-allowed" ||
        ev.error === "service-not-allowed" ||
        ev.error === "audio-capture"
      ) {
        micStopRef.current = true;
        setListening(false);
      }
    };
    micStopRef.current = false;
    recognitionRef.current = rec;
    rec.start();
    setListening(true);
  }

  const scopeLabel = useMemo(
    () => SCOPES.find((s) => s.id === scope)?.label ?? "Full Stack",
    [scope],
  );

  const initials = (me.name ?? me.email ?? "U")
    .split(/[\s@.]+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background text-on-background">
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
        />
      )}

      {/* Left sidebar (static on desktop, drawer on mobile) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[260px] shrink-0 flex-col border-r border-outline-variant bg-surface-container-low py-gutter transition-transform lg:static lg:z-auto lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="mb-6 flex items-center gap-3 px-gutter">
          <Link href="/" title="RudrAI — home">
            <BrandMark className="h-8 w-8" />
          </Link>
          <div>
            <h1 className="text-headline-md-mobile font-medium tracking-tight text-primary">
              RudrAI
            </h1>
            <p className="text-label-sm text-on-surface-variant opacity-70">
              main-branch
            </p>
          </div>
        </div>

        <div className="px-3">
          <button
            onClick={handleNewProject}
            className="mb-4 flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-label-sm text-on-primary transition-transform active:scale-95"
          >
            <span className="material-symbols-outlined !text-[18px]">add</span>
            New Project
          </button>
        </div>

        <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3">
          <div>
            <p className="mb-2 px-3 text-label-sm uppercase tracking-widest text-on-surface-variant opacity-50">
              Projects
            </p>
            {projects.length === 0 && (
              <p className="px-3 text-[11px] text-on-surface-variant opacity-60">
                No projects yet. Create one to start building.
              </p>
            )}
            {projects.map((p) => (
              <div
                key={p.id}
                onClick={() => openProject(p.id)}
                className={`group flex cursor-pointer items-center justify-between rounded px-3 py-2 ${
                  p.id === projectId
                    ? "border-l-2 border-primary bg-surface-container-high"
                    : "hover:bg-surface-container-highest"
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-label-sm text-on-surface">
                    {p.name}
                  </p>
                  <p className="text-[10px] text-on-surface-variant">
                    {relativeTime(p.updatedAt)}
                    {p.stack ? ` • ${p.stack}` : ""}
                  </p>
                </div>
                <button
                  onClick={(e) => handleDeleteProject(p.id, e)}
                  title="Delete project"
                  className="ml-2 hidden rounded p-1 text-on-surface-variant hover:bg-surface-container-highest hover:text-error group-hover:block"
                >
                  <span className="material-symbols-outlined !text-[16px]">
                    delete
                  </span>
                </button>
              </div>
            ))}
          </div>
        </nav>

        <div className="mt-auto px-3 pt-2">
          <div className="flex items-center gap-2 rounded px-2 py-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-[10px] font-semibold text-on-surface">
              {initials || "U"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-label-sm text-on-surface">
                {me.name ?? "Account"}
              </p>
              <p className="truncate text-[10px] text-on-surface-variant">
                {me.email ?? ""}
              </p>
            </div>
            <ThemeToggle />
            {!authDisabled && (
              <button
                onClick={() => signOut({ callbackUrl: "/" })}
                title="Sign out"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-error"
              >
                <span className="material-symbols-outlined !text-[20px]">
                  logout
                </span>
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Center: chat */}
      <section className="relative flex min-w-0 flex-1 flex-col border-r border-outline-variant bg-background lg:min-w-[360px]">
        <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center justify-between border-b border-outline-variant px-4 glass-panel md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              title="Open menu"
              className="-ml-1 rounded-lg p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-highest lg:hidden"
            >
              <span className="material-symbols-outlined !text-[20px]">menu</span>
            </button>
            {renaming ? (
              <input
                autoFocus
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={() => renameProject(nameDraft)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") renameProject(nameDraft);
                  if (e.key === "Escape") setRenaming(false);
                }}
                maxLength={80}
                className="min-w-0 max-w-[260px] rounded-md border border-primary bg-surface-container-low px-2 py-0.5 text-body-base font-semibold text-on-surface outline-none"
              />
            ) : (
              <button
                type="button"
                disabled={!projectId}
                onClick={() => {
                  setNameDraft(projectName);
                  setRenaming(true);
                }}
                title={projectId ? "Rename project" : undefined}
                className="group flex min-w-0 items-center gap-1.5 disabled:cursor-default"
              >
                <span className="truncate text-body-base font-semibold text-on-surface">
                  {projectName}
                </span>
                {projectId && (
                  <span className="material-symbols-outlined !text-[14px] text-on-surface-variant opacity-0 transition-opacity group-hover:opacity-100">
                    edit
                  </span>
                )}
              </button>
            )}
            <span className="h-4 w-px shrink-0 bg-outline-variant" />
            <div className="flex shrink-0 rounded-lg bg-surface-container-low p-1">
              {SCOPES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleScopeChange(s.id)}
                  className={`rounded-md px-3 py-0.5 text-[11px] font-medium transition-colors ${
                    scope === s.id
                      ? "bg-surface-container-high text-primary shadow-sm"
                      : "text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-1">
            {usingDemo && demoInfo && (
              <button
                type="button"
                onClick={() => setApiKeysOpen(true)}
                title="Free demo prompts. Add your own API key for unlimited use."
                className={`mr-1 flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-medium transition-colors ${
                  demoInfo.remaining <= 0
                    ? "border-error/40 bg-error/10 text-error"
                    : demoInfo.remaining <= 1
                      ? "border-tertiary/40 bg-tertiary/10 text-tertiary"
                      : "border-outline-variant bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high"
                }`}
              >
                <span className="material-symbols-outlined !text-[13px]">
                  bolt
                </span>
                {demoInfo.remaining}/{demoInfo.limit} free
              </button>
            )}
            {sessionUsage.runs > 0 && (
              <div
                title={`Session: ${sessionUsage.tokens.toLocaleString()} tokens over ${sessionUsage.runs} run(s), est. ${fmtCost(sessionUsage.cost)}`}
                className="mr-1 hidden items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-low px-2 py-1 text-[10px] text-on-surface-variant sm:flex"
              >
                <span className="material-symbols-outlined !text-[13px] text-primary">
                  monitoring
                </span>
                {fmtTokens(sessionUsage.tokens)} tok
                <span className="opacity-50">·</span>
                {fmtCost(sessionUsage.cost)}
              </div>
            )}
            {providers.length > 0 && (
              <select
                value={provider}
                onChange={(e) => changeProvider(e.target.value)}
                title="Model provider"
                className="mr-1 rounded-lg border border-outline-variant bg-surface-container-low px-2 py-1 text-[11px] text-on-surface outline-none transition-colors hover:bg-surface-container-high focus:border-primary"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                    {providerReady(p.id) ? "" : " (needs key)"}
                  </option>
                ))}
              </select>
            )}
            <ThemeToggle className="lg:hidden" />
            <button
              onClick={() => setApiKeysOpen(true)}
              title="API Keys"
              className="rounded-lg p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-highest"
            >
              <span className="material-symbols-outlined !text-[20px]">
                vpn_key
              </span>
            </button>
            <button
              onClick={() => setSettingsOpen(true)}
              disabled={!projectId}
              title="MCP tools"
              className="rounded-lg p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-highest disabled:opacity-40"
            >
              <span className="material-symbols-outlined !text-[20px]">
                extension
              </span>
            </button>
            <button
              onClick={() => setPanelOpen((v) => !v)}
              title={panelOpen ? "Hide workspace" : "Show workspace"}
              className={`rounded-lg p-1.5 transition-colors hover:bg-surface-container-highest ${
                panelOpen ? "text-primary" : "text-on-surface-variant"
              }`}
            >
              <span className="material-symbols-outlined !text-[20px]">
                {panelOpen ? "right_panel_close" : "right_panel_open"}
              </span>
            </button>
          </div>
        </header>

        <div className="relative min-h-0 flex-1 space-y-8 overflow-y-auto p-6">
          {messages.length === 0 && (
            <div className="mx-auto mt-24 max-w-md text-center">
              <div
                aria-label="RudrAI"
                role="img"
                className="mx-auto mb-4 h-24 w-24 rounded-2xl bg-contain bg-center bg-no-repeat"
                style={{ backgroundImage: "url('/brand/agent.jpg')" }}
              />
              <p className="text-lg font-medium text-on-surface">
                What should we build today?
              </p>
              <p className="mt-1 text-sm text-on-surface-variant">
                Describe your {scopeLabel.toLowerCase()} idea and RudrAI plans,
                writes and runs it.
              </p>
              <StatsWidget className="mt-8" />
            </div>
          )}

          {messages.map((m) =>
            m.role === "user" ? (
              <div
                key={m.id}
                className="ml-auto flex max-w-[85%] flex-col items-end gap-2"
              >
                <div className="rounded-2xl rounded-tr-sm border border-outline-variant bg-surface-container-high p-4 text-body-base text-on-surface">
                  {m.parts.map((part, i) =>
                    part.type === "text" ? (
                      <span key={i} className="whitespace-pre-wrap">
                        {part.text}
                      </span>
                    ) : null,
                  )}
                </div>
              </div>
            ) : (
              <div
                key={m.id}
                className="flex max-w-[90%] flex-col items-start gap-3"
              >
                <div className="flex items-center gap-2">
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-secondary-container">
                    <span
                      className="material-symbols-outlined !text-[14px] text-on-secondary-container"
                      style={{ fontVariationSettings: "'FILL' 1" }}
                    >
                      auto_awesome
                    </span>
                  </div>
                  <span className="text-label-sm font-semibold text-secondary">
                    RudrAI
                  </span>
                </div>
                <div className="w-full space-y-3">
                  {(() => {
                    const plan = extractPlan(m);
                    return plan ? <PlanCard steps={plan} /> : null;
                  })()}
                  {m.parts.map((part, i) => {
                    if (part.type === "text") {
                      return (
                        <p
                          key={i}
                          className="whitespace-pre-wrap text-body-base leading-relaxed text-on-surface"
                        >
                          {part.text}
                        </p>
                      );
                    }
                    if (
                      part.type.startsWith("tool-") ||
                      part.type === "dynamic-tool"
                    ) {
                      const tn = partToolName(part as ToolPart);
                      // Plan tool calls are shown as the checklist above, not chips.
                      if (tn === "createPlan" || tn === "updateStep") return null;
                      return <ToolChip key={i} part={part as ToolPart} />;
                    }
                    return null;
                  })}
                  {messageHasFiles(m) && (
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={() => openPanel("files")}
                        className="flex items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-label-sm text-on-surface transition-colors hover:bg-surface-container-high"
                      >
                        <span className="material-symbols-outlined !text-[16px]">
                          code
                        </span>
                        View code
                      </button>
                      <button
                        onClick={() => openPanel("preview")}
                        className="flex items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-label-sm text-on-surface transition-colors hover:bg-surface-container-high"
                      >
                        <span className="material-symbols-outlined !text-[16px]">
                          visibility
                        </span>
                        Preview
                      </button>
                    </div>
                  )}
                  {(() => {
                    const u = messageUsage(m);
                    return u ? <UsageChip meta={u} /> : null;
                  })()}
                </div>
              </div>
            ),
          )}

          {planning && (
            <div className="space-y-3">
              <div className="ml-auto flex max-w-[85%] flex-col items-end gap-2">
                <div className="rounded-2xl rounded-tr-sm border border-outline-variant bg-surface-container-high p-4 text-body-base text-on-surface">
                  <span className="whitespace-pre-wrap">{planning.prompt}</span>
                </div>
              </div>

              <div className="rounded-2xl border border-primary/40 bg-surface-container-low p-4">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className="material-symbols-outlined !text-[18px] text-primary">
                    checklist
                  </span>
                  <span className="text-label-sm font-semibold text-on-surface">
                    Proposed plan
                  </span>
                  <span className="rounded-full bg-secondary-container px-2 py-0.5 text-[10px] text-on-secondary-container">
                    review before building
                  </span>
                </div>

                {planning.loading ? (
                  <div className="flex items-center gap-2 py-4 text-on-surface-variant">
                    <span className="material-symbols-outlined animate-spin !text-[18px]">
                      progress_activity
                    </span>
                    <span className="text-label-sm">Drafting a plan…</span>
                  </div>
                ) : planning.error || !planning.plan ? (
                  <div className="space-y-3">
                    <p className="text-label-sm text-error">
                      {planning.errorMessage ?? "Couldn't generate a plan."}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() =>
                          projectId &&
                          generatePlan(projectId, planning.prompt, scope)
                        }
                        className="rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-label-sm text-on-surface hover:bg-surface-container-high"
                      >
                        Retry
                      </button>
                      <button
                        onClick={() => {
                          const p = planning.prompt;
                          setPlanning(null);
                          if (projectId) startBuild(projectId, p);
                        }}
                        className="rounded-lg bg-primary px-3 py-1.5 text-label-sm font-semibold text-on-primary"
                      >
                        Build without plan
                      </button>
                      <button
                        onClick={() => setPlanning(null)}
                        className="rounded-lg px-3 py-1.5 text-label-sm text-on-surface-variant hover:bg-surface-container-high"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {planning.plan.summary && (
                      <p className="mb-3 text-body-base text-on-surface-variant">
                        {planning.plan.summary}
                      </p>
                    )}
                    <ol className="mb-4 space-y-2.5">
                      {planning.plan.steps.map((s, i) => (
                        <li key={i} className="flex gap-3">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-[10px] font-semibold text-on-surface">
                            {i + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-label-sm font-medium text-on-surface">
                              {s.title}
                            </p>
                            {s.detail && (
                              <p className="text-[11px] text-on-surface-variant">
                                {s.detail}
                              </p>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>

                    <div className="rounded-xl border border-outline-variant bg-surface-container p-2">
                      <textarea
                        value={planFeedback}
                        onChange={(e) => setPlanFeedback(e.target.value)}
                        rows={2}
                        placeholder="Suggest changes to the plan (optional)…"
                        className="w-full resize-none bg-transparent p-2 text-body-base text-on-surface outline-none placeholder:text-on-surface-variant/60"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1">
                        <button
                          onClick={requestPlanChanges}
                          disabled={!planFeedback.trim()}
                          className="flex items-center gap-1.5 rounded-lg border border-outline-variant px-3 py-1.5 text-label-sm text-on-surface transition-colors hover:bg-surface-container-high disabled:opacity-40"
                        >
                          <span className="material-symbols-outlined !text-[16px]">
                            edit
                          </span>
                          Request changes
                        </button>
                        <div className="flex gap-2">
                          <button
                            onClick={() => setPlanning(null)}
                            className="rounded-lg px-3 py-1.5 text-label-sm text-on-surface-variant hover:bg-surface-container-high"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={approvePlan}
                            className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-label-sm font-semibold text-on-primary transition-transform active:scale-95"
                          >
                            <span className="material-symbols-outlined !text-[16px]">
                              rocket_launch
                            </span>
                            Approve &amp; Build
                          </button>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {review && (
            <div className="flex max-w-[90%] flex-col items-start gap-3">
              <div className="flex items-center gap-2">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-secondary-container">
                  <span className="material-symbols-outlined !text-[14px] text-on-secondary-container">
                    rate_review
                  </span>
                </div>
                <span className="text-label-sm font-semibold text-secondary">
                  Reviewer
                </span>
              </div>
              <div className="w-full">
                {review.loading ? (
                  <div className="flex items-center gap-2 rounded-xl border border-outline-variant/40 bg-surface-container-low p-3 text-on-surface-variant">
                    <span className="material-symbols-outlined animate-spin !text-[16px]">
                      progress_activity
                    </span>
                    <span className="text-label-sm">Reviewing the build…</span>
                  </div>
                ) : review.error ? (
                  <div className="rounded-xl border border-outline-variant/40 bg-surface-container-low p-3 text-label-sm text-on-surface-variant">
                    Couldn&apos;t complete the review.
                  </div>
                ) : review.data ? (
                  <ReviewCard review={review.data} fixing={review.fixing && busy} />
                ) : null}
              </div>
            </div>
          )}

          {status === "error" && (
            <div className="rounded-xl border border-error/40 bg-error/10 p-3 text-error">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined !text-[18px]">
                  error
                </span>
                <span className="text-label-sm font-semibold">
                  The request failed
                </span>
              </div>
              <p className="mt-1 break-words text-[12px] opacity-90">
                {extractServerMessage(error?.message) ??
                  (/rate_limit|Request too large|quota|RESOURCE_EXHAUSTED|exceeded your current quota/i.test(
                    error?.message ?? "",
                  )
                    ? "Model rate/quota limit hit on the free tier. Wait a minute and retry, keep requests small, turn off unused MCP servers in the ⧉ settings, or upgrade your API tier."
                    : (error?.message ?? "Something went wrong. Please try again."))}
              </p>
            </div>
          )}

          {(busy || planning) && (
            <AgentWorking
              label={
                planning
                  ? "RudrAI is planning…"
                  : status === "streaming"
                    ? "RudrAI is writing code…"
                    : "RudrAI is thinking…"
              }
            />
          )}
        </div>

        {/* Input */}
        <div className="p-6 pt-0 glass-panel">
          <form
            onSubmit={handleSend}
            className="relative mx-auto max-w-3xl rounded-2xl border border-outline-variant bg-surface-container-low p-2 shadow-xl transition-colors focus-within:border-primary-container"
          >
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) handleSend(e);
              }}
              rows={1}
              placeholder="Ask RudrAI to build something…"
              className="max-h-48 min-h-[48px] w-full resize-none border-none bg-transparent p-3 text-body-base text-on-surface outline-none placeholder:text-on-surface-variant/60"
            />
            <div className="flex items-center justify-between px-2 pb-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={toggleMic}
                  title="Voice input"
                  className={`rounded-lg p-2 transition-colors hover:bg-surface-container-high ${
                    listening
                      ? "animate-pulse bg-error/10 text-error"
                      : "text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  <span className="material-symbols-outlined !text-[20px]">
                    {listening ? "mic" : "mic_none"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPlanFirst((v) => !v)}
                  title={
                    planFirst
                      ? "Plan is reviewed before building"
                      : "Build immediately without a plan"
                  }
                  className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
                    planFirst
                      ? "bg-primary/10 text-primary"
                      : "text-on-surface-variant hover:bg-surface-container-high"
                  }`}
                >
                  <span className="material-symbols-outlined !text-[16px]">
                    {planFirst ? "checklist" : "bolt"}
                  </span>
                  {planFirst ? "Plan first" : "Direct build"}
                </button>
                <button
                  type="button"
                  onClick={() => setReviewEnabled((v) => !v)}
                  title={
                    reviewEnabled
                      ? "A reviewer checks the build and auto-fixes blocking issues"
                      : "Reviewer is off (saves tokens)"
                  }
                  className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors ${
                    reviewEnabled
                      ? "bg-primary/10 text-primary"
                      : "text-on-surface-variant hover:bg-surface-container-high"
                  }`}
                >
                  <span className="material-symbols-outlined !text-[16px]">
                    rate_review
                  </span>
                  Review
                </button>
              </div>
              <button
                type="submit"
                disabled={busy || !input.trim() || !!planning}
                className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-label-sm font-semibold text-on-primary shadow-lg transition-transform active:scale-95 disabled:opacity-40"
              >
                Send
                <span className="material-symbols-outlined !text-[18px]">
                  send
                </span>
              </button>
            </div>
          </form>
          <p className="mt-3 text-center text-[10px] text-on-surface-variant opacity-40">
            Press Enter to send, Shift + Enter for new line
          </p>
        </div>
      </section>

      {/* Right: workspace panel (collapsible, resizable on desktop, drawer on mobile) */}
      {panelOpen && workspaceId && (
        <>
          <div
            onClick={() => setPanelOpen(false)}
            className="fixed inset-0 z-30 bg-black/40 md:hidden"
          />
          <div
            className="fixed inset-y-0 right-0 z-40 flex w-[92%] max-w-[560px] md:static md:z-auto md:w-auto md:max-w-none md:shrink-0"
            style={isDesktop ? { width: panelWidth } : undefined}
          >
            {/* Resize handle (desktop only) */}
            <div
              onMouseDown={startResize}
              title="Drag to resize"
              className="hidden w-1.5 shrink-0 cursor-col-resize bg-outline-variant/30 transition-colors hover:bg-primary/60 active:bg-primary md:block"
            />
            <WorkspacePanel
              key={workspaceId}
              workspaceId={workspaceId}
              isMobile={scope === "mobile"}
              busy={busy}
              tab={tab}
              onTabChange={setTab}
              onClose={() => setPanelOpen(false)}
              onRequestFix={handleRequestFix}
              onErrorDetected={handleErrorDetected}
              restartSignal={restartSignal}
              autoFix={autoFix}
              onAutoFixChange={setAutoFix}
              onExport={handleExport}
              exportMsg={exportMsg}
            />
          </div>
        </>
      )}

      {settingsOpen && projectId && (
        <McpSettings
          projectId={projectId}
          initialConfig={mcpConfig}
          onClose={() => setSettingsOpen(false)}
          onSaved={(cfg) => setMcpConfig(cfg)}
        />
      )}

      {apiKeysOpen && (
        <ApiKeySettings onClose={() => setApiKeysOpen(false)} />
      )}

      {demoExhausted && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setDemoExhausted(false)}
          />
          <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-low shadow-2xl">
            <div className="flex flex-col items-center gap-3 border-b border-outline-variant px-6 py-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-tertiary/15 text-tertiary">
                <span className="material-symbols-outlined !text-[26px]">
                  bolt
                </span>
              </div>
              <h2 className="text-lg font-semibold text-on-surface">
                You&apos;ve used your free demo prompts
              </h2>
              <p className="text-sm text-on-surface-variant">
                The demo includes {demoInfo?.limit ?? 5} free builds on our
                shared key. To keep building, choose one of these:
              </p>
            </div>
            <div className="space-y-2 p-4">
              <button
                onClick={() => {
                  setDemoExhausted(false);
                  setApiKeysOpen(true);
                }}
                className="flex w-full items-center gap-3 rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 text-left transition-colors hover:bg-primary/15"
              >
                <span className="material-symbols-outlined !text-[20px] text-primary">
                  vpn_key
                </span>
                <div>
                  <p className="text-label-sm font-semibold text-on-surface">
                    Add your own API key
                  </p>
                  <p className="text-[11px] text-on-surface-variant">
                    Unlimited use — stored locally, never on our servers.
                  </p>
                </div>
              </button>
              <a
                href="https://github.com/NabilZaman/rudra-ai#quick-start"
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center gap-3 rounded-xl border border-outline-variant bg-surface-container px-4 py-3 text-left transition-colors hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined !text-[20px] text-secondary">
                  terminal
                </span>
                <div>
                  <p className="text-label-sm font-semibold text-on-surface">
                    Run RudrAI on your machine
                  </p>
                  <p className="text-[11px] text-on-surface-variant">
                    Clone, <code>npm install</code>, and build without limits.
                  </p>
                </div>
              </a>
              <a
                href="https://github.com/NabilZaman/rudra-ai"
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center gap-3 rounded-xl border border-outline-variant bg-surface-container px-4 py-3 text-left transition-colors hover:bg-surface-container-high"
              >
                <span className="material-symbols-outlined !text-[20px] text-tertiary">
                  favorite
                </span>
                <div>
                  <p className="text-label-sm font-semibold text-on-surface">
                    Contribute to the project
                  </p>
                  <p className="text-[11px] text-on-surface-variant">
                    Star the repo, open issues, or send a PR.
                  </p>
                </div>
              </a>
            </div>
            <div className="flex justify-end border-t border-outline-variant px-4 py-3">
              <button
                onClick={() => setDemoExhausted(false)}
                className="rounded-lg px-4 py-1.5 text-label-sm text-on-surface-variant hover:bg-surface-container-high"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

type SpeechResultLike = {
  resultIndex: number;
  results: {
    [index: number]: { isFinal: boolean; [index: number]: { transcript: string } };
    length: number;
  };
};
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: (ev: SpeechResultLike) => void;
  onend: () => void;
  onerror: (ev: { error?: string }) => void;
};

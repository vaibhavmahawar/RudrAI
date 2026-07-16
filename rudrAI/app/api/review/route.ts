import { generateObject } from "ai";
import { z } from "zod";
import { codingModel, resolveProvider, type ApiKeys } from "@/lib/llm";
import { getOwnedProject } from "@/lib/authz";
import { checkDemoLimit } from "@/lib/demo";
import { listWorkspaceFiles, readWorkspaceFile } from "@/lib/workspace";
import { snapshot } from "@/lib/preview";

export const maxDuration = 120;

// Reviewer role: a distinct agent that inspects the built app against the
// request/plan and returns a structured verdict. Kept as a single bounded
// generateObject call (predictable token cost) rather than a tool-loop.

const reviewSchema = z.object({
  verdict: z
    .enum(["approved", "changes_requested"])
    .describe("approved = ready to ship; changes_requested = has issues to fix"),
  summary: z
    .string()
    .describe("One or two sentences on the overall quality and what to fix."),
  issues: z
    .array(
      z.object({
        severity: z
          .enum(["blocker", "major", "minor"])
          .describe(
            "blocker = app broken/won't work; major = important gap or bug; minor = polish",
          ),
        title: z.string().describe("Short imperative fix title"),
        detail: z.string().describe("Concrete explanation of the problem"),
        file: z.string().optional().describe("Relevant file path, if known"),
      }),
    )
    .max(12)
    .describe("Concrete, actionable issues. Empty when approved."),
});

// Files worth reviewing (source/config). Everything else (assets, lockfiles,
// binaries) is skipped to keep the snapshot small.
const REVIEWABLE = /\.(m?[jt]sx?|css|html|json|md)$/i;
const SKIP_FILES = /(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/i;
const TOTAL_BUDGET = 14_000;
const PER_FILE = 3_000;

async function buildSnapshot(workspaceId: string): Promise<string> {
  const all = await listWorkspaceFiles(workspaceId);
  const files = all.filter(
    (f) => !f.endsWith("/") && REVIEWABLE.test(f) && !SKIP_FILES.test(f),
  );
  // Prioritize entry/config files so they're never crowded out of the budget.
  const priority = (f: string) =>
    /package\.json$/i.test(f)
      ? 0
      : /(next\.config|vite\.config|server\.[jt]s|app\/(layout|page)|src\/(main|App))/i.test(
            f,
          )
        ? 1
        : 2;
  files.sort((a, b) => priority(a) - priority(b) || a.localeCompare(b));

  const parts: string[] = [];
  let used = 0;
  for (const f of files) {
    if (used >= TOTAL_BUDGET) {
      parts.push(`\n… (${files.length - parts.length} more files omitted)`);
      break;
    }
    const content = await readWorkspaceFile(workspaceId, f);
    if (content == null) continue;
    const slice =
      content.length > PER_FILE
        ? content.slice(0, PER_FILE) + "\n… (truncated)"
        : content;
    const block = `\n=== ${f} ===\n${slice}`;
    parts.push(block);
    used += block.length;
  }
  return parts.join("\n");
}

export async function POST(req: Request) {
  const { projectId, request, plan, provider, apiKeys } = (await req.json()) as {
    projectId?: string;
    request?: string;
    plan?: unknown;
    provider?: string;
    apiKeys?: ApiKeys;
  };

  if (!projectId) return new Response("Missing projectId", { status: 400 });
  const project = await getOwnedProject(projectId);
  if (!project) return new Response("Forbidden", { status: 403 });

  const demoCheck = checkDemoLimit(req, resolveProvider(provider), apiKeys, {
    meter: false,
  });
  if (demoCheck) return demoCheck;

  const code = await buildSnapshot(project.workspaceId);
  if (!code.trim()) {
    return Response.json({
      review: {
        verdict: "changes_requested",
        summary: "No project files were found to review — nothing was built.",
        issues: [
          {
            severity: "blocker",
            title: "Build produced no files",
            detail:
              "The workspace is empty. The builder must create the project files.",
          },
        ],
      },
    });
  }

  // Include the latest run status so the reviewer knows if it currently builds.
  const preview = snapshot(project.workspaceId);
  const runStatus =
    preview.status === "running"
      ? preview.runtimeError
        ? `Dev server is up but reported: ${preview.runtimeError}`
        : "Dev server is up with no reported errors."
      : preview.status === "error"
        ? `Dev server failed: ${preview.error ?? "unknown error"}`
        : "Dev server status unknown (not started this session).";

  const instructions = [
    "You are RudrAI's senior code reviewer. Review the generated project below against the user's request and judge whether it is genuinely complete and working.",
    "Be concrete and strict but fair. Focus on things that make the app not work or miss the request:",
    "- Missing/dangling imports or files, syntax errors, wrong module system.",
    "- Requested features that are absent, stubbed, or non-functional.",
    "- Broken wiring (UI not calling the API, hardcoded ports/hosts, client/server component mistakes).",
    "- Placeholder/TODO content instead of real implementation.",
    "Do NOT invent problems. If the app satisfies the request and looks runnable, return verdict 'approved' with an empty issues list.",
    "Prefer a few high-signal issues over many nitpicks. Only use 'minor' for genuine polish.",
    `User request: "${request ?? "(not provided — infer from the code)"}"`,
    plan ? `Approved plan: ${JSON.stringify(plan).slice(0, 2000)}` : "",
    `Run status: ${runStatus}`,
    "\nProject files:\n" + code,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const { object } = await generateObject({
      model: codingModel(provider, apiKeys),
      schema: reviewSchema,
      prompt: instructions,
    });
    return Response.json({ review: object });
  } catch (e) {
    console.error("[review] generate error:", e);
    return new Response(
      JSON.stringify({
        error: e instanceof Error ? e.message : "Review failed",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
}

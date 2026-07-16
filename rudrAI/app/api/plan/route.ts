import { generateObject } from "ai";
import { z } from "zod";
import { planningModel, resolveProvider, type ApiKeys } from "@/lib/llm";
import { getOwnedProject, currentUserId } from "@/lib/authz";
import { checkDemoLimit } from "@/lib/demo";
import { validatePrompt } from "@/lib/guard";

export const maxDuration = 120;

type Scope = "fullstack" | "frontend" | "backend" | "mobile";

const SCOPE_HINT: Record<Scope, string> = {
  frontend: "a single Vite + React (JavaScript) front-end app, no backend",
  backend: "a single Express (ESM) JSON API, no frontend build",
  fullstack:
    "one Next.js (App Router, JavaScript) app serving both UI and API on a single port",
  mobile:
    "one cross-platform mobile app with Expo (React Native) that also runs in the browser via Expo Web (previewable in an iframe)",
};

const planSchema = z.object({
  title: z
    .string()
    .describe(
      "A short, human-friendly project name of 2-4 words in Title Case (e.g. 'Todo App', 'Weather Dashboard', 'Water Tracker'). No punctuation, no quotes.",
    ),
  summary: z
    .string()
    .describe("One or two sentences describing what will be built."),
  steps: z
    .array(
      z.object({
        title: z.string().describe("Short imperative step title"),
        detail: z
          .string()
          .describe("One concise sentence on what this step does"),
      }),
    )
    .min(2)
    .max(8)
    .describe("Ordered, concrete build steps"),
});

export async function POST(req: Request) {
  const { projectId, prompt, scope, previousPlan, feedback, provider, apiKeys } =
    (await req.json()) as {
      projectId?: string;
      prompt?: string;
      scope?: Scope;
      previousPlan?: unknown;
      feedback?: string;
      provider?: string;
      apiKeys?: ApiKeys;
    };

  if (!projectId || !prompt) return new Response("Bad request", { status: 400 });
  const project = await getOwnedProject(projectId);
  if (!project) return new Response("Forbidden", { status: 403 });

  const guard = validatePrompt(prompt);
  if (!guard.ok) {
    return new Response(
      JSON.stringify({ error: "blocked", message: guard.reason }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const userId = await currentUserId();
  const demoCheck = checkDemoLimit(req, resolveProvider(provider), apiKeys, {
    meter: false,
    userId,
  });
  if (demoCheck) return demoCheck;

  const activeScope: Scope = (
    ["fullstack", "frontend", "backend", "mobile"] as Scope[]
  ).includes(scope as Scope)
    ? (scope as Scope)
    : "fullstack";

  const instructions = [
    "You are RudrAI's planner. Produce a short, concrete build plan the user can review BEFORE any code is written.",
    `Target: ${SCOPE_HINT[activeScope]}.`,
    "Keep it to 2-8 high-level steps a developer would actually take (scaffold, core features, wiring, README). Do NOT write code — just plan. Be specific to the request, not generic.",
    `User request: "${prompt}"`,
  ];

  if (feedback && previousPlan) {
    instructions.push(
      "The user reviewed the previous plan and requested changes. Revise the plan accordingly, keeping what still applies.",
      `Previous plan: ${JSON.stringify(previousPlan).slice(0, 4000)}`,
      `Requested changes: "${feedback}"`,
    );
  }

  try {
    const { object } = await generateObject({
      model: planningModel(provider, apiKeys),
      schema: planSchema,
      prompt: instructions.join("\n"),
    });
    return Response.json({ plan: object });
  } catch (e) {
    console.error("[plan] generate error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Plan failed" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
}

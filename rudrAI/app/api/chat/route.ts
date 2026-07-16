import {
  streamText,
  generateObject,
  convertToModelMessages,
  stepCountIs,
  jsonSchema,
  NoSuchToolError,
  type UIMessage,
  type ToolCallRepairFunction,
  type ToolSet,
} from "ai";
import {
  codingModel,
  codingModelId,
  estimateCostUsd,
  resolveProvider,
  type ApiKeys,
} from "@/lib/llm";
import { createTools } from "@/lib/tools";
import { getMcpTools, type ProjectMcpSelection } from "@/lib/mcp";
import { getOwnedProject, currentUserId } from "@/lib/authz";
import { checkDemoLimit } from "@/lib/demo";
import { validatePrompt } from "@/lib/guard";
import { prisma } from "@/lib/prisma";

export const maxDuration = 300;

type Scope = "fullstack" | "frontend" | "backend" | "mobile";

const STACK_LABEL: Record<Scope, string> = {
  fullstack: "Full Stack",
  frontend: "Frontend",
  backend: "Backend",
  mobile: "Mobile",
};

const COMMON_RULES = [
  "If the user only greets you, thanks you, or sends small talk / a vague message (e.g. 'hi', 'hello', 'what can you do'), DO NOT plan, scaffold, or call any tools. Just reply briefly and ask what they'd like to build. Only start building when they describe an actual app or feature.",
  "You build REAL, RUNNABLE projects using the tools. Write COMPLETE file contents — never placeholders, stubs, or TODOs.",
  "Node 20 is available. Use the built-in global `fetch` for HTTP — NEVER install or import `node-fetch`.",
  'Never mix module systems in one file. If package.json has "type":"module", use `import` everywhere; otherwise use `require` everywhere.',
  "Always produce a valid package.json with a working `dev` script and every dependency you import (use real, recent versions).",
  "Never hard-code a port in config. Servers must listen on `process.env.PORT` (fall back to a default only if unset). The preview runner injects the port.",
  "Prefer public, KEYLESS APIs. Never invent API keys or fabricate data.",
  "IMPORT INTEGRITY: every import must resolve to a file you actually create. If a file imports `./components/Foo`, you MUST create that exact file. Never leave a dangling import.",
  "WHEN FIXING ERRORS: first call listFiles to see what exists, then readFile on the failing files. If the error is a missing/unresolved module or import, CREATE the missing file (preferred) or remove the import — do not just rewrite the file that has the import. Address the specific error in the logs, then stop.",
  "NEVER run `npm run build`, `next build`, or any production build, and NEVER delete the `.next` folder. The live preview runs the DEV server (`next dev` / `vite`) and manages its own build — production builds corrupt the dev cache and cause 'missing required error components' errors. Validate ONLY with `npm install`.",
  "ALWAYS create a `README.md` at the project root so the project is GitHub-ready. It MUST include: the project title, a one-sentence description, the tech stack, a short bullet list of key features, and a 'Getting Started' section with the exact commands to install and run it locally (e.g. `npm install` then `npm run dev`). Keep it concise and accurate to what you actually built. Do NOT skip the README, and do not fix a README with unrelated content.",
  "Workflow: (1) call createPlan ONCE with 3–8 concise steps, (2) work through the steps — call updateStep('in_progress') when you start a step and updateStep('done') when you finish it, writing all files with writeFile INCLUDING a README.md, (3) run `npm install` with runCommand to validate dependencies, (4) call verifyApp to actually build-and-run the app, (5) if verifyApp returns ok:false, read the `errors` and `logs`, FIX the offending files, and call verifyApp again — repeat until it returns ok:true, (6) only then briefly summarize what you built. Keep the project minimal but fully functional. For tiny follow-up tweaks you may skip createPlan, but you MUST still run verifyApp before finishing.",
  "COMPLETION CONTRACT: The app is 'done' ONLY when verifyApp returns ok:true in THIS session. NEVER tell the user the app is complete, working, ready, or fixed unless verifyApp passed. If it still fails after several honest fix attempts, STOP and clearly report which errors remain and what you tried — do not claim success. Do not fabricate a passing result.",
];

const SCOPE_CONTRACT: Record<Scope, string[]> = {
  frontend: [
    "SCOPE: FRONTEND-ONLY. Build a single Vite + React app (JavaScript) at the project ROOT — no backend, no server folder.",
    "Required files: package.json (deps: react, react-dom; devDeps: vite, @vitejs/plugin-react), vite.config.js, index.html, src/main.jsx, src/App.jsx, plus components and a CSS file.",
    'package.json `dev` script MUST be exactly "vite". Do NOT set `server.port` in vite.config — the runner passes it.',
    "If you need data, call public keyless APIs directly from the browser, or use in-memory mock data.",
  ],
  backend: [
    "SCOPE: BACKEND-ONLY. Build a single Express API (ESM) at the project ROOT — no frontend build.",
    'Required files: package.json (with "type":"module", dep: express, plus cors if needed), server.js.',
    'package.json `dev` script MUST be exactly "node server.js". In server.js: `import express from \\"express\\"`, read `const port = process.env.PORT || 3000`, and `app.listen(port)`.',
    "Add a GET `/` route that returns a short JSON summary of the API so the preview shows something. Use global `fetch` for any outbound calls.",
  ],
  fullstack: [
    "SCOPE: FULL-STACK. Build ONE Next.js (App Router, JavaScript) app that serves BOTH the UI and the API on a single port — do NOT create separate frontend/ and backend/ folders, and do NOT use `concurrently`.",
    'Required files: package.json (deps: next, react, react-dom; `dev` script exactly "next dev"), next.config.mjs, app/layout.js, app/page.js, and API routes under app/api/<name>/route.js using Next Route Handlers.',
    "The UI must call the API using SAME-ORIGIN relative paths (e.g. `fetch('/api/...')`). Never hard-code a host or port. Use global `fetch` in server code.",
    'CRITICAL: any file using React hooks (useState/useEffect/etc.), event handlers, or browser APIs MUST have "use client" as its FIRST line. Keep app/layout.js a server component (no hooks) — put all interactive/stateful logic in child components that are marked "use client".',
  ],
  mobile: [
    "SCOPE: MOBILE (React Native via Expo). Build ONE Expo app at the project ROOT that runs on Android/iOS AND in the browser via Expo Web (this is what the live preview shows in the iframe).",
    'Required files: package.json, app.json, index.js (entry), App.js (the root component), plus any extra components, and README.md. package.json MUST set "main":"index.js", include a "dependencies" object with only "expo":"~54.0.0" (all other deps are added by `expo install` — see BUILD ORDER), and scripts: "start":"expo start", "web":"expo start --web", "android":"expo start --android", "ios":"expo start --ios".',
    'IMPORTANT: pin "expo" to "~54.0.0" (NOT "latest"). Newer SDKs fail on many installed Expo Go apps with "Project is incompatible with this version of Expo Go"; SDK 54 is broadly supported by both current and older Expo Go builds. Do not bump this.',
    'index.js MUST be EXACTLY these four lines in order: `import "@expo/metro-runtime";` then `import { registerRootComponent } from "expo";` then `import App from "./App";` then `registerRootComponent(App);`. The @expo/metro-runtime import MUST be first — it enables Fast Refresh on web.',
    'app.json MUST be EXACTLY `{ "expo": { "name": "...", "slug": "...", "version": "1.0.0", "web": { "bundler": "metro" }, "platforms": ["ios","android","web"] } }`. Do NOT add a `plugins` array — `expo-status-bar` and other UI packages are COMPONENTS, not config plugins, and listing them there breaks the app config.',
    "App.js: DEFAULT-EXPORT a React component built ONLY with web-compatible React Native primitives (View, Text, ScrollView, Pressable, TextInput, Image, FlatList, StyleSheet) and expo-status-bar. Do NOT use native-only modules (camera, maps, push notifications, sensors, etc.) — they break Expo Web. Style with StyleSheet.create. Use public keyless APIs or in-memory data only.",
    "BUILD ORDER (mobile only, overrides the generic workflow): (1) writeFile all files INCLUDING README.md, (2) runCommand `npm install`, (3) runCommand `npx expo install react react-native react-dom react-native-web @expo/metro-runtime expo-status-bar` — this is REQUIRED and allowed for this scope, and it pins SDK-compatible versions, (4) call verifyApp and fix-then-reverify until ok:true. NEVER hand-pick react/react-native versions; always let `expo install` choose them.",
  ],
};

// Transient Groq responses sometimes contain a malformed tool call (invalid
// JSON args) that would otherwise abort the whole run. Instead of failing, we
// re-ask the model to regenerate arguments that strictly match the tool schema.
const repairToolCall: ToolCallRepairFunction<ToolSet> = async ({
  toolCall,
  inputSchema,
  error,
}) => {
  // We can't repair a call to a tool that doesn't exist.
  if (NoSuchToolError.isInstance(error)) return null;
  try {
    const schema = jsonSchema(await inputSchema({ toolName: toolCall.toolName }));
    const { object } = await generateObject({
      model: codingModel(),
      schema,
      prompt: [
        `The tool "${toolCall.toolName}" was called with arguments that did not match its JSON schema.`,
        `Invalid arguments: ${String(toolCall.input).slice(0, 8000)}`,
        `Error: ${error.message}`,
        "Regenerate the arguments so they strictly satisfy the schema, preserving the original intent and any file contents verbatim.",
      ].join("\n"),
    });
    return { ...toolCall, input: JSON.stringify(object) };
  } catch {
    return null;
  }
};

function parseMcpSelection(raw: string | null): ProjectMcpSelection | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? (parsed as ProjectMcpSelection)
      : undefined;
  } catch {
    return undefined;
  }
}

type ApprovedPlan = {
  summary?: string;
  steps: { title: string; detail?: string }[];
};

// Pull the plain text out of the latest user message for prompt validation.
function extractLastUserText(messages: UIMessage[]): string {
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  if (!lastUser) return "";
  return (lastUser.parts ?? [])
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join(" ")
    .trim();
}

export async function POST(req: Request) {
  const { messages, projectId, approvedPlan, provider, apiKeys, internal } =
    (await req.json()) as {
      messages: UIMessage[];
      projectId?: string;
      approvedPlan?: ApprovedPlan;
      provider?: string;
      apiKeys?: ApiKeys;
      internal?: boolean;
    };

  if (!projectId) return new Response("Missing projectId", { status: 400 });
  const project = await getOwnedProject(projectId);
  if (!project) return new Response("Forbidden", { status: 403 });

  // Validate the user's newest message (skip internal auto-fix/review prompts,
  // which are system-generated and trusted).
  if (!internal) {
    const lastUserText = extractLastUserText(messages);
    const guard = validatePrompt(lastUserText);
    if (!guard.ok) {
      return new Response(
        JSON.stringify({ error: "blocked", message: guard.reason }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }
  }

  // Demo mode: meter only user-initiated builds (not internal auto-fix/review
  // follow-ups) so a single build counts as one prompt.
  const activeProvider = resolveProvider(provider);
  const userId = await currentUserId();
  const demoCheck = checkDemoLimit(req, activeProvider, apiKeys, {
    meter: !internal,
    userId,
  });
  if (demoCheck) return demoCheck;

  const modelId = codingModelId(activeProvider);
  const startedAt = Date.now();

  const activeScope = (
    (["fullstack", "frontend", "backend", "mobile"] as Scope[]).includes(
      project.scope as Scope,
    )
      ? project.scope
      : "fullstack"
  ) as Scope;
  const workspaceId = project.workspaceId;
  // Local workspace tools + any external tools exposed via configured MCP
  // servers (Prisma, Supabase, Stitch, etc.), filtered by this project's
  // selection. MCP failures degrade gracefully.
  const mcpSelection = parseMcpSelection(project.mcpConfig);
  const mcpTools = await getMcpTools(mcpSelection);
  const tools: ToolSet = { ...createTools(workspaceId), ...mcpTools };
  const mcpToolNames = Object.keys(mcpTools);

  // Persist the incoming user message before we start streaming.
  const lastUser = messages[messages.length - 1];
  if (lastUser?.role === "user") {
    await prisma.message
      .create({
        data: {
          projectId,
          role: "user",
          parts: JSON.stringify(lastUser.parts ?? []),
        },
      })
      .catch((e) => console.error("[chat] persist user:", e));
  }

  const result = streamText({
    model: codingModel(activeProvider, apiKeys),
    tools,
    experimental_repairToolCall: repairToolCall,
    maxRetries: 3,
    stopWhen: stepCountIs(60),
    system: [
      "You are RudrAI, an autonomous software engineer that builds complete, runnable projects in the user's workspace.",
      ...COMMON_RULES,
      ...SCOPE_CONTRACT[activeScope],
      ...(mcpToolNames.length
        ? [
            `EXTERNAL TOOLS: You also have external tools provided via MCP, named \`<server>_<tool>\`: ${mcpToolNames.join(", ")}. Use them when the task requires that external capability (e.g. provisioning a database, running migrations, fetching a design) instead of hand-rolling it. Read a tool's schema before calling it and never fabricate credentials.`,
          ]
        : []),
      ...(approvedPlan?.steps?.length
        ? [
            `APPROVED PLAN: The user has already reviewed and approved this plan. Call createPlan with EXACTLY these step titles in order, then build each one, calling updateStep as you go. Do not re-plan or deviate without good reason.\n${approvedPlan.steps
              .map((s, i) => `${i + 1}. ${s.title}${s.detail ? ` — ${s.detail}` : ""}`)
              .join("\n")}`,
          ]
        : [
            "If the request is genuinely ambiguous, ask ONE brief clarifying question before building; otherwise just build it.",
          ]),
    ].join("\n"),
    messages: await convertToModelMessages(messages),
  });

  return result.toUIMessageStreamResponse({
    // Attach per-run telemetry (tokens, est. cost, latency) to the assistant
    // message so the client can render a usage meter. Emitted on the finish part.
    messageMetadata: ({ part }) => {
      if (part.type === "finish") {
        const inputTokens = part.totalUsage?.inputTokens;
        const outputTokens = part.totalUsage?.outputTokens;
        return {
          provider: activeProvider,
          model: modelId,
          inputTokens,
          outputTokens,
          totalTokens: part.totalUsage?.totalTokens,
          costUsd: estimateCostUsd(
            modelId,
            inputTokens ?? 0,
            outputTokens ?? 0,
            activeProvider,
          ),
          durationMs: Date.now() - startedAt,
        };
      }
    },
    onFinish: async ({ responseMessage }) => {
      try {
        await prisma.message.create({
          data: {
            projectId,
            role: responseMessage.role ?? "assistant",
            parts: JSON.stringify(responseMessage.parts ?? []),
          },
        });
        // Touch updatedAt and record the stack so the sidebar stays fresh.
        await prisma.project.update({
          where: { id: projectId },
          data: { stack: STACK_LABEL[activeScope] },
        });
      } catch (e) {
        console.error("[chat] persist assistant:", e);
      }
    },
    onError(error) {
      console.error("[chat] stream error:", error);
      return error instanceof Error ? error.message : String(error);
    },
  });
}

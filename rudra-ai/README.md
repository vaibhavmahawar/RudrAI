# Rudra AI

**An autonomous, multi-agent software engineer in a single web IDE.** Describe the
app you want — Rudra *plans* it, *writes* the code, *runs* it live, *verifies* that
it builds, *reviews* its own work, and *exports* it to GitHub.

Rudra is one minimal Next.js app (no microservices) that runs the full agentic
loop: **chat → plan → build → live preview → self-verify → review → ship**.

> Built to explore practical agent orchestration: multi-step tool use, a
> human-in-the-loop plan gate, self-verification against a real runtime, a
> critic/reviewer agent, pluggable LLM providers, and MCP tool integration.

---

## Highlights

- **Multi-agent pipeline** — a **Planner** proposes the approach, a **Builder**
  writes real files with tools, a **Reviewer** critiques the result, and the
  Builder auto-fixes blocking issues.
- **Four build scopes** — **Frontend** (Vite + React), **Backend** (Express),
  **Full Stack** (Next.js), and **Mobile** (Expo / React Native) — the mobile
  scope runs on Android/iOS *and* previews live in the browser via Expo Web.
- **Human-in-the-loop planning** — the plan is shown for review/edits and only
  runs once you approve it.
- **Self-verification (`verifyApp`)** — the agent installs deps, starts the dev
  server, loads the app over HTTP, and only declares "done" when it actually runs.
- **Live preview + auto-fix** — framework detection, a sandboxed dev server on a
  free port, an embedded terminal, and a runtime-error self-heal loop.
- **Pluggable LLM providers** — switch between **Gemini**, **Groq**, and local
  **Ollama** from the UI; each run reports **tokens, estimated cost, and latency**.
- **MCP tools** — connect external Model Context Protocol servers (Prisma,
  Supabase, and more), opt-in per project, with OAuth bridging.
- **GitHub export** — creates a repo and pushes the generated project.
- **Multi-user auth** — email/password plus optional Google/GitHub OAuth;
  per-user projects and persisted chat history.

---

## Architecture

```mermaid
flowchart LR
  U["Browser — Next.js UI<br/>(chat · files · preview)"] -->|chat / plan / review| API["Next.js API routes"]
  API --> LLM["LLM providers<br/>Gemini · Groq · Ollama"]
  API --> Tools["Agent tools<br/>writeFile · runCommand · verifyApp"]
  API --> MCP["MCP servers<br/>Prisma · Supabase · …"]
  API --> DB[("SQLite via Prisma<br/>users · projects · messages")]
  Tools --> WS[("Per-project workspace<br/>.workspaces/&lt;id&gt;")]
  WS --> Preview["Live preview<br/>dev server + iframe"]
  API --> GH["GitHub export"]
```

## The agent pipeline

```mermaid
flowchart LR
  P["Planner<br/>(/api/plan)"] --> A{"Approve?"}
  A -->|request changes| P
  A -->|approve| B["Builder<br/>(/api/chat + tools)"]
  B --> V["verifyApp<br/>build &amp; run check"]
  V -->|ok: false| B
  V -->|ok: true| R["Reviewer<br/>(/api/review)"]
  R -->|changes requested| B
  R -->|approved| S["Ship → Preview / GitHub"]
```

Each stage is a discrete, bounded call so token cost stays predictable, and the
whole loop is orchestrated on the client so any stage can be toggled off.

---

## Tech Stack

- **Framework:** Next.js 16 (App Router) + React 19 + TypeScript
- **AI:** Vercel AI SDK v6 (`ai`, `@ai-sdk/openai`, `@ai-sdk/google`, `@ai-sdk/mcp`)
- **Providers:** Gemini (Google), Groq (OpenAI-compatible), Ollama (local)
- **Auth:** Auth.js v5 (`next-auth`) with the Prisma adapter
- **Database:** SQLite via Prisma
- **Styling:** Tailwind CSS v4

---

## Getting Started

### Prerequisites

- Node.js 20+
- At least one LLM provider key: a **Gemini** key *or* a **Groq** key (or a local
  **Ollama** install for fully offline runs)

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

Create `rudra-ai/.env.local`:

```bash
# --- LLM providers (set at least one) ---
# Gemini (preferred; higher free-tier limits)
GEMINI_API_KEY=your_gemini_key
# Groq (OpenAI-compatible)
GROQ_API_KEY=your_groq_key
GROQ_BASE_URL=https://api.groq.com/openai/v1

# Optional model overrides (must match the active provider's naming)
CODING_MODEL=openai/gpt-oss-120b
PLANNING_MODEL=openai/gpt-oss-20b

# Optional: force a provider (google | groq | ollama). If unset, Rudra prefers
# Gemini when GEMINI_API_KEY is present, otherwise Groq. Overridable per session
# from the provider switcher in the workspace header.
# LLM_PROVIDER=google

# Optional: local models via Ollama (no quota, fully offline)
OLLAMA_BASE_URL=http://localhost:11434/v1
OLLAMA_CODING_MODEL=llama3.1:8b
OLLAMA_PLANNING_MODEL=llama3.2:latest

# --- Auth.js ---
AUTH_SECRET=your_random_secret   # generate with: npx auth secret
AUTH_URL=http://localhost:3000

# --- Database ---
DATABASE_URL="file:./dev.db"

# --- Optional integrations ---
# GITHUB_TOKEN=            # PAT with `repo` scope → enables one-click GitHub export
# AUTH_GITHUB_ID=          # enables the "Continue with GitHub" button
# AUTH_GITHUB_SECRET=
# AUTH_GOOGLE_ID=          # enables the "Continue with Google" button
# AUTH_GOOGLE_SECRET=
# NEXT_PUBLIC_DEMO_URL=    # landing "Watch demo" button → your recorded walkthrough
```

### 3. Set up the database

```bash
npx prisma migrate dev
```

### 4. Run the dev server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), create an account, start a
project, and describe what you want to build.

---

## Choosing a model provider

Rudra supports three providers and lets you switch between them per session from
the dropdown in the workspace header:

| Provider | Best for | Notes |
| --- | --- | --- |
| **Gemini** | Default building | Generous free tier (`gemini-flash-lite`); reliable tool calling |
| **Groq** | Fast inference | OpenAI-compatible; watch the free-tier TPM limit on long builds |
| **Ollama** | Offline / private | Runs locally; smaller models are less reliable at multi-step tool use |

Every run reports input/output tokens, an estimated cost, and latency, both
per-message and as a running session total.

## MCP tools (optional)

Rudra can expose external [Model Context Protocol](https://modelcontextprotocol.io)
servers to the agent (databases, design, deploy, etc.). Servers are **off by
default per project** to keep token usage low — enable the ones you need from the
tools (⧉) settings in the workspace. See `mcp.servers.example.json` for a starter
set. OAuth-protected servers are bridged through `mcp-remote`.

---

## Project Structure

```
rudra-ai/
├─ app/
│  ├─ page.tsx              # Landing page
│  ├─ login/                # Authentication
│  ├─ workspace/            # The AI IDE (chat + files + preview + orchestration)
│  ├─ components/           # FileExplorer, WorkspacePanel, Terminal, McpSettings, …
│  └─ api/                  # chat, plan, review, providers, auth, projects,
│                           #   workspace, preview, export, mcp
├─ lib/                     # llm, tools, workspace, preview, github, mcp, auth, prisma
└─ prisma/                  # schema + migrations
```

Key backend pieces:

- `lib/llm.ts` — provider selection, model resolution, and cost estimation.
- `lib/tools.ts` — the Builder's tools, including `verifyApp` (build-and-run check).
- `app/api/plan/route.ts` — the Planner (structured plan the user approves).
- `app/api/review/route.ts` — the Reviewer (bounded snapshot + structured verdict).
- `lib/preview.ts` — sandboxed dev-server lifecycle and runtime-error detection.
- `lib/mcp.ts` — MCP client manager with per-project tool selection.

---

## Notes

- Generated projects live under `.workspaces/<id>/` (gitignored).
- GitHub export requires `GITHUB_TOKEN`; the Google/GitHub sign-in buttons require
  their respective OAuth credentials.
- Usage/cost figures are approximate and meant as a real-time signal, not billing.
- **Mobile scope:** the in-app preview defaults to **Expo Web** (rendered in the
  iframe). Use the **Run on device** button (QR icon) to start Expo on your LAN and
  scan the QR with **Expo Go** on a phone (same Wi-Fi — no Expo account needed). To
  produce an installable **APK/AAB**, use **EAS Build** (`npx eas build -p android`),
  which does require an Expo account (`EXPO_TOKEN`).

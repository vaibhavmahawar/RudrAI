# RudrAI

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![GitHub stars](https://img.shields.io/github/stars/vaibhavmahawar/RudrAI?style=social)](https://github.com/vaibhavmahawar/RudrAI)

**An open-source AI Software Engineering Runtime that generates, previews, and ships full-stack applications.**

Describe what you want to build — RudrAI plans the architecture, writes the code, runs a live preview, reviews its own work, auto-fixes build errors, and exports to GitHub. All from a single Next.js app in your browser.

---

## What is RudrAI?

RudrAI is a self-hosted, AI-powered software engineering tool. It orchestrates a multi-agent pipeline — **Plan → Build → Review → Auto-fix** — to turn natural-language prompts into working full-stack applications. You bring your own LLM API keys; RudrAI handles the agent loop, workspace management, live preview, and shipping.

Whether you need a React frontend, an Express API, a Next.js full-stack app, or a mobile app with Expo, RudrAI selects the right stack, generates the project, and verifies it actually runs before calling it done.

---

## Features

- ✅ **AI-powered full-stack application generation** — React, Next.js, Express, Expo
- ✅ **Multi-agent pipeline** — Plan → Build → Review → Auto-fix
- ✅ **Live Preview** with framework auto-detection (Vite, Next.js, Expo)
- ✅ **Automatic build error fixing** — up to 2 rounds
- ✅ **GitHub Export** — one-click repo creation
- ✅ **Speech-to-Text input** — Web Speech API
- ✅ **Multiple LLM providers** — OpenAI, Anthropic, Gemini, Groq, Ollama
- ✅ **Bring Your Own API Key** — keys stored locally, never on server
- ✅ **MCP (Model Context Protocol) tool integration**
- ✅ **Per-project scope selection** — Frontend, Backend, Full Stack, Mobile

---

## Quick Start

```bash
git clone https://github.com/vaibhavmahawar/RudrAI.git
cd rudra-ai
npm install
cp .env.example .env.local     # then edit .env.local (see below)
npx prisma migrate dev
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), click the 🔑 icon to paste your API key, and start building.

> **Prerequisites:** Node.js 20+

**Minimum `.env.local` to run locally with no login:**

```bash
DATABASE_URL="file:./dev.db"
AUTH_SECRET="run: npx auth secret"
SKIP_AUTH=true        # skip login entirely for local/self-hosted use
```

That's it — you don't need any provider keys in the env file. Add them in the UI (Bring Your Own Key), or set `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` in `.env.local` to preconfigure a default.

---

## How to Use RudrAI

1. **Pick a scope** in the workspace header — this tells RudrAI what kind of project to build:

   | Scope | What it builds | Stack |
   |-------|----------------|-------|
   | **Frontend** | A client-only web app (UI, components, state) | Vite + React |
   | **Backend** | A JSON API server (routes, endpoints) | Express (Node, ESM) |
   | **Full Stack** | One app serving both UI and API | Next.js (App Router) |
   | **Mobile** | A cross-platform mobile app that also runs in-browser | Expo (React Native) |

2. **Describe what you want** — e.g. *"a todo app with categories and dark mode"*. You can type or use the 🎤 mic (speech-to-text). RudrAI auto-names the project from your prompt.

3. **Review the plan** — RudrAI drafts a short plan. Approve it, or request changes before any code is written. (Toggle *Plan first* off to skip straight to building.)

4. **Watch it build** — RudrAI writes files, installs dependencies, and starts a live preview. Open the workspace panel to see the file tree, code, and running app.

5. **Auto-fix & review** — RudrAI runs the app, detects errors, and fixes them (up to 2 rounds). A Reviewer agent then checks quality and requests one more fix pass if needed.

6. **Ship** — Download the project as a ZIP or click **Export to GitHub** to create a repo and push (requires a `GITHUB_TOKEN`).

---

## Authentication Modes

RudrAI supports two modes, controlled by `SKIP_AUTH` in `.env.local`:

| Mode | Setting | Behavior | Best for |
|------|---------|----------|----------|
| **No login** | `SKIP_AUTH=true` | Login is skipped entirely; a single local user owns all projects. Login/logout UI is hidden. | Local dev, single-user self-hosting |
| **Multi-user** | `SKIP_AUTH=false` (or unset) | Email/password login via Auth.js, with optional Google/GitHub OAuth. Each user has their own projects. | Shared/hosted deployments |
| **OAuth-only** | `SKIP_AUTH=false` + `AUTH_OAUTH_ONLY=true` | Email/password and self-serve registration are disabled; users sign in **only** with GitHub/Google. | Public/hosted — guarantees real, verified users |

For multi-user mode, set `AUTH_SECRET` and `AUTH_URL`; add `AUTH_GITHUB_ID/SECRET` or `AUTH_GOOGLE_ID/SECRET` to enable social login.

### Why OAuth-only for public deployments?

Instead of running an email-verification flow (which needs an email service and adds friction), set `AUTH_OAUTH_ONLY=true`. GitHub and Google already verify their users' email addresses, so requiring OAuth means every account is a **real, verified developer** — no gibberish signups, no verification emails to send. Configure at least one provider first:

- **GitHub** — [create an OAuth App](https://github.com/settings/developers); callback URL `<AUTH_URL>/api/auth/callback/github`.
- **Google** — [create OAuth credentials](https://console.cloud.google.com/apis/credentials); redirect URI `<AUTH_URL>/api/auth/callback/google`.

---

## Security

RudrAI runs an AI agent that writes files and executes commands, so it's built with layered safeguards:

| Layer | What it does |
|-------|--------------|
| **API keys** | Provided via BYOK and stored in your **browser** (localStorage). They're sent per-request and **never persisted on the server** — a server/database breach exposes no keys. |
| **Prompt validation** | User prompts are screened for prompt-injection, server-secret exfiltration, and destructive payloads before any model call. |
| **Command allowlist** | The `runCommand` tool only permits package/build tools (`npm`, `npx`, `node`, `vite`, `next`, `expo`, `prisma`, …) and **rejects shell operators** (`;`, `&&`, `\|`, `$()`, backticks, redirects), so commands can't be chained or escaped. |
| **Workspace jail** | All file reads/writes are confined to the project's `.workspaces/<id>/` directory; path traversal (`../`) is blocked. |
| **Rate limiting** | Optional per-user demo limits (see Demo Mode). |
| **`SECURE_SANDBOX`** | When `true`, installs run with `--ignore-scripts` to block package lifecycle-script RCE. Recommended for public instances. |

> **Deploying publicly?** For strong isolation of untrusted users, run the app (especially the build/preview execution) inside a container with a non-root user, no outbound network beyond package registries, and read-only mounts outside the workspace. On serverless hosts (Vercel), command execution and live preview don't run at all, which sidesteps that risk but disables in-app preview.

---

## Bring Your Own Key

RudrAI uses a **Bring Your Own Key (BYOK)** model. You provide your own LLM API keys from OpenAI, Anthropic, Google, Groq, or a local Ollama instance.

- Keys are stored in your browser's **localStorage** — they never leave your machine and are never sent to Rudra's servers.
- Keys are passed directly to the provider's API on each request.
- Configure keys from the **Settings** panel (🔑 icon) in the workspace.
- Server-side environment variables are optional and mainly useful for self-hosted deployments where you want to pre-configure a default provider.

---

## Demo Mode

On the public hosted demo, you get a small number of **free builds** (default 5) on a shared key to explore the full pipeline before committing to a provider. A live counter shows how many prompts remain, and when they run out RudrAI invites you to add your own key, run it locally, or contribute.

Demo mode is **opt-in** and only meant for a public deployment — enable it with `DEMO_MODE=true`. When self-hosting with your own key, there is **no limit**. Users who add their own API key (BYOK) are never limited. Each *build* counts as one prompt (the plan, auto-fixes, and review that make up a build are not counted separately).

---

## Supported Providers

| Provider | Models | Free Tier |
|----------|--------|-----------|
| OpenAI | GPT-4o, GPT-4o-mini | No |
| Anthropic | Claude Sonnet 4, Claude Haiku 4 | No |
| Google Gemini | Gemini Flash | Yes (generous) |
| Groq | Llama, GPT-OSS | Yes |
| Ollama | Any local model | Free (local) |

Switch providers per session from the workspace header. Every run reports tokens, estimated cost, and latency.

---

## Connecting MCP Tools

[MCP (Model Context Protocol)](https://modelcontextprotocol.io) lets Rudra's builder agent use external tools — provision a database, run migrations, fetch a design, query docs, etc. MCP is **opt-in per project** and **off by default** to save tokens.

**How to connect an MCP server:**

1. Copy the template: `cp mcp.servers.example.json mcp.servers.json`
2. In `mcp.servers.json`, set `"disabled": false` for the servers you want, and provide any required tokens (via `${ENV_VAR}` placeholders read from `.env.local`).
3. Restart the dev server.
4. In the workspace, open the ⧉ (extensions) panel and toggle the server (and specific tools) **on for that project**.

**Transport types supported:**

- **`stdio`** — spawns a local process (e.g. `npx prisma mcp`).
- **`http` / `sse`** — connects to a remote MCP endpoint, with optional auth headers.
- **`oauth: true`** — bridges through `mcp-remote` for OAuth 2.1 servers (Figma, Vercel, Neon).

Bundled examples include Prisma, Supabase, Neon, GitHub, Vercel, Stripe, Playwright, Figma, and Context7. See `mcp.servers.example.json`.

> **Note:** `stdio` MCP servers spawn local processes and won't work on serverless hosts (e.g. Vercel). Use them when self-hosting on a long-running server, or stick to `http`/`oauth` servers on serverless.

---

## Architecture

RudrAI is a single Next.js application — no microservices, no external orchestrator.

| Layer | Technology |
|-------|------------|
| **Framework** | Next.js 16 App Router + React 19 + TypeScript |
| **AI** | Vercel AI SDK — streaming tool-use with multi-step agent loops |
| **Database** | Prisma + SQLite (zero-config, file-based) |
| **Workspaces** | Server-side per-project directories (`.workspaces/<id>/`) |
| **Preview** | Sandboxed dev-server lifecycle with framework auto-detection |
| **Auth** | Auth.js v5 with optional Google/GitHub OAuth |
| **Styling** | Tailwind CSS v4 |

```mermaid
flowchart LR
  U["Browser — Next.js UI<br/>(chat · files · preview)"] -->|chat / plan / review| API["Next.js API routes"]
  API --> LLM["LLM providers<br/>OpenAI · Anthropic · Gemini · Groq · Ollama"]
  API --> Tools["Agent tools<br/>writeFile · runCommand · verifyApp"]
  API --> MCP["MCP servers<br/>Prisma · Supabase · …"]
  API --> DB[("SQLite via Prisma<br/>users · projects · messages")]
  Tools --> WS[(".workspaces/&lt;id&gt;")]
  WS --> Preview["Live preview<br/>dev server + iframe"]
  API --> GH["GitHub export"]
```

### The agent pipeline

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

---

## Roadmap

| Version | Focus |
|---------|-------|
| **v1 (Current)** | App generation, live preview, GitHub export, auto-fix, BYOK |
| **v2** | Multi-agent Engineering Runtime — Architect, Backend, Frontend, QA, DevOps agents |
| **v3** | Cloud deployments, Docker support, team collaboration |
| **v4** | Knowledge base, prompt registry, MCP marketplace |

---

## Deploying a Demo

The chat / plan / review pipeline runs on any Next.js host (Vercel, Railway, Render, Fly.io).

> **Important:** the **Live Preview** and **`stdio` MCP** features spawn local processes (dev servers, CLIs), which **do not run on serverless platforms like Vercel**. On Vercel, code generation, GitHub export, and the agent pipeline work fully, but in-app live preview requires a long-running host (Railway, Render, Fly.io, or self-hosting). Recommended env for a public demo: `SKIP_AUTH=false` (so users don't share one project list) plus a server key + `DEMO_MODE` for a limited free trial.

---

## Self-Hosting

RudrAI is designed to run locally or on your own infrastructure. Docker support is on the roadmap (v3); for now, use the Quick Start above.

**Docker (preview — expand in v3):**

```bash
# Build
docker build -t rudra-ai .

# Run
docker run -p 3000:3000 \
  -e AUTH_SECRET=your_secret \
  -e DATABASE_URL="file:./dev.db" \
  -v rudra-data:/app/prisma \
  rudra-ai
```

For production self-hosting, set `AUTH_SECRET` (generate with `npx auth secret`), `AUTH_URL`, and optionally provider keys or OAuth credentials in `.env.local`. See `mcp.servers.example.json` for MCP server configuration.

---

## Contributing

We welcome contributions! See [CONTRIBUTING.md](CONTRIBUTING.md) for setup instructions, code style, and areas where help is wanted.

---

## License

RudrAI is released under the [MIT License](LICENSE).

Copyright © 2025 RudrAI Contributors

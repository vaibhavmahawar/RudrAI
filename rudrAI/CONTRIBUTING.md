# Contributing to RudrAI

Thank you for your interest in contributing to RudrAI! This guide will help you get set up, understand our conventions, and submit high-quality pull requests.

---

## Development Environment

### Prerequisites

- **Node.js 20+**
- **npm** (comes with Node.js)
- At least one LLM provider for testing (API key in Settings, or env vars in `.env.local`)

### Setup

```bash
git clone https://github.com/vaibhavmahawar/RudrAI.git
cd rudra-ai
npm install
npx prisma migrate dev
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and create an account to access the workspace.

### Environment variables (optional)

For local development, most features work with BYOK keys entered in the UI. For server-side defaults or auth integrations, create `.env.local`:

```bash
# Auth (required for sign-in)
AUTH_SECRET=your_random_secret   # generate with: npx auth secret
AUTH_URL=http://localhost:3000
DATABASE_URL="file:./dev.db"

# Optional: server-side LLM keys (BYOK in the UI overrides these per request)
GEMINI_API_KEY=
GROQ_API_KEY=
OPENAI_API_KEY=
ANTHROPIC_API_KEY=
OLLAMA_BASE_URL=http://localhost:11434/v1

# Optional: GitHub export
GITHUB_TOKEN=

# Optional: OAuth sign-in
AUTH_GITHUB_ID=
AUTH_GITHUB_SECRET=
AUTH_GOOGLE_ID=
AUTH_GOOGLE_SECRET=
```

### Useful commands

| Command | Description |
|---------|-------------|
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm run lint` | Run ESLint |
| `npx prisma migrate dev` | Apply database migrations |
| `npx prisma studio` | Open Prisma Studio (database GUI) |

### Project layout

```
rudra-ai/
├── app/                  # Next.js App Router — pages, API routes, components
│   ├── api/              # chat, plan, review, workspace, preview, export, mcp
│   ├── components/       # FileExplorer, WorkspacePanel, Terminal, ApiKeySettings, …
│   └── workspace/        # The AI IDE
├── lib/                  # llm, tools, workspace, preview, github, mcp, auth
├── prisma/               # Schema and migrations (SQLite)
└── mcp.servers.example.json  # Template for MCP server config
```

Generated agent workspaces live under `.workspaces/<id>/` (gitignored).

---

## Submitting Pull Requests

1. **Fork** the repository and create a branch from `main`:
   ```bash
   git checkout -b feat/your-feature-name
   ```

2. **Make your changes** — keep PRs focused. One feature or fix per PR is easier to review.

3. **Test locally** — run `npm run lint` and verify your change in the dev server. If you touch the agent pipeline, test at least one full Plan → Build → Preview cycle.

4. **Commit** with clear messages:
   ```
   feat: add support for Mistral via OpenAI-compatible endpoint
   fix: prevent auto-fix loop from exceeding MAX_AUTO_FIX rounds
   docs: update provider table in README
   ```

5. **Push** and open a PR against `main` with:
   - A concise summary of what changed and why
   - Screenshots or screen recordings for UI changes
   - Notes on how you tested it

6. **Respond to review feedback** — we aim to review PRs promptly. Address comments or explain your reasoning if you disagree.

---

## Code Style

Follow the patterns already in the codebase. Consistency matters more than personal preference.

### TypeScript

- Use strict typing — avoid `any` unless there is no practical alternative.
- Prefer explicit types for API request/response shapes and shared utilities.
- Use `@/` path aliases for imports (e.g. `@/lib/llm`).

### React & Next.js

- Use functional components and hooks.
- Keep client components (`"use client"`) scoped to what needs browser APIs (localStorage, speech, drag-resize).
- API routes live under `app/api/` and return `Response` objects.

### Tailwind CSS

- Use the existing design tokens (`bg-surface-container-low`, `text-on-surface`, `border-outline-variant`, etc.).
- Match spacing, border radius, and typography from neighboring components.
- Avoid inline styles unless necessary (e.g. Material Symbols font variation).

### General

- **Minimize scope** — don't refactor unrelated code in the same PR.
- **Reuse existing abstractions** — extend `lib/llm.ts`, `lib/tools.ts`, etc. rather than duplicating logic.
- **Comments** — only for non-obvious business logic; the code should be readable on its own.
- Run `npm run lint` before submitting.

---

## Reporting Issues

When opening an issue, include:

- **What you expected** vs. **what happened**
- Steps to reproduce
- Your environment (OS, Node version, browser, active LLM provider)
- Relevant logs or screenshots

### Suggested labels

| Label | Use for |
|-------|---------|
| `bug` | Something broken |
| `enhancement` | New feature or improvement |
| `docs` | Documentation only |
| `good first issue` | Small, well-scoped starter tasks |
| `help wanted` | Larger features where we need community help |

If you're unsure which label fits, don't worry — maintainers will triage.

---

## Areas Where Help Is Wanted

We especially welcome contributions in these areas:

### LLM Providers

- Adding new providers (Mistral, Cohere, Fireworks, etc.)
- Improving model selection and cost estimation in `lib/llm.ts`
- Better error messages for rate limits and quota exhaustion

### Agent Tools

- New tools for the Builder agent (`lib/tools.ts`)
- Smarter `verifyApp` checks (accessibility, lint, test runs)
- Improved auto-fix strategies in the review loop

### UI & UX

- Workspace layout and responsiveness
- Settings panel (API keys, MCP, provider switcher)
- Landing page and onboarding flow
- Dark/light theme polish

### Documentation

- Tutorials and example prompts
- Self-hosting guides (Docker, VPS, cloud)
- MCP server setup walkthroughs
- Architecture deep-dives

### MCP Integration

- New MCP server presets in `mcp.servers.example.json`
- OAuth bridging improvements
- Per-tool documentation in the settings UI

---

## Community

- Be respectful and constructive in issues and PRs.
- Ask questions if something is unclear — we'd rather clarify than have you guess.
- Share what you're building with RudrAI — we love seeing what the community creates.

Thank you for helping make RudrAI better for everyone!

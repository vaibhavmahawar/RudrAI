"""Target-stack presets (the "stack tag" chosen on a run).

Single source of truth for the stacks Rudra can build. The gateway passes a stack id through to the
agents/step seam; here we turn that id into a guidance block that is appended to every building
role's prompt so all roles (Architect, Backend, Frontend, QA, DevOps, …) commit to ONE coherent
stack instead of each drifting to its own language/framework.

Extensible by design: add an entry to `STACKS` and it automatically appears in
`GET /internal/stacks` (and thus the web dropdown) and starts steering runs — no other service
needs to change.

`preview` marks whether the static preview server can show a *running* app ("renders") or only the
generated files ("code"), since the preview serves static files with no build step.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Stack:
    id: str
    label: str
    category: str
    preview: str  # "renders" | "code"
    guidance: str


# Common trailer appended to every non-auto guidance block.
_COHERENCE = (
    "All roles MUST target this exact stack — do not introduce other languages or frameworks. "
    "QA must write tests in this stack's language/runner. Keep file layout consistent."
)


def _g(body: str) -> str:
    return f"{body}\n{_COHERENCE}"


STACKS: dict[str, Stack] = {
    "auto": Stack(
        id="auto",
        label="Auto — let the Architect decide",
        category="General",
        preview="renders",
        guidance=(
            "No fixed stack was chosen. Build ONE single, self-contained app and keep every role "
            "consistent with it — do NOT split into separate frontend and backend services. If the "
            "requirement is a browser UI, prefer a buildless static app: an index.html at the "
            "project root plus a linked .css and vanilla .js (relative paths, no bundler, no "
            "JSX) so it renders with no build step. Fetch live data directly from a public API "
            "(prefer a keyless one); never hardcode a secret."
        ),
    ),
    "static": Stack(
        id="static",
        label="Static web — HTML + CSS + vanilla JS (buildless)",
        category="Web app",
        preview="renders",
        guidance=_g(
            "Buildless static web app. Use plain HTML, CSS, and vanilla JavaScript only. Write "
            "index.html at the PROJECT ROOT as the entry point; link CSS/JS with RELATIVE paths "
            "(./styles.css, ./app.js) to files that exist. NO frameworks, NO npm build, NO "
            "bundler, NO ES-module imports of npm packages, NO JSX. It must render by opening "
            "index.html. QA: assertions runnable with `node <file>.js`."
        ),
    ),
    "react_vite": Stack(
        id="react_vite",
        label="React + Vite (SPA)",
        category="Web app",
        preview="code",
        guidance=_g(
            "React single-page app built with Vite in JavaScript + JSX (NO TypeScript, NO "
            "tsconfig). The workspace is ALREADY seeded and wired: index.html loads /src/main.jsx, "
            "which renders <App/> from src/App.jsx. EDIT src/App.jsx to build the UI and put extra "
            "components in src/components/*.jsx. Do NOT create .tsx files or a second entry point. "
            "index.html only loads src/main.jsx, so a parallel main.tsx/App.tsx will NOT render. "
            "In every file that uses React APIs, import them explicitly, e.g. "
            "`import React, { useState } from 'react'` — never rely on a global `React`. "
            "STYLING: Tailwind CSS is ALREADY installed and configured (postcss.config.js, "
            "tailwind.config.js, and src/index.css with @tailwind layers + .btn/.input/.card "
            "helpers). Style everything with Tailwind utility classes on your JSX — do NOT add "
            "another CSS framework, do NOT import per-component .css files, and do NOT touch the "
            "build config. Run: `npm install && npm run dev`. QA: Vitest + @testing-library/react "
            "(*.test.jsx)."
        ),
    ),
    "nextjs": Stack(
        id="nextjs",
        label="Next.js (App Router)",
        category="Web app",
        preview="code",
        guidance=_g(
            "Next.js app using the App Router. TypeScript + React. Layout: package.json (next, "
            "react, react-dom), app/ directory with page.tsx/layout.tsx, components/*. Run: "
            "`npm install && npm run dev`. QA: Vitest or Playwright."
        ),
    ),
    "node_api": Stack(
        id="node_api",
        label="Node + Express API",
        category="API",
        preview="code",
        guidance=_g(
            "HTTP API in Node.js with Express. Layout: package.json (express), src/server.js that "
            "starts the server, src/routes/*. Run: `npm install && npm start`. QA: `node --test` "
            "or supertest. No frontend."
        ),
    ),
    "python_fastapi": Stack(
        id="python_fastapi",
        label="Python + FastAPI",
        category="API",
        preview="code",
        guidance=_g(
            "HTTP API in Python with FastAPI. Layout: requirements.txt (fastapi, uvicorn), "
            "app/main.py exposing `app`, app/routers/*. Run: `uvicorn app.main:app`. QA: pytest. "
            "No frontend."
        ),
    ),
    "react_express": Stack(
        id="react_express",
        label="Full-stack — React (Vite) + Express",
        category="Full-stack",
        preview="code",
        guidance=_g(
            "Full-stack monorepo with TWO services, each with its own package.json. /client is "
            "the seeded Vite React SPA (JavaScript + JSX, Tailwind ALREADY configured — same as "
            "the react_vite stack); /server is a seeded Express API (CommonJS). FRONTEND: build "
            "the UI by editing client/src/App.jsx and adding components under "
            "client/src/components/*.jsx — you MUST replace the 'Your app is running' placeholder "
            "with the real UI; do NOT write files at the repo root (client code lives under "
            "client/). Style with Tailwind utility classes. BACKEND: edit the seeded "
            "server/src/server.js in place (CommonJS require, no ESM import, no new entry file); "
            "expose routes under /api/*. The client calls the server with same-origin /api paths "
            "(the preview proxies /api to the server). QA: Vitest (client), `node --test` (server)."
        ),
    ),
    "react_fastapi": Stack(
        id="react_fastapi",
        label="Full-stack — React (Vite) + FastAPI",
        category="Full-stack",
        preview="code",
        guidance=_g(
            "Full-stack with TWO services. /client is the seeded Vite React SPA (JavaScript + JSX, "
            "Tailwind ALREADY configured — same as the react_vite stack); /server is a seeded "
            "FastAPI service (requirements.txt, app/main.py). FRONTEND: build the UI by editing "
            "client/src/App.jsx and adding components under client/src/components/*.jsx — you MUST "
            "replace the 'Your app is running' placeholder; do NOT write files at the repo root. "
            "Style with Tailwind utility classes. BACKEND: edit server/app/main.py; expose routes "
            "under /api/*. The client calls the server with same-origin /api paths (the preview "
            "proxies /api to the server). QA: Vitest (client) and pytest (server)."
        ),
    ),
    "cli_node": Stack(
        id="cli_node",
        label="CLI application (Node.js)",
        category="CLI",
        preview="code",
        guidance=_g(
            "Command-line application in Node.js. Layout: package.json with a `bin` entry, "
            "src/index.js that parses process.argv and writes to stdout, a --help flag. Run: "
            "`node src/index.js`. QA: `node --test`. No UI."
        ),
    ),
    "python_library": Stack(
        id="python_library",
        label="Library / SDK (Python)",
        category="Library",
        preview="code",
        guidance=_g(
            "Reusable Python library. Layout: pyproject.toml, a package directory with modules, "
            "the public API re-exported from __init__.py, docstrings on public functions. QA: "
            "pytest. No application entry point or UI."
        ),
    ),
    "node_package": Stack(
        id="node_package",
        label="Library / SDK (Node + TypeScript)",
        category="Library",
        preview="code",
        guidance=_g(
            "Reusable Node/TypeScript package. Layout: package.json (main/module/exports, types), "
            "src/index.ts exposing a typed public API. QA: Vitest. No UI."
        ),
    ),
}


def stack_guidance(stack_id: str | None) -> str:
    """Guidance block for a stack id; '' for an unknown id. None/blank ⇒ the `auto` nudge."""
    stack = STACKS.get((stack_id or "auto").strip().lower())
    return stack.guidance if stack else ""


def apply_stack(prompt: str, stack_id: str | None) -> str:
    """Append the chosen stack's guidance to a rendered role prompt (contextual, not templated)."""
    guidance = stack_guidance(stack_id)
    if not guidance:
        return prompt
    return (
        f"{prompt}\n\nTARGET STACK (MANDATORY — build exactly this; do not mix stacks):\n"
        f"{guidance}\n"
    )


def list_stacks() -> list[dict[str, str]]:
    """Public catalogue for the run's stack selector (order preserved)."""
    return [
        {"id": s.id, "label": s.label, "category": s.category, "preview": s.preview}
        for s in STACKS.values()
    ]

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { projectRoot, workspaceKey } from "../tools/filesystem/sandbox.js";

/**
 * Stack skeletons (P0). A run's workspace is seeded with a known-good, runnable project for its
 * chosen stack *before* the AI roles start — so the boilerplate (package.json, config, entry point,
 * a visible home page/root route) is always correct and the dev server always starts. Roles then
 * only add/modify app-specific files instead of reproducing fragile boilerplate from an empty dir.
 *
 * Templates are in-code file maps (path → contents) rather than on-disk files so they survive the
 * TS build without any copy step. Every template exposes something visible at the root so a preview
 * never shows a blank "Cannot GET /" (P1).
 */

type Files = Record<string, string>;

// ── React + Vite SPA ─────────────────────────────────────────────────────────
function viteReact(prefix: string): Files {
  const p = prefix ? `${prefix.replace(/\/$/, "")}/` : "";
  return {
    [`${p}package.json`]: `${JSON.stringify(
      {
        name: "app",
        private: true,
        version: "0.0.0",
        type: "module",
        scripts: { dev: "vite", build: "vite build", preview: "vite preview" },
        dependencies: { react: "^18.3.1", "react-dom": "^18.3.1" },
        devDependencies: {
          vite: "^5.4.0",
          "@vitejs/plugin-react": "^4.3.1",
          tailwindcss: "^3.4.10",
          postcss: "^8.4.41",
          autoprefixer: "^10.4.20",
        },
      },
      null,
      2,
    )}\n`,
    [`${p}vite.config.js`]:
      "import react from '@vitejs/plugin-react';\n" +
      "import { defineConfig } from 'vite';\n\n" +
      "export default defineConfig({ plugins: [react()] });\n",
    [`${p}postcss.config.js`]:
      "export default {\n" +
      "  plugins: { tailwindcss: {}, autoprefixer: {} },\n" +
      "};\n",
    [`${p}tailwind.config.js`]:
      "/** @type {import('tailwindcss').Config} */\n" +
      "export default {\n" +
      "  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],\n" +
      "  theme: { extend: {} },\n" +
      "  plugins: [],\n" +
      "};\n",
    [`${p}index.html`]:
      '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n' +
      '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n' +
      "    <title>App</title>\n  </head>\n  <body>\n" +
      '    <div id="root"></div>\n' +
      '    <script type="module" src="/src/main.jsx"></script>\n' +
      "  </body>\n</html>\n",
    [`${p}src/main.jsx`]:
      "import React from 'react';\n" +
      "import { createRoot } from 'react-dom/client';\n" +
      "import App from './App.jsx';\n" +
      "import './index.css';\n\n" +
      "createRoot(document.getElementById('root')).render(\n" +
      "  <React.StrictMode>\n    <App />\n  </React.StrictMode>,\n);\n",
    [`${p}src/App.jsx`]:
      "export default function App() {\n" +
      "  return (\n" +
      '    <main className="min-h-screen flex items-center justify-center p-6">\n' +
      '      <div className="card max-w-lg w-full text-center">\n' +
      '        <h1 className="text-3xl font-bold mb-2">Your app is running</h1>\n' +
      '        <p className="text-slate-400">\n' +
      "          Edit <code className=\"text-indigo-400\">src/App.jsx</code> and style it with " +
      "Tailwind utility classes.\n" +
      "        </p>\n" +
      "      </div>\n" +
      "    </main>\n" +
      "  );\n" +
      "}\n",
    // Tailwind layers + a small design-token base and a couple of reusable primitives (.btn/.card)
    // so even a lightly-styled component looks finished. The build roles style with utilities on top.
    [`${p}src/index.css`]:
      "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n\n" +
      "@layer base {\n" +
      "  :root { color-scheme: dark; }\n" +
      "  body {\n" +
      "    @apply m-0 min-h-screen bg-slate-950 text-slate-100 antialiased;\n" +
      "    font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;\n" +
      "  }\n" +
      "}\n\n" +
      "@layer components {\n" +
      "  .btn {\n" +
      "    @apply inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2\n" +
      "      font-medium text-white transition-colors hover:bg-indigo-500\n" +
      "      disabled:opacity-60 disabled:cursor-default;\n" +
      "  }\n" +
      "  .input {\n" +
      "    @apply rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-slate-100\n" +
      "      outline-none placeholder:text-slate-500 focus:border-indigo-500;\n" +
      "  }\n" +
      "  .card {\n" +
      "    @apply rounded-2xl border border-white/10 bg-white/5 p-6 shadow-xl;\n" +
      "  }\n" +
      "}\n",
  };
}

// ── Express (Node) API ───────────────────────────────────────────────────────
function express(prefix: string): Files {
  const p = prefix ? `${prefix.replace(/\/$/, "")}/` : "";
  return {
    [`${p}package.json`]: `${JSON.stringify(
      {
        name: "api",
        version: "1.0.0",
        private: true,
        scripts: { start: "node src/server.js", dev: "node src/server.js" },
        dependencies: { express: "^4.19.2" },
      },
      null,
      2,
    )}\n`,
    [`${p}src/server.js`]:
      "const express = require('express');\n\n" +
      "const app = express();\n" +
      "app.use(express.json());\n\n" +
      "// Permissive CORS so a separate frontend dev server can call this during preview.\n" +
      "app.use((req, res, next) => {\n" +
      "  res.header('Access-Control-Allow-Origin', '*');\n" +
      "  res.header('Access-Control-Allow-Headers', 'Content-Type');\n" +
      "  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');\n" +
      "  if (req.method === 'OPTIONS') return res.sendStatus(204);\n" +
      "  next();\n" +
      "});\n\n" +
      "// Register your routes here (mount routers at their base path — do not double-prefix).\n" +
      "const routes = [{ method: 'GET', path: '/api/health' }];\n\n" +
      "// A visible root so the preview never shows a bare 'Cannot GET /'.\n" +
      "app.get('/', (req, res) => {\n" +
      "  const items = routes.map((r) => `<li><code>${r.method} ${r.path}</code></li>`).join('');\n" +
      "  res.type('html').send(\n" +
      "    `<!doctype html><html><head><meta charset=\"utf-8\"><title>API</title>` +\n" +
      "      `<style>body{font:16px system-ui;margin:40px;background:#0b0d12;color:#e6e8ee}` +\n" +
      "      `code{color:#7aa2ff}</style></head><body><h1>API is running</h1>` +\n" +
      "      `<p>Endpoints:</p><ul>${items}</ul>` +\n" +
      "      `<p>Edit <code>src/server.js</code> to add routes.</p></body></html>`,\n" +
      "  );\n" +
      "});\n\n" +
      "app.get('/api/health', (req, res) => {\n" +
      "  res.json({ status: 'ok' });\n" +
      "});\n\n" +
      "const port = process.env.PORT || 3000;\n" +
      "app.listen(port, () => console.log(`Server listening on port ${port}`));\n",
  };
}

// ── FastAPI (Python) API ─────────────────────────────────────────────────────
function fastapi(prefix: string): Files {
  const p = prefix ? `${prefix.replace(/\/$/, "")}/` : "";
  return {
    [`${p}requirements.txt`]: "fastapi>=0.115,<0.116\nuvicorn[standard]>=0.32,<0.33\n",
    [`${p}app/__init__.py`]: "",
    [`${p}app/main.py`]:
      "from fastapi import FastAPI\n" +
      "from fastapi.middleware.cors import CORSMiddleware\n" +
      "from fastapi.responses import HTMLResponse\n\n" +
      'app = FastAPI(title="API")\n' +
      "app.add_middleware(\n" +
      '    CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"]\n' +
      ")\n\n\n" +
      '@app.get("/", response_class=HTMLResponse)\n' +
      "def index() -> str:\n" +
      '    """A visible root so the preview shows something (see /docs for the API)."""\n' +
      "    return (\n" +
      "        \"<!doctype html><html><head><meta charset='utf-8'><title>API</title></head>\"\n" +
      "        \"<body style='font:16px system-ui;margin:40px;background:#0b0d12;color:#e6e8ee'>\"\n" +
      "        \"<h1>FastAPI is running</h1>\"\n" +
      "        \"<p>See <a style='color:#7aa2ff' href='/docs'>/docs</a> for the interactive API.</p>\"\n" +
      "        \"</body></html>\"\n" +
      "    )\n\n\n" +
      '@app.get("/health")\n' +
      "def health() -> dict:\n" +
      '    return {"status": "ok"}\n',
  };
}

// ── Next.js (App Router) ─────────────────────────────────────────────────────
function nextApp(): Files {
  return {
    "package.json": `${JSON.stringify(
      {
        name: "app",
        private: true,
        version: "0.1.0",
        scripts: { dev: "next dev", build: "next build", start: "next start" },
        dependencies: { next: "^14.2.5", react: "^18.3.1", "react-dom": "^18.3.1" },
      },
      null,
      2,
    )}\n`,
    "app/layout.tsx":
      "export const metadata = { title: 'App' };\n\n" +
      "export default function RootLayout({ children }: { children: React.ReactNode }) {\n" +
      '  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n' +
      "}\n",
    "app/page.tsx":
      "export default function Home() {\n" +
      "  return (\n" +
      "    <main style={{ fontFamily: 'system-ui', margin: 40 }}>\n" +
      "      <h1>Your Next.js app is running</h1>\n" +
      "      <p>\n        Edit <code>app/page.tsx</code> to build your UI.\n      </p>\n" +
      "    </main>\n" +
      "  );\n" +
      "}\n",
  };
}

// ── Static (buildless) ───────────────────────────────────────────────────────
function staticSite(): Files {
  return {
    "index.html":
      '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n' +
      '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n' +
      "    <title>App</title>\n" +
      "    <style>\n" +
      "      :root { color-scheme: dark; }\n" +
      "      body { margin: 0; font-family: system-ui, sans-serif; background: #0b0d12;\n" +
      "        color: #e6e8ee; }\n" +
      "      main { max-width: 720px; margin: 12vh auto; padding: 0 24px; }\n" +
      "      code { color: #7aa2ff; }\n" +
      "    </style>\n  </head>\n  <body>\n" +
      "    <main>\n      <h1>Your site is running</h1>\n" +
      "      <p>Edit <code>index.html</code> (and add <code>app.js</code>/<code>styles.css</code>).</p>\n" +
      "    </main>\n" +
      '    <script src="app.js"></script>\n' +
      "  </body>\n</html>\n",
    "app.js": "// Your JavaScript goes here.\nconsole.log('ready');\n",
  };
}

/** Stack id → skeleton files. Stacks not listed (auto, cli/library) are not seeded. */
const TEMPLATES: Record<string, () => Files> = {
  static: staticSite,
  react_vite: () => viteReact(""),
  nextjs: nextApp,
  node_api: () => express(""),
  python_fastapi: () => fastapi(""),
  react_express: () => ({ ...viteReact("client"), ...express("server") }),
  react_fastapi: () => ({ ...viteReact("client"), ...fastapi("server") }),
};

export function hasTemplate(stack: string | undefined): boolean {
  return !!stack && stack in TEMPLATES;
}

export interface SeedResult {
  seeded: boolean;
  fileCount: number;
}

/**
 * Seed a run's workspace with its stack skeleton. Idempotent and non-destructive: only writes files
 * that don't already exist, so re-seeding or a partially-written workspace is safe.
 */
export function seedWorkspace(
  workspaceRoot: string,
  projectId: string,
  runId: string,
  stack: string | undefined,
): SeedResult {
  const build = stack ? TEMPLATES[stack] : undefined;
  if (!build) return { seeded: false, fileCount: 0 };

  const root = projectRoot(workspaceRoot, workspaceKey(projectId, runId));
  let fileCount = 0;
  for (const [rel, contents] of Object.entries(build())) {
    const abs = path.join(root, rel);
    if (existsSync(abs)) continue;
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, contents);
    fileCount += 1;
  }
  return { seeded: true, fileCount };
}

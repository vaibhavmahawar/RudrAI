import type { RoleType } from "../api/types.js";

/**
 * Static catalog of the eight Engineering Roles. Purpose/tools/permissions mirror the real
 * implementations in `apps/ai-engine/app/roles/*` — this is presentation metadata, not behavior.
 */
export interface RoleMeta {
  id: RoleType;
  name: string;
  monogram: string;
  color: string;
  color2: string;
  mode: string;
  tagline: string;
  blurb: string;
  tools: string[];
  permissions: string[];
}

/** Pipeline order: Planner runs first, then the default downstream flow (see roles/base.py). */
export const ROLE_ORDER: RoleType[] = [
  "PLANNER",
  "ARCHITECT",
  "BACKEND",
  "FRONTEND",
  "QA",
  "SECURITY",
  "DOCS",
  "DEVOPS",
];

export const ROLE_CATALOG: Record<RoleType, RoleMeta> = {
  PLANNER: {
    id: "PLANNER",
    name: "Planner",
    monogram: "P",
    color: "#7c6cff",
    color2: "#a06bff",
    mode: "Orchestration",
    tagline: "Turns a requirement into an ordered plan of role steps.",
    blurb:
      "The Planner decomposes the ask into a sequence of downstream roles. It honors an explicit role flow, a model-proposed plan, or falls back to the default engineering flow — then hands the run to the orchestrator.",
    tools: [],
    permissions: [],
  },
  ARCHITECT: {
    id: "ARCHITECT",
    name: "Architect",
    monogram: "A",
    color: "#5b8cff",
    color2: "#3ed0e6",
    mode: "Design",
    tagline: "Produces system design and ADRs grounded in the code graph.",
    blurb:
      "The Architect reads structural context from the knowledge graph and emits a high-level design plus decision records. Its output steers every code-writing role that follows.",
    tools: ["knowledge graph (context)"],
    permissions: ["graph:read"],
  },
  BACKEND: {
    id: "BACKEND",
    name: "Backend Engineer",
    monogram: "B",
    color: "#3ed0e6",
    color2: "#45d483",
    mode: "Writes code",
    tagline: "Implements server-side logic against the Architect's design.",
    blurb:
      "The first tool-using role. It reads, searches, and writes the project workspace through the filesystem tools inside the MCP tool-calling loop, grounded in the design and graph context.",
    tools: ["fs.read", "fs.list", "fs.search", "fs.write"],
    permissions: ["fs:read", "fs:write"],
  },
  FRONTEND: {
    id: "FRONTEND",
    name: "Frontend Engineer",
    monogram: "F",
    color: "#45d483",
    color2: "#a6e04d",
    mode: "Writes code",
    tagline: "Builds UI and components from the design.",
    blurb:
      "A thin coding role: reads and writes the workspace via the filesystem tools to generate components and screens that match the architecture.",
    tools: ["fs.read", "fs.list", "fs.search", "fs.write"],
    permissions: ["fs:read", "fs:write"],
  },
  QA: {
    id: "QA",
    name: "QA Engineer",
    monogram: "Q",
    color: "#f5b544",
    color2: "#ff8a4d",
    mode: "Writes & runs tests",
    tagline: "Generates tests and executes them, reporting pass/fail.",
    blurb:
      "Writes tests via the filesystem tools and runs them through the constrained process tool, then summarizes each test run's exit code and overall pass/fail.",
    tools: ["fs.read", "fs.list", "fs.search", "fs.write", "proc.run"],
    permissions: ["fs:read", "fs:write", "proc:exec"],
  },
  SECURITY: {
    id: "SECURITY",
    name: "Security Reviewer",
    monogram: "S",
    color: "#ff6b6b",
    color2: "#ff4db8",
    mode: "Read-only",
    tagline: "Audits for vulnerabilities, secrets, and authz gaps.",
    blurb:
      "A strictly read-only reviewer. It inspects the workspace and graph context and emits structured findings — it never writes files or runs commands.",
    tools: ["fs.read", "fs.list", "fs.search"],
    permissions: ["fs:read"],
  },
  DOCS: {
    id: "DOCS",
    name: "Documentation",
    monogram: "D",
    color: "#c06bff",
    color2: "#7c6cff",
    mode: "Writes docs",
    tagline: "Writes READMEs, ADRs, and module documentation.",
    blurb:
      "Generates documentation from the requirement, prior role outputs, and graph context by writing files through the filesystem tools.",
    tools: ["fs.read", "fs.list", "fs.search", "fs.write"],
    permissions: ["fs:read", "fs:write"],
  },
  DEVOPS: {
    id: "DEVOPS",
    name: "DevOps",
    monogram: "O",
    color: "#4db8ff",
    color2: "#5b8cff",
    mode: "Writes config + PRs",
    tagline: "Sets up CI/CD, Dockerfiles, and deploy config; can open a PR.",
    blurb:
      "Generates pipelines, Dockerfiles, and deploy configuration via the filesystem tools, and can open a pull request through the GitHub tool when a branch already exists on the remote.",
    tools: ["fs.read", "fs.list", "fs.search", "fs.write", "github.readRepo", "github.openPR"],
    permissions: ["fs:read", "fs:write", "github:read", "github:pr"],
  },
};

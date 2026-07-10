import type { RoleType } from "../api/types.js";

/**
 * Static catalog of the Engineering Roles. Purpose/tools/permissions mirror the real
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
export const ROLE_ORDER: RoleType[] = ["PLANNER", "ARCHITECT", "BACKEND", "FRONTEND"];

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
    tagline: "Produces a system design brief and ADRs for the requirement.",
    blurb:
      "The Architect emits a high-level design plus decision records from the requirement. Its output steers every code-writing role that follows.",
    tools: [],
    permissions: [],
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
};

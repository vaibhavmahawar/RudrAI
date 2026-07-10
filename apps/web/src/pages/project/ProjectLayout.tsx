import { NavLink, Outlet, useParams } from "react-router-dom";
import type { Project } from "../../api/types.js";
import { useProject } from "../../api/projects.js";
import { ProjectSwitcher } from "../../features/project-switcher/ProjectSwitcher.js";

const TABS = [
  { to: "overview", label: "Overview" },
  { to: "roles", label: "Roles" },
  { to: "runs", label: "Runs" },
  { to: "graph", label: "Graph" },
  { to: "eval", label: "Eval" },
  { to: "activity", label: "Activity" },
  { to: "approvals", label: "Approvals" },
  { to: "settings", label: "Settings" },
] as const;

export interface ProjectContext {
  project: Project;
}

export function ProjectLayout(): JSX.Element {
  const { projectId } = useParams<{ projectId: string }>();
  const project = useProject(projectId ?? null);

  if (project.isPending) return <div className="dash">Loading project…</div>;
  if (project.isError || !project.data)
    return (
      <div className="dash">
        <p className="form-error">This project doesn't exist or you don't have access.</p>
        <NavLink className="btn-ghost" to="/projects">
          Back to projects
        </NavLink>
      </div>
    );

  return (
    <div className="project-shell">
      <header className="project-topbar">
        <div className="project-title">
          <NavLink className="brand-mark" to="/projects">
            <span className="glyph">◆</span>
            Rudra
            <span className="sep">/</span>
          </NavLink>
          <ProjectSwitcher orgId={project.data.orgId} currentId={project.data.id} />
        </div>
        <NavLink className="btn-ghost" to="/dashboard">
          Dashboard
        </NavLink>
      </header>

      <nav className="project-tabs">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) => (isActive ? "tab tab-active" : "tab")}
          >
            {t.label}
          </NavLink>
        ))}
      </nav>

      <main className="project-content">
        <Outlet context={{ project: project.data } satisfies ProjectContext} />
      </main>
    </div>
  );
}

export function ComingSoon({ tab }: { tab: string }): JSX.Element {
  return (
    <div className="card placeholder">
      <h2 style={{ marginTop: 0 }}>{tab}</h2>
      <p style={{ color: "var(--muted)" }}>Coming in a later milestone.</p>
    </div>
  );
}

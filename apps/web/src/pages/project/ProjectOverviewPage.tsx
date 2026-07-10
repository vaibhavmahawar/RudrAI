import { Link, useOutletContext } from "react-router-dom";
import type { ProjectContext } from "./ProjectLayout.js";

export function ProjectOverviewPage(): JSX.Element {
  const { project } = useOutletContext<ProjectContext>();

  return (
    <div>
      <div className="card">
        <h1 style={{ margin: 0 }}>{project.name}</h1>
        <p style={{ color: "var(--muted)", margin: "6px 0 0" }}>
          {project.description ?? "No description yet."}
        </p>
      </div>

      <div className="card placeholder">
        <h2 style={{ marginTop: 0 }}>Describe it. Watch it build.</h2>
        <p style={{ color: "var(--muted)" }}>
          Start a run with a plain-English requirement. Rudra plans it, builds it file-by-file, and
          gives you a live preview.
        </p>
        <Link className="btn" to="../runs">
          Go to Runs
        </Link>
      </div>
    </div>
  );
}

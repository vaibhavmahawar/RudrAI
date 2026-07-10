import { useNavigate } from "react-router-dom";
import { useProjects } from "../../api/projects.js";

/** Topbar dropdown of the current org's projects; selecting routes into that project. */
export function ProjectSwitcher({
  orgId,
  currentId,
}: {
  orgId: string;
  currentId: string;
}): JSX.Element {
  const navigate = useNavigate();
  const projects = useProjects(orgId);

  return (
    <select
      className="project-switcher"
      value={currentId}
      onChange={(e) => {
        const id = e.target.value;
        if (id === "__all") navigate("/projects");
        else navigate(`/projects/${id}/overview`);
      }}
      aria-label="Switch project"
    >
      {projects.data?.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
      <option value="__all">All projects…</option>
    </select>
  );
}

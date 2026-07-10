import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useCreateProject, useProjects } from "../../api/projects.js";
import { useAuthStore } from "../../stores/authStore.js";
import { useReveal } from "../../lib/useReveal.js";
import { ApiError } from "../../api/client.js";

export function ProjectsListPage(): JSX.Element {
  const activeOrgId = useAuthStore((s) => s.activeOrgId);
  const navigate = useNavigate();
  const projects = useProjects(activeOrgId);
  const create = useCreateProject(activeOrgId ?? "");

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const createError = create.error instanceof ApiError ? create.error.message : null;

  useReveal([projects.data, showForm]);

  function onCreate(e: FormEvent): void {
    e.preventDefault();
    create.mutate(
      { name, description: description.trim() || undefined },
      {
        onSuccess: (p) => {
          setName("");
          setDescription("");
          setShowForm(false);
          navigate(`/projects/${p.id}/overview`);
        },
      },
    );
  }

  return (
    <div className="dash">
      <div className="dash-header" data-reveal>
        <div>
          <span className="page-eyebrow">Workspace</span>
          <h1 className="page-title">Projects</h1>
          <p className="page-sub">Every AI feature hangs off a project.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Link className="btn-ghost" to="/dashboard">
            Dashboard
          </Link>
          <button className="btn-inline" onClick={() => setShowForm((v) => !v)}>
            {showForm ? "Cancel" : "New project"}
          </button>
        </div>
      </div>

      {showForm && (
        <form className="card" onSubmit={onCreate}>
          <label className="field">
            <span>Name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Payments"
              minLength={2}
              maxLength={64}
              autoFocus
            />
          </label>
          <label className="field">
            <span>Description (optional)</span>
            <textarea
              value={description}
              rows={2}
              maxLength={500}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          {createError && <div className="form-error">{createError}</div>}
          <button className="btn-inline" type="submit" disabled={create.isPending || name.length < 2}>
            {create.isPending ? "Creating…" : "Create project"}
          </button>
        </form>
      )}

      {projects.isPending ? (
        <p style={{ color: "var(--muted)" }}>Loading…</p>
      ) : projects.isError ? (
        <p className="form-error">Failed to load projects.</p>
      ) : projects.data.length === 0 ? (
        <div className="card empty projects-empty">
          <div className="projects-empty-glyph">◆</div>
          <h2 style={{ margin: "0 0 6px" }}>No projects yet</h2>
          <p style={{ margin: "0 0 16px", color: "var(--muted)" }}>
            Create your first project to put your engineering roles to work.
          </p>
          {!showForm && (
            <button className="btn-inline" onClick={() => setShowForm(true)}>
              Create your first project
            </button>
          )}
        </div>
      ) : (
        <div className="project-grid">
          {projects.data.map((p, i) => (
            <Link
              key={p.id}
              className="project-card"
              to={`/projects/${p.id}/overview`}
              data-reveal
              style={{ ["--reveal-delay" as string]: `${i * 55}ms` }}
            >
              <span className="project-card-avatar">{p.name.slice(0, 1).toUpperCase()}</span>
              <div className="project-card-name">{p.name}</div>
              <div className="project-card-slug">{p.slug}</div>
              {p.description && <div className="project-card-desc">{p.description}</div>}
              <span className="project-card-open">Open →</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

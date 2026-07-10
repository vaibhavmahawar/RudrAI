import { useState, type FormEvent } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { useDeleteProject, useUpdateProject } from "../../api/projects.js";
import { useAuthStore } from "../../stores/authStore.js";
import { ApiError } from "../../api/client.js";
import { RepositoriesSection } from "../../features/repositories/RepositoriesSection.js";
import { IntegrationsSection } from "../../features/integrations/IntegrationsSection.js";
import type { ProjectContext } from "./ProjectLayout.js";

export function ProjectSettingsPage(): JSX.Element {
  const { project } = useOutletContext<ProjectContext>();
  const navigate = useNavigate();
  const memberships = useAuthStore((s) => s.memberships);

  const role = memberships.find((m) => m.orgId === project.orgId)?.role;
  const canDelete = role === "OWNER" || role === "ADMIN";

  const update = useUpdateProject(project);
  const remove = useDeleteProject(project);

  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");

  const updateError = update.error instanceof ApiError ? update.error.message : null;

  function onSave(e: FormEvent): void {
    e.preventDefault();
    update.mutate({ name, description: description.trim() === "" ? null : description });
  }

  function onDelete(): void {
    if (!window.confirm(`Delete "${project.name}"? This can't be undone from the UI.`)) return;
    remove.mutate(undefined, { onSuccess: () => navigate("/projects") });
  }

  return (
    <div>
      <div className="card">
        <h2 style={{ marginTop: 0, fontSize: 16 }}>Project details</h2>
        <form onSubmit={onSave}>
          <label className="field">
            <span>Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={64} />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea
              value={description}
              rows={3}
              maxLength={500}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          {updateError && <div className="form-error">{updateError}</div>}
          <button className="btn-inline" type="submit" disabled={update.isPending}>
            {update.isPending ? "Saving…" : "Save changes"}
          </button>
          {update.isSuccess && <span className="saved-hint">Saved</span>}
        </form>
      </div>

      <RepositoriesSection projectId={project.id} canManage={canDelete} />
      <IntegrationsSection projectId={project.id} canManage={canDelete} />

      {canDelete && (
        <div className="card danger-zone">
          <h2 style={{ marginTop: 0, fontSize: 16 }}>Danger zone</h2>
          <p style={{ color: "var(--muted)", margin: "0 0 12px" }}>
            Soft-deletes the project. The record is retained but hidden from all views.
          </p>
          {remove.error instanceof ApiError && (
            <div className="form-error">{remove.error.message}</div>
          )}
          <button className="btn-danger" onClick={onDelete} disabled={remove.isPending}>
            {remove.isPending ? "Deleting…" : "Delete project"}
          </button>
        </div>
      )}
    </div>
  );
}

import { useState, type FormEvent } from "react";
import {
  useConnectRepository,
  useRemoveRepository,
  useRepositories,
  useValidateRepository,
} from "../../api/repositories.js";
import { ApiError } from "../../api/client.js";

export function RepositoriesSection({
  projectId,
  canManage,
}: {
  projectId: string;
  canManage: boolean;
}): JSX.Element {
  const repos = useRepositories(projectId);
  const connect = useConnectRepository(projectId);
  const remove = useRemoveRepository(projectId);
  const validate = useValidateRepository(projectId);

  const [url, setUrl] = useState("");
  const [branch, setBranch] = useState("");
  const [status, setStatus] = useState<Record<string, { ok: boolean; text: string }>>({});

  const connectError = connect.error instanceof ApiError ? connect.error.message : null;

  function onValidate(repositoryId: string): void {
    validate.mutate(
      { repositoryId },
      {
        onSuccess: (res) =>
          setStatus((s) => ({
            ...s,
            [repositoryId]: { ok: true, text: `validated ✓ · ${res.github.defaultBranch}` },
          })),
        onError: (err) =>
          setStatus((s) => ({
            ...s,
            [repositoryId]: {
              ok: false,
              text: err instanceof ApiError ? err.message : "Validation failed",
            },
          })),
      },
    );
  }

  function onConnect(e: FormEvent): void {
    e.preventDefault();
    if (!url) return;
    connect.mutate(
      { url, defaultBranch: branch.trim() || undefined },
      {
        onSuccess: () => {
          setUrl("");
          setBranch("");
        },
      },
    );
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0, fontSize: 16 }}>Repositories</h2>

      <form className="add-member-row" onSubmit={onConnect} style={{ marginBottom: 14 }}>
        <input
          type="url"
          placeholder="https://github.com/acme/api"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          aria-label="Repository URL"
        />
        <input
          placeholder="main"
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
          aria-label="Default branch"
          style={{ maxWidth: 120 }}
        />
        <button className="btn-inline" type="submit" disabled={connect.isPending || !url}>
          {connect.isPending ? "Connecting…" : "Connect"}
        </button>
      </form>
      {connectError && <div className="form-error">{connectError}</div>}

      {repos.isPending ? (
        <p style={{ color: "var(--muted)" }}>Loading…</p>
      ) : repos.isError ? (
        <p className="form-error">Failed to load repositories.</p>
      ) : repos.data.length === 0 ? (
        <p style={{ color: "var(--muted)", margin: 0 }}>No repositories connected yet.</p>
      ) : (
        <table className="members-table">
          <tbody>
            {repos.data.map((r) => {
              const st = status[r.id];
              return (
                <tr key={r.id}>
                  <td>
                    <div className="member-name">{r.url}</div>
                    <div className="member-email">
                      {r.defaultBranch}
                      {r.lastSyncedAt
                        ? ` · validated ${new Date(r.lastSyncedAt).toLocaleString()}`
                        : " · not validated"}
                    </div>
                    {st && (
                      <div className={st.ok ? "saved-hint" : "form-error"} style={{ marginTop: 4 }}>
                        {st.text}
                      </div>
                    )}
                  </td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    <button
                      className="btn-inline"
                      disabled={validate.isPending}
                      onClick={() => onValidate(r.id)}
                    >
                      {validate.isPending && validate.variables?.repositoryId === r.id
                        ? "Validating…"
                        : "Validate"}
                    </button>
                    {canManage && (
                      <button
                        className="btn-danger"
                        style={{ marginLeft: 8 }}
                        disabled={remove.isPending}
                        onClick={() => remove.mutate({ repositoryId: r.id })}
                      >
                        Disconnect
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

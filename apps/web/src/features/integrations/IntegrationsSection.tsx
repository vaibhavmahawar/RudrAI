import { useState, type FormEvent } from "react";
import {
  useIntegrations,
  useRemoveIntegration,
  useSetIntegration,
} from "../../api/integrations.js";
import { ApiError } from "../../api/client.js";

export function IntegrationsSection({
  projectId,
  canManage,
}: {
  projectId: string;
  canManage: boolean;
}): JSX.Element {
  const integrations = useIntegrations(projectId);
  const setToken = useSetIntegration(projectId);
  const removeToken = useRemoveIntegration(projectId);
  const [token, setTokenValue] = useState("");

  const github = integrations.data?.find((i) => i.provider === "GITHUB") ?? null;
  const setError = setToken.error instanceof ApiError ? setToken.error.message : null;

  function onSubmit(e: FormEvent): void {
    e.preventDefault();
    if (!token) return;
    setToken.mutate({ token }, { onSuccess: () => setTokenValue("") });
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0, fontSize: 16 }}>GitHub integration</h2>

      {integrations.isPending ? (
        <p style={{ color: "var(--muted)" }}>Loading…</p>
      ) : (
        <p style={{ color: "var(--muted)", marginTop: 0 }}>
          {github ? (
            <>
              Token configured: <code>••••{github.last4 ?? "????"}</code> · updated{" "}
              {new Date(github.updatedAt).toLocaleDateString()}
            </>
          ) : (
            "No token configured."
          )}
        </p>
      )}

      {canManage ? (
        <>
          <form className="add-member-row" onSubmit={onSubmit}>
            <input
              type="password"
              placeholder={github ? "Rotate token (paste new)" : "ghp_… personal access token"}
              value={token}
              onChange={(e) => setTokenValue(e.target.value)}
              aria-label="GitHub token"
              autoComplete="off"
            />
            <button className="btn-inline" type="submit" disabled={setToken.isPending || !token}>
              {setToken.isPending ? "Saving…" : github ? "Rotate" : "Save token"}
            </button>
          </form>
          {setError && <div className="form-error">{setError}</div>}
          {github && (
            <button
              className="btn-danger"
              style={{ marginTop: 10 }}
              disabled={removeToken.isPending}
              onClick={() => removeToken.mutate()}
            >
              Remove token
            </button>
          )}
        </>
      ) : (
        <p style={{ color: "var(--muted)", fontSize: 13, margin: 0 }}>
          Only admins can manage credentials.
        </p>
      )}
    </div>
  );
}

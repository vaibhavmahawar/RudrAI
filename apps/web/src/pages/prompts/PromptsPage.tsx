import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  useActivatePrompt,
  useCreatePrompt,
  usePromptKeys,
  usePromptVersions,
  useRenderPrompt,
} from "../../api/prompts.js";
import { ApiError } from "../../api/client.js";
import { useReveal } from "../../lib/useReveal.js";
import type { RoleType } from "../../api/types.js";

const ROLE_TYPES: RoleType[] = [
  "PLANNER",
  "ARCHITECT",
  "BACKEND",
  "FRONTEND",
  "QA",
  "SECURITY",
  "DOCS",
  "DEVOPS",
];

/** Parse a `name=value` textarea into a flat map (ignores blank lines / leading '#'). */
function parseVars(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
}

/** Detect `{{ var }}` placeholders in prompt content, de-duplicated in order. */
function detectVars(content: string): string[] {
  const found = new Set<string>();
  const re = /\{\{\s*([\w.]+)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    if (m[1]) found.add(m[1]);
  }
  return [...found];
}

export function PromptsPage(): JSX.Element {
  const keys = usePromptKeys();
  const [selected, setSelected] = useState<string | null>(null);
  const versions = usePromptVersions(selected);
  const activate = useActivatePrompt();

  const active = useMemo(() => versions.data?.find((v) => v.isActive) ?? null, [versions.data]);

  useReveal([keys.data, selected, versions.data]);

  const keyCount = keys.data?.length ?? 0;

  return (
    <div className="dash prompts">
      <header className="prompts-head" data-reveal>
        <div>
          <span className="page-eyebrow">Prompt registry</span>
          <h1 className="page-title">Prompt Registry</h1>
          <p className="page-sub">
            Versioned, append-only templates. Editing appends a new version — history is never lost.
          </p>
        </div>
        <Link className="btn-ghost" to="/dashboard">
          Dashboard
        </Link>
      </header>

      <div className="prompts-grid" data-reveal>
        <aside className="panel prompt-rail">
          <div className="prompt-rail-head">
            <span className="prompt-rail-title">Keys</span>
            <span className="prompt-count">{keyCount}</span>
          </div>
          {keys.isPending ? (
            <p className="muted-line">Loading…</p>
          ) : keys.isError ? (
            <p className="form-error">Failed to load prompts.</p>
          ) : keyCount === 0 ? (
            <div className="prompt-empty">
              <span className="prompt-empty-glyph">{"{ }"}</span>
              <p className="prompt-empty-title">No prompts yet</p>
              <p className="prompt-empty-sub">
                Author your first template with the composer. Use{" "}
                <code>{"{{variables}}"}</code> for dynamic values.
              </p>
            </div>
          ) : (
            <ul className="prompt-key-list">
              {keys.data.map((k) => (
                <li key={k.key}>
                  <button
                    className={`prompt-key${selected === k.key ? " is-active" : ""}`}
                    onClick={() => setSelected(k.key)}
                  >
                    <span className="prompt-key-top">
                      <span className="prompt-key-name">{k.key}</span>
                      {k.roleType && <span className="prompt-key-role">{k.roleType}</span>}
                    </span>
                    <span className="prompt-key-meta">
                      active v{k.activeVersion ?? "—"} · {k.versionCount} version
                      {k.versionCount === 1 ? "" : "s"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section className="prompts-main">
          {selected && active ? (
            <div className="prompt-editor" data-reveal>
              <div className="prompt-editor-bar">
                <span className="dot r" />
                <span className="dot y" />
                <span className="dot g" />
                <span className="prompt-editor-name">
                  {selected} <span className="muted-line">· active v{active.version}</span>
                </span>
                {active.roleType && <span className="role-badge">{active.roleType}</span>}
              </div>
              <pre className="prompt-code">{active.content}</pre>
              {active.variables.length > 0 && (
                <div className="prompt-varbar">
                  <span className="muted-line">Variables</span>
                  {active.variables.map((v) => (
                    <code key={v} className="var-chip">{`{{${v}}}`}</code>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="prompt-hint panel" data-reveal>
              <span className="prompt-hint-glyph">❯_</span>
              <div>
                <p className="prompt-hint-title">
                  {keyCount === 0 ? "Start your prompt library" : "Select a key to inspect it"}
                </p>
                <p className="muted-line" style={{ margin: 0 }}>
                  {keyCount === 0
                    ? "Compose a template below. Every save is a new immutable version you can activate or roll back."
                    : "Pick a key on the left to see its active content and version history."}
                </p>
              </div>
            </div>
          )}

          {selected && versions.data && versions.data.length > 0 && (
            <div className="panel" data-reveal>
              <h2 className="panel-h">Version history</h2>
              <ul className="version-list">
                {versions.data.map((v) => (
                  <li key={v.id} className={`version-row${v.isActive ? " is-active" : ""}`}>
                    <span className="version-badge">v{v.version}</span>
                    <span className="version-date">{new Date(v.createdAt).toLocaleString()}</span>
                    {v.isActive ? (
                      <span className="saved-hint">active</span>
                    ) : (
                      <button
                        className="btn-inline"
                        disabled={activate.isPending}
                        onClick={() => activate.mutate({ key: v.key, version: v.version })}
                      >
                        Activate
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {selected && active && <RenderPreview promptKey={selected} />}

          <NewVersionForm onCreated={(k) => setSelected(k)} />
        </section>
      </div>
    </div>
  );
}

function RenderPreview({ promptKey }: { promptKey: string }): JSX.Element {
  const render = useRenderPrompt();
  const [vars, setVars] = useState("");

  const missing = render.error instanceof ApiError ? render.error.fieldErrors() : null;

  function onRender(e: FormEvent): void {
    e.preventDefault();
    render.mutate({ key: promptKey, variables: parseVars(vars) });
  }

  return (
    <form className="panel" onSubmit={onRender} data-reveal>
      <h2 className="panel-h">Render preview</h2>
      <label className="field">
        <span>Variables (one per line, name=value)</span>
        <textarea
          value={vars}
          rows={3}
          className="mono"
          placeholder={"name=Ada\nrepo=acme/api"}
          onChange={(e) => setVars(e.target.value)}
        />
      </label>
      <button className="btn-inline" type="submit" disabled={render.isPending}>
        {render.isPending ? "Rendering…" : "Render"}
      </button>
      {render.data && (
        <div className="prompt-editor" style={{ marginTop: 14 }}>
          <div className="prompt-editor-bar">
            <span className="dot r" />
            <span className="dot y" />
            <span className="dot g" />
            <span className="prompt-editor-name">rendered output</span>
          </div>
          <pre className="prompt-code">{render.data.rendered}</pre>
        </div>
      )}
      {render.error instanceof ApiError && (
        <div className="form-error" style={{ marginTop: 8 }}>
          {missing && Object.keys(missing).length > 0
            ? `Missing variables: ${Object.keys(missing).join(", ")}`
            : render.error.message}
        </div>
      )}
    </form>
  );
}

function NewVersionForm({ onCreated }: { onCreated: (key: string) => void }): JSX.Element {
  const create = useCreatePrompt();
  const [key, setKey] = useState("");
  const [roleType, setRoleType] = useState<RoleType | "">("");
  const [content, setContent] = useState("");

  const createError = create.error instanceof ApiError ? create.error.message : null;
  const detected = useMemo(() => detectVars(content), [content]);

  function onSubmit(e: FormEvent): void {
    e.preventDefault();
    create.mutate(
      { key: key.trim(), roleType: roleType || undefined, content },
      {
        onSuccess: (created) => {
          onCreated(created.key);
          setContent("");
        },
      },
    );
  }

  return (
    <form className="panel composer" onSubmit={onSubmit} data-reveal>
      <div className="composer-head">
        <h2 className="panel-h" style={{ margin: 0 }}>
          Compose version
        </h2>
        <span className="muted-line">append-only</span>
      </div>
      <p className="muted-line" style={{ margin: "2px 0 14px" }}>
        Reuse a key to append a version, or enter a new one. Use{" "}
        <code>{"{{variable}}"}</code> placeholders.
      </p>
      <div className="composer-row">
        <input
          className="composer-key"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="backend.implement"
          aria-label="Prompt key"
        />
        <select value={roleType} onChange={(e) => setRoleType(e.target.value as RoleType | "")}>
          <option value="">No role</option>
          {ROLE_TYPES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>

      <div className="prompt-editor composer-editor">
        <div className="prompt-editor-bar">
          <span className="dot r" />
          <span className="dot y" />
          <span className="dot g" />
          <span className="prompt-editor-name">content</span>
          <span className="composer-count">{content.length}/20000</span>
        </div>
        <textarea
          className="composer-textarea mono"
          value={content}
          rows={7}
          maxLength={20000}
          placeholder="You are the Backend engineer. Implement {{requirement}}…"
          onChange={(e) => setContent(e.target.value)}
        />
      </div>

      <div className="prompt-varbar">
        <span className="muted-line">Detected</span>
        {detected.length === 0 ? (
          <span className="muted-line">no variables yet</span>
        ) : (
          detected.map((v) => (
            <code key={v} className="var-chip">{`{{${v}}}`}</code>
          ))
        )}
      </div>

      {createError && <div className="form-error">{createError}</div>}
      <button
        className="btn-inline composer-save"
        type="submit"
        disabled={create.isPending || !key.trim() || !content.trim()}
      >
        {create.isPending ? "Saving…" : "Save version"}
      </button>
    </form>
  );
}

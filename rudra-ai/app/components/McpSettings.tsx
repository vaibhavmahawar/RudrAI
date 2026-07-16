"use client";

import { useEffect, useMemo, useState } from "react";

type ServerInfo = {
  name: string;
  type: "http" | "sse" | "stdio";
  disabled: boolean;
  tools: string[];
  error?: string;
};

type ServerSelection = { enabled?: boolean; tools?: string[] };
export type ProjectMcpSelection = Record<string, ServerSelection>;

type LocalSel = { enabled: boolean; tools: string[] | null }; // null = all tools

function initSelection(
  servers: ServerInfo[],
  saved: ProjectMcpSelection | null,
): Record<string, LocalSel> {
  const out: Record<string, LocalSel> = {};
  for (const s of servers) {
    const cfg = saved?.[s.name];
    out[s.name] = {
      // Opt-in per project: off unless this project explicitly enabled it.
      enabled: cfg?.enabled ?? false,
      tools: cfg?.tools ?? null,
    };
  }
  return out;
}

export function McpSettings({
  projectId,
  initialConfig,
  onClose,
  onSaved,
}: {
  projectId: string;
  initialConfig: ProjectMcpSelection | null;
  onClose: () => void;
  onSaved: (config: ProjectMcpSelection) => void;
}) {
  const [servers, setServers] = useState<ServerInfo[] | null>(null);
  const [sel, setSel] = useState<Record<string, LocalSel>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/mcp/servers");
      if (!res.ok) {
        setServers([]);
        return;
      }
      const data = (await res.json()) as { servers: ServerInfo[] };
      setServers(data.servers);
      setSel(initSelection(data.servers, initialConfig));
    })();
  }, [initialConfig]);

  const activeCount = useMemo(
    () =>
      (servers ?? []).filter((s) => !s.disabled && !s.error && sel[s.name]?.enabled)
        .length,
    [servers, sel],
  );

  function toggleServer(name: string) {
    setSel((prev) => ({
      ...prev,
      [name]: { ...prev[name], enabled: !prev[name].enabled },
    }));
  }

  function toggleTool(server: ServerInfo, tool: string) {
    setSel((prev) => {
      const cur = prev[server.name];
      const current = cur.tools ?? server.tools; // null means "all"
      const has = current.includes(tool);
      const next = has
        ? current.filter((t) => t !== tool)
        : [...current, tool];
      // Normalize back to null when every tool is selected.
      const normalized =
        next.length === server.tools.length &&
        server.tools.every((t) => next.includes(t))
          ? null
          : next;
      return { ...prev, [server.name]: { ...cur, tools: normalized } };
    });
  }

  async function save() {
    setSaving(true);
    const config: ProjectMcpSelection = {};
    for (const [name, s] of Object.entries(sel)) {
      config[name] = {
        enabled: s.enabled,
        ...(s.tools ? { tools: s.tools } : {}),
      };
    }
    await fetch(`/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mcpConfig: config }),
    }).catch(() => {});
    setSaving(false);
    onSaved(config);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-low shadow-2xl">
        <header className="flex items-center justify-between border-b border-outline-variant px-5 py-4">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined !text-[20px] text-primary">
              extension
            </span>
            <div>
              <h2 className="text-body-base font-semibold text-on-surface">
                MCP Tools
              </h2>
              <p className="text-[11px] text-on-surface-variant">
                Choose which external tools this project's agent can use
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-container-high"
          >
            <span className="material-symbols-outlined !text-[20px]">close</span>
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {servers === null && (
            <div className="flex items-center justify-center gap-2 py-10 text-on-surface-variant">
              <span className="material-symbols-outlined animate-spin !text-[18px]">
                progress_activity
              </span>
              <span className="text-label-sm">Connecting to servers…</span>
            </div>
          )}

          {servers?.length === 0 && (
            <div className="rounded-xl border border-dashed border-outline-variant p-6 text-center">
              <p className="text-label-sm text-on-surface">
                No MCP servers configured.
              </p>
              <p className="mt-1 text-[11px] text-on-surface-variant">
                Copy{" "}
                <code className="rounded bg-surface-container-high px-1">
                  mcp.servers.example.json
                </code>{" "}
                to{" "}
                <code className="rounded bg-surface-container-high px-1">
                  mcp.servers.json
                </code>
                , enable a server, then restart.
              </p>
            </div>
          )}

          <div className="space-y-2">
            {servers?.map((s) => {
              const state = sel[s.name];
              const unavailable = s.disabled || !!s.error;
              const allowedTools = state?.tools ?? s.tools;
              return (
                <div
                  key={s.name}
                  className="rounded-xl border border-outline-variant bg-surface-container"
                >
                  <div className="flex items-center gap-3 px-3 py-2.5">
                    <button
                      onClick={() => !unavailable && toggleServer(s.name)}
                      disabled={unavailable}
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                        state?.enabled && !unavailable
                          ? "bg-primary"
                          : "bg-surface-container-highest"
                      } disabled:opacity-40`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                          state?.enabled && !unavailable
                            ? "translate-x-4"
                            : "translate-x-0.5"
                        }`}
                      />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-label-sm font-semibold text-on-surface">
                          {s.name}
                        </span>
                        <span className="rounded bg-surface-container-highest px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-on-surface-variant">
                          {s.type}
                        </span>
                      </div>
                      <p className="truncate text-[10px] text-on-surface-variant">
                        {s.disabled
                          ? "Disabled in config"
                          : s.error
                            ? `Error: ${s.error}`
                            : `${s.tools.length} tool${s.tools.length === 1 ? "" : "s"}${
                                state?.tools
                                  ? ` · ${allowedTools.length} allowed`
                                  : ""
                              }`}
                      </p>
                    </div>
                    {!unavailable && s.tools.length > 0 && (
                      <button
                        onClick={() =>
                          setExpanded((p) => ({ ...p, [s.name]: !p[s.name] }))
                        }
                        className="rounded-lg p-1 text-on-surface-variant hover:bg-surface-container-high"
                      >
                        <span className="material-symbols-outlined !text-[18px]">
                          {expanded[s.name] ? "expand_less" : "expand_more"}
                        </span>
                      </button>
                    )}
                  </div>

                  {expanded[s.name] && !unavailable && (
                    <div className="border-t border-outline-variant px-3 py-2">
                      {s.tools.map((t) => {
                        const on = allowedTools.includes(t);
                        return (
                          <label
                            key={t}
                            className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[11px] ${
                              state?.enabled
                                ? "text-on-surface hover:bg-surface-container-high"
                                : "text-on-surface-variant opacity-50"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={on}
                              disabled={!state?.enabled}
                              onChange={() => toggleTool(s, t)}
                              className="accent-primary"
                            />
                            <span className="font-code-base">{t}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <footer className="flex items-center justify-between border-t border-outline-variant px-5 py-3">
          <span className="text-[11px] text-on-surface-variant">
            {activeCount} server{activeCount === 1 ? "" : "s"} active
          </span>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-label-sm text-on-surface-variant hover:bg-surface-container-high"
            >
              Cancel
            </button>
            <button
              onClick={save}
              disabled={saving || servers === null}
              className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-label-sm font-semibold text-on-primary transition-transform active:scale-95 disabled:opacity-40"
            >
              {saving && (
                <span className="material-symbols-outlined animate-spin !text-[16px]">
                  progress_activity
                </span>
              )}
              Save
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

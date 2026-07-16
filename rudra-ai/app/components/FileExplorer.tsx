"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

function fileIcon(path: string): { icon: string; color: string } {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "tsx" || ext === "jsx")
    return { icon: "data_object", color: "text-primary" };
  if (ext === "ts" || ext === "js" || ext === "mjs")
    return { icon: "data_object", color: "text-secondary" };
  if (ext === "json")
    return { icon: "description", color: "text-on-surface-variant" };
  if (ext === "css" || ext === "scss")
    return { icon: "brush", color: "text-primary-container" };
  if (ext === "md")
    return { icon: "article", color: "text-on-surface-variant" };
  if (ext === "html")
    return { icon: "code", color: "text-tertiary" };
  return { icon: "insert_drive_file", color: "text-on-surface-variant" };
}

function gitBadge(code?: string): { label: string; color: string } | null {
  if (!code) return null;
  if (code.startsWith("?")) return { label: "U", color: "text-green-500" };
  if (code.includes("D")) return { label: "D", color: "text-red-500" };
  if (code.includes("A")) return { label: "A", color: "text-green-500" };
  if (code.includes("R")) return { label: "R", color: "text-blue-400" };
  if (code.includes("M")) return { label: "M", color: "text-amber-500" };
  return { label: code[0], color: "text-on-surface-variant" };
}

export function FileExplorer({
  workspaceId,
  busy,
}: {
  workspaceId: string;
  busy: boolean;
}) {
  const [files, setFiles] = useState<string[]>([]);
  const [gitStatuses, setGitStatuses] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async () => {
    const ws = encodeURIComponent(workspaceId);
    try {
      const res = await fetch(`/api/workspace/files?ws=${ws}`);
      const data = (await res.json()) as { files?: string[] };
      setFiles((data.files ?? []).filter((f) => !f.endsWith("/")));
    } catch {
      /* ignore transient errors while the agent writes */
    }
    try {
      const res = await fetch(`/api/workspace/git?ws=${ws}`);
      const data = (await res.json()) as { statuses?: Record<string, string> };
      setGitStatuses(data.statuses ?? {});
    } catch {
      /* git status is best-effort */
    }
  }, [workspaceId]);

  const openFile = useCallback(
    async (path: string, opts?: { keepDirty?: boolean }) => {
      setSelected(path);
      try {
        const res = await fetch(
          `/api/workspace/file?ws=${encodeURIComponent(workspaceId)}&path=${encodeURIComponent(path)}`,
        );
        if (!res.ok) {
          setContent("// (could not read file)");
          return;
        }
        const data = (await res.json()) as { content?: string };
        setContent(data.content ?? "");
        if (!opts?.keepDirty) setDirty(false);
      } catch {
        setContent("// (error reading file)");
      }
    },
    [workspaceId],
  );

  const save = useCallback(async () => {
    if (!selected || saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/workspace/file", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ws: workspaceId, path: selected, content }),
      });
      if (res.ok) setDirty(false);
    } catch {
      /* keep dirty so the user can retry */
    } finally {
      setSaving(false);
    }
  }, [selected, saving, workspaceId, content]);

  useEffect(() => {
    refresh();
    if (!busy) return;
    const id = setInterval(refresh, 1200);
    return () => clearInterval(id);
  }, [busy, refresh]);

  useEffect(() => {
    // While the agent is working, keep the open file fresh — but never
    // overwrite unsaved local edits.
    if (!selected || !busy || dirty) return;
    const id = setInterval(() => openFile(selected), 1500);
    return () => clearInterval(id);
  }, [selected, busy, dirty, openFile]);

  // Auto-grow the editor so the gutter and text stay aligned as content changes.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${ta.scrollHeight}px`;
  }, [content, selected]);

  const lineCount = useMemo(
    () => Math.max(content.split("\n").length, 1),
    [content],
  );

  const visibleFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.toLowerCase().includes(q));
  }, [files, query]);

  return (
    <div className="flex min-h-0 flex-1">
      {/* Explorer column */}
      <div className="flex w-56 shrink-0 flex-col border-r border-outline-variant bg-surface-container-low py-3">
        <div className="mb-2 flex items-center justify-between px-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
            Explorer
          </span>
          <button
            type="button"
            title="Search files"
            onClick={() => {
              setShowSearch((s) => {
                const next = !s;
                if (!next) setQuery("");
                else setTimeout(() => searchRef.current?.focus(), 0);
                return next;
              });
            }}
            className={`material-symbols-outlined !text-[16px] transition-colors ${
              showSearch ? "text-primary" : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            search
          </button>
        </div>
        {showSearch && (
          <div className="mb-2 px-3">
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  setShowSearch(false);
                }
              }}
              placeholder="Filter files…"
              className="w-full rounded-md border border-outline-variant bg-surface-container-high px-2 py-1 font-code-base text-[12px] text-on-surface outline-none placeholder:text-on-surface-variant/50 focus:border-primary"
            />
          </div>
        )}
        <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
          {files.length === 0 && (
            <li className="px-4 py-1 text-xs text-on-surface-variant opacity-60">
              No files yet
            </li>
          )}
          {files.length > 0 && visibleFiles.length === 0 && (
            <li className="px-4 py-1 text-xs text-on-surface-variant opacity-60">
              No matches
            </li>
          )}
          {visibleFiles.map((f) => {
            const { icon, color } = fileIcon(f);
            const active = selected === f;
            return (
              <li key={f}>
                <button
                  type="button"
                  onClick={() => openFile(f)}
                  title={f}
                  className={`flex w-full items-center gap-2 px-4 py-1 text-left transition-colors ${
                    active
                      ? "border-l-2 border-primary bg-surface-container-high text-on-surface"
                      : "text-on-surface-variant hover:bg-surface-container-high"
                  }`}
                >
                  <span className={`material-symbols-outlined !text-[16px] ${color}`}>
                    {icon}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-code-base text-[12px]">
                    {f.split("/").pop()}
                  </span>
                  {(() => {
                    const badge = gitBadge(gitStatuses[f]);
                    return badge ? (
                      <span
                        title={`git: ${gitStatuses[f]}`}
                        className={`shrink-0 font-code-base text-[10px] font-bold ${badge.color}`}
                      >
                        {badge.label}
                      </span>
                    ) : null;
                  })()}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Editor */}
      <div className="flex min-w-0 flex-1 flex-col bg-editor-bg">
        {selected ? (
          <>
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-outline-variant bg-surface-container-low">
              <div className="flex h-full items-center gap-2 border-r border-outline-variant bg-editor-bg px-4 text-[11px] font-medium text-on-surface">
                <span
                  className={`material-symbols-outlined !text-[14px] ${fileIcon(selected).color}`}
                >
                  {fileIcon(selected).icon}
                </span>
                {selected.split("/").pop()}
                {dirty && (
                  <span
                    title="Unsaved changes"
                    className="ml-1 h-1.5 w-1.5 rounded-full bg-primary"
                  />
                )}
              </div>
              <button
                type="button"
                onClick={save}
                disabled={!dirty || saving}
                className="mr-2 flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-on-surface-variant transition-colors enabled:hover:bg-surface-container-high enabled:hover:text-on-surface disabled:opacity-40"
              >
                <span className="material-symbols-outlined !text-[14px]">
                  save
                </span>
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
            <div className="flex min-h-0 flex-1 overflow-auto pt-3">
              <div className="w-12 shrink-0 select-none pr-2 text-right font-code-base text-[11px] leading-5 text-on-surface-variant/30">
                {Array.from({ length: lineCount }, (_, i) => (
                  <div key={i}>{i + 1}</div>
                ))}
              </div>
              <textarea
                ref={taRef}
                value={content}
                spellCheck={false}
                onChange={(e) => {
                  setContent(e.target.value);
                  setDirty(true);
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                    e.preventDefault();
                    save();
                  }
                }}
                className="min-w-0 flex-1 resize-none overflow-hidden whitespace-pre bg-transparent px-4 font-code-base text-code-base leading-5 text-on-surface outline-none"
              />
            </div>
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-on-surface-variant">
            <span className="material-symbols-outlined !text-[32px] opacity-40">
              description
            </span>
            <span className="text-sm opacity-70">
              Select a file to view its contents
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

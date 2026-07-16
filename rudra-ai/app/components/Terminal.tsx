"use client";

import { useEffect, useRef } from "react";

function lineClass(line: string): string {
  const l = line.toLowerCase();
  if (/(error|failed|✕|⨯|cannot|not found)/.test(l)) return "text-error";
  if (/(success|compiled|ready|event|✓|done|listening)/.test(l))
    return "text-[#22c55e]";
  if (/(warn|wait|compiling)/.test(l)) return "text-on-surface-variant/60";
  return "text-on-surface-variant/90";
}

export function Terminal({
  logs,
  running,
}: {
  logs: string[];
  running: boolean;
}) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [logs]);

  return (
    <div className="flex h-48 shrink-0 flex-col border-t border-outline-variant bg-editor-bg">
      <div className="flex items-center justify-between border-b border-outline-variant bg-surface-container-low px-4 py-2">
        <div className="flex items-center gap-4">
          <span className="text-[10px] font-bold uppercase tracking-widest text-on-surface">
            Terminal
          </span>
          <span className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant opacity-30">
            Output
          </span>
          <span className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant opacity-30">
            Debug Console
          </span>
        </div>
        <span
          className={`flex items-center gap-1.5 text-[10px] font-medium ${
            running ? "text-[#22c55e]" : "text-on-surface-variant opacity-50"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              running ? "animate-pulse bg-[#22c55e]" : "bg-outline"
            }`}
          />
          {running ? "Running" : "Idle"}
        </span>
      </div>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-4 font-code-base text-code-base">
        {logs.length === 0 ? (
          <div className="flex items-center gap-1 text-on-surface-variant/60">
            <span className="text-primary">$</span>
            <span>Run the app to see terminal output…</span>
          </div>
        ) : (
          logs.map((line, i) => (
            <div key={i} className={`whitespace-pre-wrap ${lineClass(line)}`}>
              {line}
            </div>
          ))
        )}
        {running && (
          <div className="flex items-center gap-1">
            <span className="text-primary">➜</span>
            <span className="inline-block h-4 w-1.5 animate-pulse bg-primary-container" />
          </div>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
}

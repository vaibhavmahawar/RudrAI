"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { FileExplorer } from "./FileExplorer";
import { Terminal } from "./Terminal";

type PreviewStatus = "idle" | "installing" | "starting" | "running" | "error";
type PreviewMode = "web" | "device";

type PreviewState = {
  status: PreviewStatus;
  mode?: PreviewMode;
  url?: string;
  deviceUrl?: string;
  port?: number;
  error?: string;
  logs?: string[];
  runtimeError?: string;
};

const STATUS_LABEL: Record<PreviewStatus, string> = {
  idle: "Stopped",
  installing: "Building",
  starting: "Building",
  running: "Running",
  error: "Error",
};

type Device = "desktop" | "tablet" | "mobile";
const DEVICE_WIDTH: Record<Device, string> = {
  desktop: "100%",
  tablet: "768px",
  mobile: "390px",
};
const DEVICE_ICON: Record<Device, string> = {
  desktop: "desktop_windows",
  tablet: "tablet_mac",
  mobile: "smartphone",
};

export function WorkspacePanel({
  workspaceId,
  isMobile = false,
  busy,
  tab,
  onTabChange,
  onClose,
  onRequestFix,
  onErrorDetected,
  restartSignal = 0,
  autoFix,
  onAutoFixChange,
  onExport,
  exportMsg,
}: {
  workspaceId: string;
  isMobile?: boolean;
  busy: boolean;
  tab: "files" | "preview";
  onTabChange: (t: "files" | "preview") => void;
  onClose?: () => void;
  onRequestFix?: (details: string) => void;
  onErrorDetected?: (details: string, signature: string) => void;
  restartSignal?: number;
  autoFix: boolean;
  onAutoFixChange: (v: boolean) => void;
  onExport: () => void;
  exportMsg: string | null;
}) {
  const [state, setState] = useState<PreviewState>({ status: "idle" });
  const [iframeKey, setIframeKey] = useState(0);
  const [device, setDevice] = useState<Device>("desktop");
  const [qr, setQr] = useState<string | null>(null);
  const reportedRef = useRef<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/preview/status?ws=${encodeURIComponent(workspaceId)}`,
      );
      if (res.ok) setState((await res.json()) as PreviewState);
    } catch {
      /* ignore */
    }
  }, [workspaceId]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    if (state.status === "installing" || state.status === "starting") {
      const id = setInterval(fetchStatus, 1500);
      return () => clearInterval(id);
    }
    if (state.status === "running") {
      const id = setInterval(fetchStatus, 3000);
      return () => clearInterval(id);
    }
  }, [state.status, fetchStatus]);

  const busyStarting =
    state.status === "installing" || state.status === "starting";
  const running = state.status === "running";

  const start = useCallback(
    async (mode: PreviewMode = "web") => {
      setQr(null);
      setState({ status: "installing", mode });
      await fetch("/api/preview/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId, mode }),
      });
      fetchStatus();
    },
    [workspaceId, fetchStatus],
  );

  const stop = async () => {
    await fetch("/api/preview/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workspaceId }),
    });
    fetchStatus();
  };

  useEffect(() => {
    if (restartSignal > 0) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restartSignal]);

  const downloadZip = () => {
    const a = document.createElement("a");
    a.href = `/api/workspace/download?ws=${encodeURIComponent(workspaceId)}`;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const requestFix = () => {
    const headline = state.error ?? state.runtimeError ?? "unknown error";
    onRequestFix?.(
      `Error: ${headline}\n\nLogs:\n${(state.logs ?? []).join("\n")}`,
    );
  };

  const canFix =
    !!onRequestFix && (state.status === "error" || Boolean(state.runtimeError));

  useEffect(() => {
    const signature = state.error ?? state.runtimeError ?? null;
    if (!signature) {
      reportedRef.current = null;
      return;
    }
    if (signature === reportedRef.current) return;
    reportedRef.current = signature;
    onErrorDetected?.(
      `Error: ${signature}\n\nLogs:\n${(state.logs ?? []).join("\n")}`,
      signature,
    );
  }, [state.status, state.error, state.runtimeError, state.logs, onErrorDetected]);

  const deviceRunning = running && state.mode === "device";

  // Render the Expo Go QR from the exp:// URL once the device server is up.
  // (Cleared in `start`; only rendered while in device mode, so no stale flash.)
  useEffect(() => {
    if (!deviceRunning || !state.deviceUrl) return;
    let active = true;
    QRCode.toDataURL(state.deviceUrl, { width: 224, margin: 1 })
      .then((url) => {
        if (active) setQr(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [deviceRunning, state.deviceUrl]);

  const statusColor = running
    ? "bg-[#22c55e]"
    : state.status === "error"
      ? "bg-error"
      : busyStarting
        ? "animate-pulse bg-amber-500"
        : "bg-outline";

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-surface-container-lowest">
      {/* Tabs + actions header */}
      <div className="flex h-14 shrink-0 items-stretch border-b border-outline-variant bg-surface-container">
        <button
          type="button"
          onClick={() => onTabChange("files")}
          className={`relative flex flex-1 items-center justify-center gap-2 text-label-sm font-medium ${
            tab === "files"
              ? "bg-background text-primary"
              : "text-on-surface-variant hover:bg-surface-container-high"
          }`}
        >
          <span className="material-symbols-outlined !text-[18px]">
            description
          </span>
          Files
          {tab === "files" && (
            <div className="absolute bottom-0 left-0 h-0.5 w-full bg-primary" />
          )}
        </button>
        <button
          type="button"
          onClick={() => onTabChange("preview")}
          className={`relative flex flex-1 items-center justify-center gap-2 text-label-sm font-medium ${
            tab === "preview"
              ? "bg-background text-primary"
              : "text-on-surface-variant hover:bg-surface-container-high"
          }`}
        >
          <span className="material-symbols-outlined !text-[18px]">
            visibility
          </span>
          Preview
          {tab === "preview" && (
            <div className="absolute bottom-0 left-0 h-0.5 w-full bg-primary" />
          )}
        </button>
        <div className="flex items-center gap-1 px-3">
          {running || busyStarting ? (
            <button
              type="button"
              onClick={stop}
              title="Stop"
              className="rounded p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-highest"
            >
              <span className="material-symbols-outlined !text-[18px]">stop</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => start("web")}
                title={isMobile ? "Run web preview" : "Run"}
                className="rounded p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-highest"
              >
                <span className="material-symbols-outlined !text-[18px]">
                  play_arrow
                </span>
              </button>
              {isMobile && (
                <button
                  type="button"
                  onClick={() => start("device")}
                  title="Run on device (Expo Go QR)"
                  className="rounded p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-highest"
                >
                  <span className="material-symbols-outlined !text-[18px]">
                    qr_code_2
                  </span>
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={downloadZip}
            title="Download ZIP"
            className="rounded p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-highest"
          >
            <span className="material-symbols-outlined !text-[18px]">
              download
            </span>
          </button>
          <button
            type="button"
            onClick={onExport}
            title="Export to GitHub"
            className="rounded p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-highest"
          >
            <span className="material-symbols-outlined !text-[18px]">upload</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Close panel"
              className="rounded p-1.5 text-on-surface-variant transition-colors hover:bg-surface-container-highest md:hidden"
            >
              <span className="material-symbols-outlined !text-[18px]">
                close
              </span>
            </button>
          )}
        </div>
      </div>

      {exportMsg && (
        <div className="shrink-0 border-b border-outline-variant bg-surface-container-low px-4 py-1.5 text-[11px] text-on-surface-variant">
          {exportMsg}
        </div>
      )}

      {/* Body */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {tab === "files" ? (
            <FileExplorer workspaceId={workspaceId} busy={busy} />
          ) : (
            <div className="flex min-h-0 flex-1 flex-col bg-surface-container-lowest">
              {/* Preview sub-toolbar */}
              <div className="flex h-10 shrink-0 items-center gap-2 border-b border-outline-variant px-3">
                <span
                  className={`h-2 w-2 rounded-full ${statusColor}`}
                  title={STATUS_LABEL[state.status]}
                />
                <span className="text-[11px] text-on-surface-variant">
                  {STATUS_LABEL[state.status]}
                </span>
                <button
                  type="button"
                  onClick={() => setIframeKey((k) => k + 1)}
                  disabled={!running}
                  title="Refresh"
                  className="ml-2 rounded p-1 text-on-surface-variant transition-colors hover:bg-surface-container-high disabled:opacity-30"
                >
                  <span className="material-symbols-outlined !text-[16px]">
                    refresh
                  </span>
                </button>
                {state.url && (
                  <a
                    href={state.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open in browser"
                    className="rounded p-1 text-on-surface-variant transition-colors hover:bg-surface-container-high"
                  >
                    <span className="material-symbols-outlined !text-[16px]">
                      open_in_new
                    </span>
                  </a>
                )}
                <div className="ml-auto flex items-center gap-0.5 rounded-lg bg-surface-container-low p-0.5">
                  {(["desktop", "tablet", "mobile"] as Device[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDevice(d)}
                      title={d}
                      className={`rounded-md p-1 transition-colors ${
                        device === d
                          ? "bg-surface-container-high text-primary"
                          : "text-on-surface-variant hover:text-on-surface"
                      }`}
                    >
                      <span className="material-symbols-outlined !text-[16px]">
                        {DEVICE_ICON[d]}
                      </span>
                    </button>
                  ))}
                </div>
                {canFix && (
                  <button
                    type="button"
                    onClick={requestFix}
                    className="rounded-md bg-primary px-3 py-1 text-[11px] font-semibold text-on-primary transition-transform active:scale-95"
                  >
                    Fix with AI
                  </button>
                )}
              </div>

              {/* Preview content */}
              <div className="min-h-0 flex-1 overflow-auto">
                {deviceRunning ? (
                  <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-secondary-container text-on-secondary-container">
                      <span className="material-symbols-outlined !text-[18px]">
                        smartphone
                      </span>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-on-surface">
                        Run on your phone
                      </p>
                      <p className="mt-1 max-w-xs text-xs text-on-surface-variant">
                        Install <span className="font-semibold">Expo Go</span>,
                        make sure your phone is on the same Wi-Fi, and scan this
                        code.
                      </p>
                    </div>
                    {qr ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={qr}
                        alt="Expo Go QR code"
                        className="rounded-xl border border-outline-variant bg-white p-2"
                        width={224}
                        height={224}
                      />
                    ) : (
                      <div className="flex h-56 w-56 items-center justify-center rounded-xl border border-outline-variant text-on-surface-variant">
                        <span className="material-symbols-outlined animate-spin !text-[24px]">
                          progress_activity
                        </span>
                      </div>
                    )}
                    {state.deviceUrl ? (
                      <code className="select-all rounded-md bg-surface-container-high px-2 py-1 font-code-base text-[11px] text-on-surface-variant">
                        {state.deviceUrl}
                      </code>
                    ) : (
                      <p className="max-w-xs text-xs text-amber-500">
                        Couldn&apos;t determine a LAN address. Connect this
                        machine to Wi-Fi (not just Ethernet/VPN) and restart.
                      </p>
                    )}
                    <p className="max-w-xs text-[10px] text-on-surface-variant opacity-70">
                      Tip: use the web preview (▶) for a quick look without a
                      phone.
                    </p>
                  </div>
                ) : running && state.url ? (
                  <div className="flex h-full flex-col">
                    {state.runtimeError && (
                      <div className="flex items-center gap-2 border-b border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
                        <span className="font-medium">Runtime error:</span>
                        <span className="truncate font-code-base">
                          {state.runtimeError}
                        </span>
                      </div>
                    )}
                    <div className="flex min-h-0 flex-1 justify-center overflow-auto bg-surface-dim/40 p-0">
                      <iframe
                        key={iframeKey}
                        src={state.url}
                        style={{ width: DEVICE_WIDTH[device] }}
                        className={`h-full border-0 bg-white ${
                          device !== "desktop"
                            ? "my-4 rounded-xl border border-outline-variant shadow-lg"
                            : ""
                        }`}
                        title="App preview"
                      />
                    </div>
                  </div>
                ) : state.status === "error" ? (
                  <div className="flex h-full flex-col">
                    <div className="border-b border-error/40 bg-error/10 px-4 py-2 text-sm text-error">
                      {state.error ?? "Something went wrong."}
                    </div>
                    <pre className="flex-1 overflow-auto p-3 font-code-base text-code-base text-on-surface-variant">
                      {(state.logs ?? []).join("\n")}
                    </pre>
                  </div>
                ) : busyStarting ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 text-on-surface-variant">
                    <span className="h-2 w-2 animate-ping rounded-full bg-primary" />
                    <span className="text-sm">{STATUS_LABEL[state.status]}…</span>
                  </div>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-on-surface-variant">
                    <span className="material-symbols-outlined !text-[32px] opacity-40">
                      play_circle
                    </span>
                    <span className="text-sm opacity-70">
                      Run the app to preview it here.
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Shared terminal */}
        <Terminal logs={state.logs ?? []} running={running || busyStarting} />
      </div>

      {/* Auto-fix toggle footer */}
      <div className="flex shrink-0 items-center justify-between border-t border-outline-variant bg-surface-container px-4 py-1.5">
        <label className="flex items-center gap-1.5 text-[11px] text-on-surface-variant">
          <input
            type="checkbox"
            checked={autoFix}
            onChange={(e) => onAutoFixChange(e.target.checked)}
            className="accent-primary"
          />
          Auto-fix errors
        </label>
        <button
          type="button"
          onClick={onExport}
          className="rounded-md border border-outline-variant px-2.5 py-1 text-[11px] text-on-surface transition-colors hover:bg-surface-container-high"
        >
          Export to GitHub
        </button>
      </div>
    </section>
  );
}

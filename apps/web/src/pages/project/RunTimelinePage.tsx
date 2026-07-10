import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  useCancelRun,
  useRun,
  useRunSteps,
  useRunStream,
  useToolCalls,
  type ConsoleLine,
} from "../../api/runs.js";
import type { RunStep, StepStatus, ToolCall, ToolCallStatus } from "../../api/types.js";
import {
  useDownloadArchive,
  useGitHubPush,
  usePreview,
  useRepairPreview,
  useStartPreview,
  useStopPreview,
} from "../../api/preview.js";
import { statusClass } from "./RunsListPage.js";

function stepStatusClass(status: StepStatus): string {
  if (status === "SUCCEEDED") return "status-badge status-ok";
  if (status === "FAILED") return "status-badge status-err";
  if (status === "RUNNING" || status === "PENDING") return "status-badge status-live";
  return "status-badge status-muted";
}

function stepDotClass(status: StepStatus): string {
  if (status === "SUCCEEDED") return "marker-ok";
  if (status === "FAILED") return "marker-err";
  if (status === "RUNNING") return "marker-live";
  if (status === "PENDING") return "marker-pending";
  return "marker-muted";
}

function toolStatusClass(status: ToolCallStatus): string {
  if (status === "SUCCEEDED") return "status-badge status-ok";
  if (status === "FAILED" || status === "TIMEOUT") return "status-badge status-err";
  if (status === "DENIED") return "status-badge status-warn";
  return "status-badge status-live";
}

function outputText(step: RunStep): string | null {
  const out = step.output as { content?: string } | null;
  return out?.content ?? null;
}

function ToolCallRow({ call }: { call: ToolCall }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <li className="toolcall">
      <div
        className="toolcall-head"
        onClick={() => setOpen((v) => !v)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && setOpen((v) => !v)}
      >
        <span className="toolcall-name">{call.toolName}</span>
        <span className={toolStatusClass(call.status)}>{call.status}</span>
        {call.latencyMs != null && <span className="run-time">{call.latencyMs} ms</span>}
      </div>
      {open && (
        <pre className="toolcall-body">
          {JSON.stringify({ input: call.input, output: call.output, error: call.error }, null, 2)}
        </pre>
      )}
    </li>
  );
}

function NodeInspector({ step, liveText }: { step: RunStep; liveText?: string }): JSX.Element {
  const live = step.status === "RUNNING" || step.status === "PENDING";
  const calls = useToolCalls(step.id, true);
  const text = outputText(step) ?? liveText ?? null;

  return (
    <div className="inspector">
      <div className="inspector-head">
        <span className="role-badge">{step.roleType}</span>
        <span className="timeline-title">{step.title}</span>
        <span className={stepStatusClass(step.status)}>{step.status}</span>
      </div>

      {step.reasoningSummary && <p className="inspector-reasoning">{step.reasoningSummary}</p>}
      {text && <pre className="timeline-output">{text}</pre>}

      <h3 className="inspector-sub">Tool calls</h3>
      {calls.isPending && <p style={{ color: "var(--muted)" }}>Loading…</p>}
      {calls.data && calls.data.length === 0 && (
        <p style={{ color: "var(--muted)" }}>{live ? "No tool calls yet." : "No tool calls."}</p>
      )}
      <ul className="toolcall-list">
        {calls.data?.map((c) => (
          <ToolCallRow key={c.id} call={c} />
        ))}
      </ul>

      <h3 className="inspector-sub">Raw</h3>
      <pre className="timeline-inspector">
        {JSON.stringify(
          { input: step.input, output: step.output, cost: step.cost, latencyMs: step.latencyMs },
          null,
          2,
        )}
      </pre>
    </div>
  );
}

const PHASE_LABEL: Record<string, string> = {
  installing: "Installing dependencies…",
  starting: "Starting the dev server…",
  running: "Running",
  failed: "Build failed",
};

function LogTail({ logs }: { logs: string[] }): JSX.Element | null {
  if (logs.length === 0) return null;
  return (
    <pre className="preview-logs">
      {logs.join("\n")}
    </pre>
  );
}

/**
 * Preview/Run stage panel. Serves a buildless site directly, or — for build-required stacks — runs
 * the dev server (install → start → ready) and surfaces the live URL, streaming build logs while it
 * comes up. `browser` kind lists generated files when there's nothing to render.
 */
function PreviewPanel({ projectId, runId }: { projectId: string; runId: string }): JSX.Element {
  const preview = usePreview(projectId, runId);
  const start = useStartPreview(projectId, runId);
  const stop = useStopPreview(projectId, runId);
  const repair = useRepairPreview(projectId, runId);

  const state = preview.data;
  const running = state && state.status === "running" ? state : null;
  const busy = start.isPending || stop.isPending || repair.isPending;
  const building = running?.phase === "installing" || running?.phase === "starting";
  const live = running?.phase === "running";
  const failed = running?.phase === "failed";

  const stopButton = (
    <button className="btn-ghost" onClick={() => stop.mutate()} disabled={busy}>
      {stop.isPending ? "Stopping…" : running && !live ? "Cancel" : "Stop"}
    </button>
  );

  return (
    <div className="card">
      <div className="event-head">
        <h2 style={{ marginTop: 0 }}>Preview app</h2>
        {live && (
          <span className={`status-badge ${running.kind === "app" ? "status-ok" : "status-muted"}`}>
            {running.kind === "app" ? "renders" : "file browser"}
          </span>
        )}
        {building && <span className="status-badge status-live">{PHASE_LABEL[running!.phase]}</span>}
        {failed && <span className="status-badge status-err">failed</span>}
      </div>

      {!running && (
        <>
          <p style={{ color: "var(--muted)", marginTop: 0 }}>
            Launch what this run built. Buildless sites are served instantly; build-required stacks
            (React/Vite, Next.js, Express, FastAPI…) are installed and started as a live dev server.
          </p>
          <button className="btn" onClick={() => start.mutate()} disabled={busy}>
            {start.isPending ? "Starting…" : "Launch preview"}
          </button>
          {start.isError && (
            <p className="form-error">{start.error?.message ?? "Couldn't start the preview."}</p>
          )}
        </>
      )}

      {building && (
        <>
          <p style={{ marginTop: 0, color: "var(--muted)" }}>
            {PHASE_LABEL[running!.phase]} This can take a minute on first run.
          </p>
          <LogTail logs={running!.logs} />
          <div style={{ display: "flex", gap: 10, marginTop: 10 }}>{stopButton}</div>
        </>
      )}

      {live && (
        <>
          <p style={{ marginTop: 0 }}>
            Serving at{" "}
            <a href={running.url} target="_blank" rel="noreferrer">
              {running.url}
            </a>
            .
          </p>
          {running.services.length > 1 && (
            <p style={{ color: "var(--muted)", marginTop: 0 }}>
              Services:{" "}
              {running.services.map((s, i) => (
                <span key={s.name}>
                  {i > 0 && ", "}
                  <a href={s.url} target="_blank" rel="noreferrer">
                    {s.name}
                  </a>
                </span>
              ))}
            </p>
          )}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <a className="btn" href={running.url} target="_blank" rel="noreferrer">
              Open preview ↗
            </a>
            {stopButton}
          </div>
          {running.kind === "browser" && (
            <p style={{ color: "var(--muted)", marginBottom: 0, marginTop: 10 }}>
              No root <code>index.html</code>, so this lists the generated files.
            </p>
          )}
        </>
      )}

      {failed && (
        <>
          <p className="form-error" style={{ marginTop: 0 }}>
            {running.error ?? "The dev server failed to start."}
          </p>
          <LogTail logs={running.logs} />
          <p style={{ color: "var(--muted)", marginTop: 10, marginBottom: 0 }}>
            Let Rudra read this error, patch the code, and relaunch automatically.
          </p>
          <div style={{ display: "flex", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
            <button className="btn" onClick={() => repair.mutate()} disabled={busy}>
              {repair.isPending ? "Fixing…" : "Fix errors & retry"}
            </button>
            {stopButton}
          </div>
          {repair.isError && (
            <p className="form-error">{repair.error?.message ?? "Auto-fix couldn't run."}</p>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Ship the run's output: download the generated source as a .zip to run locally, or publish it to a
 * fresh GitHub repo (requires a GitHub token connected in project settings).
 */
function ExportPanel({ projectId, runId }: { projectId: string; runId: string }): JSX.Element {
  const download = useDownloadArchive(projectId, runId);
  const push = useGitHubPush(projectId, runId);
  const [repoName, setRepoName] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);

  return (
    <div className="card">
      <div className="event-head">
        <h2 style={{ marginTop: 0 }}>Ship it</h2>
      </div>
      <p style={{ color: "var(--muted)", marginTop: 0 }}>
        Take the generated project with you — download the source to run locally, or push it to a new
        GitHub repository.
      </p>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button className="btn" onClick={() => download.mutate()} disabled={download.isPending}>
          {download.isPending ? "Preparing…" : "Download .zip"}
        </button>
      </div>
      {download.isError && (
        <p className="form-error">{download.error?.message ?? "Couldn't build the archive."}</p>
      )}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginTop: 14 }}>
        <input
          className="input"
          style={{ maxWidth: 220 }}
          placeholder={`rudra-${runId.slice(-8)}`}
          value={repoName}
          onChange={(e) => setRepoName(e.target.value)}
          aria-label="New repository name"
        />
        <label style={{ display: "inline-flex", gap: 6, alignItems: "center", color: "var(--muted)" }}>
          <input
            type="checkbox"
            checked={isPrivate}
            onChange={(e) => setIsPrivate(e.target.checked)}
          />
          Private
        </label>
        <button
          className="btn-ghost"
          onClick={() => push.mutate({ name: repoName.trim() || undefined, private: isPrivate })}
          disabled={push.isPending}
        >
          {push.isPending ? "Pushing…" : "Push to GitHub"}
        </button>
      </div>
      {push.isError && (
        <p className="form-error">{push.error?.message ?? "Couldn't push to GitHub."}</p>
      )}
      {push.isSuccess && (
        <p style={{ marginBottom: 0, marginTop: 10 }}>
          Pushed to{" "}
          <a href={push.data.url} target="_blank" rel="noreferrer">
            {push.data.owner}/{push.data.repo}
          </a>
          .
        </p>
      )}
    </div>
  );
}

function LiveConsole({ log, connected }: { log: ConsoleLine[]; connected: boolean }): JSX.Element {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [log.length]);

  return (
    <div className="card">
      <div className="event-head">
        <h2 style={{ marginTop: 0 }}>Live console</h2>
        {connected && <span className="live-dot">● live</span>}
      </div>
      <div className="console">
        {log.length === 0 && <p style={{ color: "var(--muted)", margin: 0 }}>Waiting for events…</p>}
        {log.map((line) => (
          <div key={line.seq} className="console-line">
            <span className={`event-dot event-dot-${line.severity}`} aria-hidden />
            <span className="console-time">{new Date(line.at).toLocaleTimeString()}</span>
            <span className="console-text">{line.text}</span>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}

export function RunTimelinePage(): JSX.Element {
  const { runId } = useParams<{ runId: string }>();
  const id = runId ?? null;
  const run = useRun(id);
  const steps = useRunSteps(id);
  const stream = useRunStream(id);
  const cancel = useCancelRun(id ?? "");
  const [selected, setSelected] = useState<string | null>(null);

  if (run.isPending) return <div className="card">Loading run…</div>;
  if (run.isError || !run.data)
    return (
      <div className="card">
        <p className="form-error">This run doesn't exist or you don't have access.</p>
        <Link className="btn-ghost" to="..">
          Back to runs
        </Link>
      </div>
    );

  const r = run.data;
  const canCancel = r.status === "PENDING" || r.status === "RUNNING";
  const stepList = steps.data ?? [];
  const selectedStep = stepList.find((s) => s.id === selected) ?? null;

  return (
    <div>
      <div className="card">
        <Link className="btn-ghost" to=".." style={{ marginBottom: 8, display: "inline-block" }}>
          ← Runs
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className={statusClass(r.status)}>{r.status}</span>
          {stream.connected && <span className="live-dot">● live</span>}
          {canCancel && (
            <button
              className="btn-ghost"
              onClick={() => cancel.mutate()}
              disabled={cancel.isPending}
            >
              Cancel
            </button>
          )}
        </div>
        <p style={{ marginBottom: 0 }}>{r.requirement}</p>
        {stream.lastError && <p className="form-error">{stream.lastError}</p>}
        {r.status === "AWAITING_APPROVAL" && (
          <p className="approval-banner">
            This run is paused for stack &amp; plan approval.{" "}
            <Link to="../../approvals">Review in Approvals →</Link>
          </p>
        )}
      </div>

      <div className="timeline-layout">
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Timeline</h2>
          {steps.isPending && <p style={{ color: "var(--muted)" }}>Loading steps…</p>}
          {stepList.length === 0 && (
            <p style={{ color: "var(--muted)" }}>Waiting for the first step…</p>
          )}
          <ol className="timeline timeline-spine">
            {stepList.map((step, i) => {
              const isActive = selected === step.id;
              const isLive = step.status === "RUNNING";
              return (
                <li
                  key={step.id}
                  className={`timeline-node timeline-anim${isActive ? " timeline-node-active" : ""}${
                    isLive ? " timeline-node-live" : ""
                  }`}
                  style={{ animationDelay: `${i * 70}ms` }}
                >
                  <span className={`timeline-marker ${stepDotClass(step.status)}`} aria-hidden />
                  <div
                    className="timeline-head"
                    onClick={() => setSelected(isActive ? null : step.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === "Enter" && setSelected(isActive ? null : step.id)}
                  >
                    <span className="role-badge">{step.roleType}</span>
                    <span className="timeline-title">{step.title}</span>
                    <span className={stepStatusClass(step.status)}>{step.status}</span>
                    {step.latencyMs != null && (
                      <span className="run-time">{step.latencyMs} ms</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Inspector</h2>
          {selectedStep ? (
            <NodeInspector step={selectedStep} liveText={stream.liveTokens[selectedStep.id]} />
          ) : (
            <p style={{ color: "var(--muted)" }}>Select a step to inspect its output and tools.</p>
          )}
        </div>
      </div>

      <PreviewPanel projectId={r.projectId} runId={r.id} />

      <ExportPanel projectId={r.projectId} runId={r.id} />

      <LiveConsole log={stream.log} connected={stream.connected} />
    </div>
  );
}

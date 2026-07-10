import { useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import type { ApiError } from "../../api/client.js";
import { useRuns, useStartRun } from "../../api/runs.js";
import { useStacks, type StackOption } from "../../api/stacks.js";
import type { RunStatus } from "../../api/types.js";
import type { ProjectContext } from "./ProjectLayout.js";

export function statusClass(status: RunStatus): string {
  if (status === "COMPLETED" || status === "APPROVED") return "status-badge status-ok";
  if (status === "FAILED" || status === "REJECTED") return "status-badge status-err";
  if (status === "CANCELLED") return "status-badge status-muted";
  if (status === "AWAITING_APPROVAL") return "status-badge status-warn";
  if (status === "RUNNING" || status === "PENDING") return "status-badge status-live";
  return "status-badge";
}

export function RunsListPage(): JSX.Element {
  const { project } = useOutletContext<ProjectContext>();
  const runs = useRuns(project.id);
  const startRun = useStartRun(project.id);
  const stacks = useStacks();
  const [requirement, setRequirement] = useState("");
  // Default to a single, seeded, self-contained app (React+Vite) rather than "auto": auto seeds
  // nothing and lets roles diverge into an incoherent multi-service layout. A concrete stack gives
  // every run a runnable skeleton and one coherent target. This is only the starting hint — the
  // agent always proposes a stack at the approval gate, where the user confirms or changes it.
  const [stack, setStack] = useState("react_vite");

  // Group presets by category for a readable <optgroup> dropdown.
  const grouped = useMemo(() => {
    const byCategory = new Map<string, StackOption[]>();
    for (const s of stacks.data ?? []) {
      const list = byCategory.get(s.category) ?? [];
      list.push(s);
      byCategory.set(s.category, list);
    }
    return [...byCategory.entries()];
  }, [stacks.data]);

  const selected = stacks.data?.find((s) => s.id === stack);

  const submit = (e: React.FormEvent): void => {
    e.preventDefault();
    const text = requirement.trim();
    if (!text) return;
    // Always gate: the agent proposes a stack and the user approves/changes it with one tap before
    // any building role runs.
    startRun.mutate(
      { requirement: text, requireApproval: true, stack },
      {
        onSuccess: () => setRequirement(""),
      },
    );
  };

  return (
    <div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Start a run</h2>
        <p style={{ color: "var(--muted)", marginTop: 0 }}>
          Describe a requirement. Rudra turns it into an inspectable Engineering Timeline.
        </p>
        <form onSubmit={submit}>
          <textarea
            className="input"
            rows={3}
            placeholder="Build a notification service with email + webhook channels…"
            value={requirement}
            onChange={(e) => setRequirement(e.target.value)}
          />
          {startRun.isError && (
            <p className="form-error">{(startRun.error as ApiError).message}</p>
          )}
          <label className="stack-select">
            <span className="stack-select-label">Preferred stack (the agent proposes, you approve)</span>
            <select
              className="input"
              value={stack}
              onChange={(e) => setStack(e.target.value)}
              disabled={stacks.isPending}
            >
              {grouped.map(([category, options]) => (
                <optgroup key={category} label={category}>
                  {options.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {selected && (
              <span className="stack-hint">
                {selected.preview === "renders"
                  ? "Live preview renders this as a running app."
                  : "Generates code — live preview shows files until the build runner lands."}
              </span>
            )}
          </label>
          <p className="approval-note">
            The agent proposes a stack &amp; plan for your approval before building starts.
          </p>
          <button className="btn" type="submit" disabled={startRun.isPending}>
            {startRun.isPending ? "Starting…" : "Start run"}
          </button>
        </form>
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Runs</h2>
        {runs.isPending && <p style={{ color: "var(--muted)" }}>Loading…</p>}
        {runs.data && runs.data.length === 0 && (
          <p style={{ color: "var(--muted)" }}>No runs yet.</p>
        )}
        <div className="run-list">
          {runs.data?.map((run) => (
            <Link key={run.id} to={run.id} className="run-row">
              <span className="run-req">{run.requirement}</span>
              <span className={statusClass(run.status)}>{run.status}</span>
              <span className="run-time">{new Date(run.createdAt).toLocaleString()}</span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

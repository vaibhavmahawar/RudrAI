import { Link, useOutletContext } from "react-router-dom";
import { useDashboard } from "../../api/dashboard.js";
import { useReveal } from "../../lib/useReveal.js";
import type { DashboardSummary } from "../../api/types.js";
import { Bars, Donut, Ring, type Segment } from "../../components/charts.js";
import { ROLE_CATALOG } from "../../lib/roles-catalog.js";
import type { ProjectContext } from "./ProjectLayout.js";

const STATUS_COLOR: Record<string, string> = {
  COMPLETED: "#45d483",
  APPROVED: "#3ed0e6",
  RUNNING: "#7c6cff",
  PENDING: "#5b8cff",
  AWAITING_APPROVAL: "#f5b544",
  FAILED: "#ff6b6b",
  REJECTED: "#ff4db8",
  CANCELLED: "#8b93a7",
};

function pct(v: number | null): string {
  return v === null ? "—" : `${Math.round(v * 100)}%`;
}

function cost(v: number): string {
  return v === 0 ? "$0" : `$${v.toFixed(v < 1 ? 4 : 2)}`;
}

function latency(ms: number | null): string {
  if (ms === null) return "—";
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

function Kpi({
  value,
  label,
  hint,
  index = 0,
}: {
  value: string;
  label: string;
  hint?: string;
  index?: number;
}): JSX.Element {
  return (
    <div className="summary-card" data-reveal style={{ ["--reveal-delay" as string]: `${index * 45}ms` }}>
      <div className="summary-value">{value}</div>
      <div className="summary-label">{label}</div>
      {hint && <div className="kpi-hint">{hint}</div>}
    </div>
  );
}

function Dashboard({ data }: { data: DashboardSummary }): JSX.Element {
  const { runs, cost: costs, roles, tools, evaluations, approvals } = data;

  return (
    <>
      <div className="summary-grid">
        <Kpi value={String(runs.total)} label="Runs" hint={`${runs.last30d} in last 30d`} index={0} />
        <Kpi value={String(runs.active)} label="Active" index={1} />
        <Kpi
          value={pct(runs.successRate)}
          label="Run success"
          hint={`${runs.completed} ok · ${runs.failed} failed`}
          index={2}
        />
        <Kpi value={cost(costs.total)} label="Total cost" index={3} />
        <Kpi
          value={pct(evaluations.passRate)}
          label="Eval pass rate"
          hint={evaluations.avgScore === null ? undefined : `avg ${evaluations.avgScore.toFixed(2)}/5`}
          index={4}
        />
        <Kpi value={String(approvals.pending)} label="Pending approvals" index={5} />
      </div>

      <div className="dash-split">
        {Object.keys(runs.byStatus).length > 0 && (
          <div className="card" data-reveal>
            <h3 className="dash-h">Runs by status</h3>
            <Donut
              centerLabel="runs"
              segments={Object.entries(runs.byStatus).map(
                ([status, count]): Segment => ({
                  label: status,
                  value: count,
                  color: STATUS_COLOR[status] ?? "#8b93a7",
                }),
              )}
            />
          </div>
        )}

        <div className="card dash-eval-card" data-reveal>
          <h3 className="dash-h">Evaluation</h3>
          {evaluations.total === 0 ? (
            <p className="dash-muted">No evaluations yet.</p>
          ) : (
            <>
              <Ring value={evaluations.passRate} label="pass rate" />
              <div className="dash-badges" style={{ justifyContent: "center", marginTop: 8 }}>
                <span className="status-badge status-ok">PASS · {evaluations.passed}</span>
                <span className="status-badge status-err">FAIL · {evaluations.failed}</span>
                <span className="status-badge status-muted">UNSCORED · {evaluations.unscored}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {roles.length > 0 && (
        <div className="card" data-reveal>
          <h3 className="dash-h">Role activity</h3>
          <Bars
            data={roles.map((r) => ({
              label: ROLE_CATALOG[r.roleType]?.name ?? r.roleType,
              value: r.steps,
              color: ROLE_CATALOG[r.roleType]?.color ?? "#7c6cff",
              sub: `${r.steps} steps`,
            }))}
          />
          <table className="dash-table" style={{ marginTop: 16 }}>
            <thead>
              <tr>
                <th>Role</th>
                <th>Steps</th>
                <th>Succeeded</th>
                <th>Failed</th>
                <th>Avg latency</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => (
                <tr key={r.roleType}>
                  <td>
                    <span className="role-badge">{r.roleType}</span>
                  </td>
                  <td>{r.steps}</td>
                  <td>{r.succeeded}</td>
                  <td className={r.failed > 0 ? "dash-fail" : undefined}>{r.failed}</td>
                  <td>{latency(r.avgLatencyMs)}</td>
                  <td>{cost(r.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tools.length > 0 && (
        <div className="card" data-reveal>
          <h3 className="dash-h">Top tools</h3>
          <ul className="dash-list">
            {tools.map((t) => (
              <li key={t.toolName}>
                <span className="dash-tool">{t.toolName}</span>
                <span className="dash-muted">
                  {t.calls} calls{t.failed > 0 ? ` · ${t.failed} failed` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

export function ProjectOverviewPage(): JSX.Element {
  const { project } = useOutletContext<ProjectContext>();
  const dashboard = useDashboard(project.id);

  useReveal([dashboard.data]);

  return (
    <div>
      <div className="card" data-reveal>
        <h1 style={{ margin: 0 }}>{project.name}</h1>
        <p style={{ color: "var(--muted)", margin: "6px 0 0" }}>
          {project.description ?? "No description yet."}
        </p>
      </div>

      {dashboard.isPending && <p style={{ color: "var(--muted)" }}>Loading dashboard…</p>}
      {dashboard.isError && (
        <p className="form-error">Couldn't load the dashboard. Try again shortly.</p>
      )}
      {dashboard.data &&
        (dashboard.data.runs.total === 0 ? (
          <div className="card placeholder">
            <h2 style={{ marginTop: 0 }}>No runs yet</h2>
            <p style={{ color: "var(--muted)" }}>
              Start a run to see throughput, cost, role activity, and evaluation results here.
            </p>
            <Link className="btn" to="../runs">
              Go to Runs
            </Link>
          </div>
        ) : (
          <Dashboard data={dashboard.data} />
        ))}
    </div>
  );
}

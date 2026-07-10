import { useOutletContext } from "react-router-dom";
import { useDashboard } from "../../api/dashboard.js";
import { useReveal } from "../../lib/useReveal.js";
import type { RoleType } from "../../api/types.js";
import { ROLE_CATALOG, ROLE_ORDER, type RoleMeta } from "../../lib/roles-catalog.js";
import type { ProjectContext } from "./ProjectLayout.js";

interface RoleStat {
  steps: number;
  succeeded: number;
  failed: number;
  cost: number;
  avgLatencyMs: number | null;
}

function cost(v: number): string {
  return v === 0 ? "$0" : `$${v.toFixed(v < 1 ? 4 : 2)}`;
}

function RoleTile({ meta, size = 40 }: { meta: RoleMeta; size?: number }): JSX.Element {
  return (
    <span
      className="role-tile"
      style={{
        width: size,
        height: size,
        background: `linear-gradient(135deg, ${meta.color}, ${meta.color2})`,
      }}
      aria-hidden
    >
      {meta.monogram}
    </span>
  );
}

function Pipeline(): JSX.Element {
  return (
    <div className="card role-pipeline-card">
      <h3 className="dash-h">Default engineering flow</h3>
      <div className="role-pipeline">
        {ROLE_ORDER.map((id, i) => {
          const meta = ROLE_CATALOG[id];
          return (
            <div className="role-pipe-step" key={id} style={{ animationDelay: `${i * 60}ms` }}>
              <a href={`#role-${id}`} className="role-pipe-node" style={{ borderColor: `${meta.color}66` }}>
                <RoleTile meta={meta} size={34} />
                <span className="role-pipe-name">{meta.name}</span>
              </a>
              {i < ROLE_ORDER.length - 1 && <span className="role-pipe-arrow">→</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RoleCard({ meta, stat, index }: { meta: RoleMeta; stat?: RoleStat; index: number }): JSX.Element {
  const active = stat && stat.steps > 0;
  return (
    <div
      className="role-card"
      id={`role-${meta.id}`}
      data-reveal
      style={{
        ["--role-a" as string]: meta.color,
        ["--role-b" as string]: meta.color2,
        ["--reveal-delay" as string]: `${index * 45}ms`,
      }}
    >
      <div className="role-card-head">
        <RoleTile meta={meta} />
        <div>
          <div className="role-card-name">{meta.name}</div>
          <span className="role-mode">{meta.mode}</span>
        </div>
      </div>

      <p className="role-tagline">{meta.tagline}</p>
      <p className="role-blurb">{meta.blurb}</p>

      <div className="role-meta-label">Tools</div>
      <div className="role-chips">
        {meta.tools.length === 0 ? (
          <span className="role-chip role-chip-muted">No tools · pure reasoning</span>
        ) : (
          meta.tools.map((t) => (
            <span className="role-chip" key={t}>
              {t}
            </span>
          ))
        )}
      </div>

      <div className="role-meta-label">Permissions</div>
      <div className="role-chips">
        {meta.permissions.length === 0 ? (
          <span className="role-chip role-chip-muted">none</span>
        ) : (
          meta.permissions.map((p) => (
            <span className="role-chip role-chip-perm" key={p}>
              {p}
            </span>
          ))
        )}
      </div>

      <div className="role-stats">
        {active ? (
          <>
            <div className="role-stat">
              <span className="role-stat-v">{stat!.steps}</span>
              <span className="role-stat-l">steps</span>
            </div>
            <div className="role-stat">
              <span className="role-stat-v" style={{ color: "var(--ok)" }}>
                {stat!.succeeded}
              </span>
              <span className="role-stat-l">ok</span>
            </div>
            <div className="role-stat">
              <span className="role-stat-v" style={{ color: stat!.failed ? "var(--danger)" : undefined }}>
                {stat!.failed}
              </span>
              <span className="role-stat-l">failed</span>
            </div>
            <div className="role-stat">
              <span className="role-stat-v">{cost(stat!.cost)}</span>
              <span className="role-stat-l">cost</span>
            </div>
          </>
        ) : (
          <span className="role-stat-idle">No activity yet</span>
        )}
      </div>
    </div>
  );
}

export function RolesPage(): JSX.Element {
  const { project } = useOutletContext<ProjectContext>();
  const dashboard = useDashboard(project.id);

  const stats = new Map<RoleType, RoleStat>();
  for (const r of dashboard.data?.roles ?? []) {
    stats.set(r.roleType, {
      steps: r.steps,
      succeeded: r.succeeded,
      failed: r.failed,
      cost: r.cost,
      avgLatencyMs: r.avgLatencyMs,
    });
  }

  useReveal([dashboard.data]);

  return (
    <div>
      <div className="card role-intro" data-reveal>
        <h1 style={{ margin: 0 }}>Engineering Roles</h1>
        <p style={{ color: "var(--muted)", margin: "8px 0 0" }}>
          Rudra coordinates eight specialized AI roles like a real engineering team. Each has a
          focused job, a scoped tool allowlist, and least-privilege permissions. Live activity for
          this project is shown per role.
        </p>
      </div>

      <Pipeline />

      <div className="role-grid">
        {ROLE_ORDER.map((id, i) => (
          <RoleCard key={id} meta={ROLE_CATALOG[id]} stat={stats.get(id)} index={i} />
        ))}
      </div>
    </div>
  );
}

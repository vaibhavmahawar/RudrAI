import { useReveal } from "../../lib/useReveal.js";
import { ROLE_CATALOG, ROLE_ORDER, type RoleMeta } from "../../lib/roles-catalog.js";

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

function RoleCard({ meta, index }: { meta: RoleMeta; index: number }): JSX.Element {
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

    </div>
  );
}

export function RolesPage(): JSX.Element {
  useReveal([]);

  return (
    <div>
      <div className="card role-intro" data-reveal>
        <h1 style={{ margin: 0 }}>Engineering Roles</h1>
        <p style={{ color: "var(--muted)", margin: "8px 0 0" }}>
          Rudra coordinates specialized AI roles like a real engineering team. Each has a focused
          job, a scoped tool allowlist, and least-privilege permissions.
        </p>
      </div>

      <Pipeline />

      <div className="role-grid">
        {ROLE_ORDER.map((id, i) => (
          <RoleCard key={id} meta={ROLE_CATALOG[id]} index={i} />
        ))}
      </div>
    </div>
  );
}

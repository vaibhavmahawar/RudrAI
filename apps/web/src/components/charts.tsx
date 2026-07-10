/** Tiny dependency-free SVG charts (no external libs — sandbox-friendly). */

export interface Segment {
  label: string;
  value: number;
  color: string;
}

/** Donut chart with a total in the center + a legend beside it. */
export function Donut({
  segments,
  size = 148,
  thickness = 18,
  centerLabel,
}: {
  segments: Segment[];
  size?: number;
  thickness?: number;
  centerLabel?: string;
}): JSX.Element {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const cx = size / 2;
  let offset = 0;

  return (
    <div className="chart-donut">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img">
        <g transform={`rotate(-90 ${cx} ${cx})`}>
          <circle
            cx={cx}
            cy={cx}
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth={thickness}
          />
          {total > 0 &&
            segments
              .filter((s) => s.value > 0)
              .map((s) => {
                const frac = s.value / total;
                const dash = frac * c;
                const el = (
                  <circle
                    key={s.label}
                    cx={cx}
                    cy={cx}
                    r={r}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={thickness}
                    strokeDasharray={`${dash} ${c - dash}`}
                    strokeDashoffset={-offset}
                    strokeLinecap="butt"
                    className="chart-arc"
                  />
                );
                offset += dash;
                return el;
              })}
        </g>
        <text x={cx} y={cx - 4} textAnchor="middle" className="chart-donut-total">
          {total}
        </text>
        {centerLabel && (
          <text x={cx} y={cx + 16} textAnchor="middle" className="chart-donut-sub">
            {centerLabel}
          </text>
        )}
      </svg>
      <ul className="chart-legend">
        {segments.map((s) => (
          <li key={s.label}>
            <span className="chart-swatch" style={{ background: s.color }} />
            <span className="chart-legend-label">{s.label}</span>
            <span className="chart-legend-val">{s.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface Bar {
  label: string;
  value: number;
  color: string;
  sub?: string;
}

/** Horizontal bar list scaled to the max value, with animated fill. */
export function Bars({ data }: { data: Bar[] }): JSX.Element {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="chart-bars">
      {data.map((d) => (
        <div className="chart-bar-row" key={d.label}>
          <span className="chart-bar-label">{d.label}</span>
          <span className="chart-bar-track">
            <span
              className="chart-bar-fill"
              style={{
                width: `${(d.value / max) * 100}%`,
                background: `linear-gradient(90deg, ${d.color}, ${d.color}bb)`,
              }}
            />
          </span>
          <span className="chart-bar-val">{d.sub ?? d.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Progress ring for a single 0..1 rate (e.g. eval pass-rate). */
export function Ring({
  value,
  label,
  color = "#45d483",
  size = 132,
  thickness = 12,
}: {
  value: number | null;
  label: string;
  color?: string;
  size?: number;
  thickness?: number;
}): JSX.Element {
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const cx = size / 2;
  const frac = value ?? 0;
  return (
    <div className="chart-ring">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img">
        <g transform={`rotate(-90 ${cx} ${cx})`}>
          <circle cx={cx} cy={cx} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={thickness} />
          <circle
            cx={cx}
            cy={cx}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={thickness}
            strokeDasharray={`${frac * c} ${c}`}
            strokeLinecap="round"
            className="chart-arc"
          />
        </g>
        <text x={cx} y={cx - 2} textAnchor="middle" className="chart-donut-total">
          {value === null ? "—" : `${Math.round(frac * 100)}%`}
        </text>
        <text x={cx} y={cx + 18} textAnchor="middle" className="chart-donut-sub">
          {label}
        </text>
      </svg>
    </div>
  );
}

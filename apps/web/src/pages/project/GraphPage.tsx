import { useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import {
  useGraphCallees,
  useGraphCallers,
  useGraphImpact,
  useGraphOverview,
  useGraphSearch,
} from "../../api/graph.js";
import type { GraphImpactNode, GraphNode } from "../../api/types.js";
import type { ProjectContext } from "./ProjectLayout.js";

interface Focus {
  sig: string;
  name: string;
}

type Mode = "neighborhood" | "impact";

const NODE_W = 148;
const NODE_H = 38;
const ROW_H = 54;
const MAX_PER_COL = 8;

interface CanvasNode {
  key: string;
  sig: string;
  name: string;
  x: number;
  y: number;
  role: "focus" | "caller" | "callee" | "impact";
}

interface CanvasEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  faded?: boolean;
}

function truncate(s: string, n = 16): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function colY(height: number, count: number, i: number): number {
  const total = count * ROW_H;
  const start = (height - total) / 2 + ROW_H / 2;
  return start + i * ROW_H;
}

function layoutNeighborhood(
  focus: Focus,
  callers: GraphNode[],
  callees: GraphNode[],
  width: number,
): { nodes: CanvasNode[]; edges: CanvasEdge[]; height: number } {
  const showCallers = callers.slice(0, MAX_PER_COL);
  const showCallees = callees.slice(0, MAX_PER_COL);
  const rows = Math.max(showCallers.length, showCallees.length, 1);
  const height = Math.max(rows * ROW_H + 28, 140);
  const focusX = width / 2;
  const focusY = height / 2;
  const leftX = 96;
  const rightX = width - 96;

  const nodes: CanvasNode[] = [
    { key: "focus", sig: focus.sig, name: focus.name, x: focusX, y: focusY, role: "focus" },
  ];
  const edges: CanvasEdge[] = [];

  showCallers.forEach((c, i) => {
    const y = colY(height, showCallers.length, i);
    nodes.push({ key: `caller-${c.signatureId}`, sig: c.signatureId, name: c.name, x: leftX, y, role: "caller" });
    edges.push({ x1: leftX + NODE_W / 2, y1: y, x2: focusX - NODE_W / 2, y2: focusY });
  });
  showCallees.forEach((c, i) => {
    const y = colY(height, showCallees.length, i);
    nodes.push({ key: `callee-${c.signatureId}`, sig: c.signatureId, name: c.name, x: rightX, y, role: "callee" });
    edges.push({ x1: focusX + NODE_W / 2, y1: focusY, x2: rightX - NODE_W / 2, y2: y });
  });

  return { nodes, edges, height };
}

function layoutImpact(
  focus: Focus,
  impacted: GraphImpactNode[],
  width: number,
): { nodes: CanvasNode[]; edges: CanvasEdge[]; height: number } {
  const byDistance = new Map<number, GraphImpactNode[]>();
  for (const n of impacted) {
    const list = byDistance.get(n.distance) ?? [];
    list.push(n);
    byDistance.set(n.distance, list);
  }
  const distances = [...byDistance.keys()].sort((a, b) => a - b); // 1 = nearest the focus
  const numCols = Math.max(distances.length, 1);
  const rows = Math.max(...distances.map((d) => Math.min(byDistance.get(d)!.length, MAX_PER_COL)), 1);
  const height = Math.max(rows * ROW_H + 28, 140);
  const focusX = width - 96;
  const focusY = height / 2;
  const step = (focusX - 96) / (numCols + 1);

  const nodes: CanvasNode[] = [
    { key: "focus", sig: focus.sig, name: focus.name, x: focusX, y: focusY, role: "focus" },
  ];
  const edges: CanvasEdge[] = [];

  distances.forEach((d, rank) => {
    const x = focusX - step * (rank + 1);
    const show = byDistance.get(d)!.slice(0, MAX_PER_COL);
    show.forEach((n, i) => {
      const y = colY(height, show.length, i);
      nodes.push({ key: `impact-${n.signatureId}`, sig: n.signatureId, name: n.name, x, y, role: "impact" });
      edges.push({ x1: x + NODE_W / 2, y1: y, x2: focusX - NODE_W / 2, y2: focusY, faded: d > 1 });
    });
  });

  return { nodes, edges, height };
}

function GraphCanvas({
  nodes,
  edges,
  width,
  height,
  onFocus,
}: {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  width: number;
  height: number;
  onFocus: (f: Focus) => void;
}): JSX.Element {
  return (
    <svg className="graph-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Code graph">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--border)" />
        </marker>
      </defs>
      {edges.map((e, i) => (
        <line
          key={i}
          x1={e.x1}
          y1={e.y1}
          x2={e.x2}
          y2={e.y2}
          className={e.faded ? "graph-edge graph-edge-faded" : "graph-edge"}
          markerEnd="url(#arrow)"
        />
      ))}
      {nodes.map((n) => (
        <g
          key={n.key}
          className={`graph-node graph-node-${n.role}`}
          transform={`translate(${n.x - NODE_W / 2}, ${n.y - NODE_H / 2})`}
          onClick={() => onFocus({ sig: n.sig, name: n.name })}
        >
          <title>{n.name}</title>
          <rect width={NODE_W} height={NODE_H} rx={8} ry={8} />
          <text x={NODE_W / 2} y={NODE_H / 2 + 4} textAnchor="middle">
            {truncate(n.name)}
          </text>
        </g>
      ))}
    </svg>
  );
}

function NodeList({
  title,
  nodes,
  onFocus,
}: {
  title: string;
  nodes: GraphNode[];
  onFocus: (f: Focus) => void;
}): JSX.Element {
  return (
    <div className="graph-list">
      <h4>
        {title} <span className="graph-count">{nodes.length}</span>
      </h4>
      {nodes.length === 0 && <p style={{ color: "var(--muted)" }}>None.</p>}
      <ul>
        {nodes.map((n) => (
          <li key={n.signatureId}>
            <button
              type="button"
              className="graph-link"
              onClick={() => onFocus({ sig: n.signatureId, name: n.name })}
            >
              {n.name}
            </button>
            {n.path && <span className="graph-path">{n.path}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GraphPage(): JSX.Element {
  const { project } = useOutletContext<ProjectContext>();
  const pid = project.id;

  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState<Focus | null>(null);
  const [mode, setMode] = useState<Mode>("neighborhood");
  const [depth, setDepth] = useState(3);

  const overview = useGraphOverview(pid);
  const search = useGraphSearch(pid, query);
  const callers = useGraphCallers(pid, focus?.sig ?? null, mode === "neighborhood");
  const callees = useGraphCallees(pid, focus?.sig ?? null, mode === "neighborhood");
  const impact = useGraphImpact(pid, focus?.sig ?? null, depth, mode === "impact");

  const width = 760;

  const canvas = useMemo(() => {
    if (!focus) return null;
    if (mode === "neighborhood") {
      return layoutNeighborhood(focus, callers.data ?? [], callees.data ?? [], width);
    }
    return layoutImpact(focus, impact.data ?? [], width);
  }, [focus, mode, callers.data, callees.data, impact.data]);

  const empty =
    overview.data && overview.data.functions === 0 && overview.data.files === 0;

  const submitSearch = (e: React.FormEvent): void => {
    e.preventDefault();
    setQuery(queryInput.trim());
  };

  return (
    <div>
      <div className="card">
        <div className="graph-overview-head">
          <h2 style={{ marginTop: 0 }}>Knowledge graph</h2>
          {overview.data && (
            <div className="graph-stats">
              <span>{overview.data.files} files</span>
              <span>{overview.data.functions} functions</span>
              <span>{overview.data.calls} calls</span>
            </div>
          )}
        </div>
        {overview.isPending && <p style={{ color: "var(--muted)" }}>Loading…</p>}
        {empty && (
          <p style={{ color: "var(--muted)" }}>
            No graph yet. Sync a repository (Repositories) to build the code graph, then explore it here.
          </p>
        )}
        {overview.data && overview.data.topFunctions.length > 0 && (
          <div className="graph-top">
            <span className="graph-top-label">Most-called:</span>
            {overview.data.topFunctions.map((t) => (
              <button
                key={t.signatureId}
                type="button"
                className="graph-chip"
                onClick={() => setFocus({ sig: t.signatureId, name: t.name })}
                title={`${t.callers} callers`}
              >
                {t.name} <span className="graph-chip-count">{t.callers}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <form onSubmit={submitSearch} className="graph-search">
          <input
            className="input"
            placeholder="Search functions or files…"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
          />
          <button className="btn" type="submit">
            Search
          </button>
        </form>
        {search.isPending && query && <p style={{ color: "var(--muted)" }}>Searching…</p>}
        {search.data && search.data.length === 0 && query && (
          <p style={{ color: "var(--muted)" }}>No matches for “{query}”.</p>
        )}
        {search.data && search.data.length > 0 && (
          <ul className="graph-results">
            {search.data.map((r) => (
              <li key={`${r.kind}-${r.id}`}>
                {r.kind === "function" ? (
                  <button
                    type="button"
                    className="graph-link"
                    onClick={() => setFocus({ sig: r.id, name: r.name })}
                  >
                    {r.name}
                  </button>
                ) : (
                  <span className="graph-file">{r.name}</span>
                )}
                <span className="role-badge">{r.kind}</span>
                {r.path && r.kind === "function" && <span className="graph-path">{r.path}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card">
        <div className="graph-explorer-head">
          <h2 style={{ marginTop: 0 }}>{focus ? focus.name : "Explorer"}</h2>
          <div className="graph-mode">
            <button
              type="button"
              className={mode === "neighborhood" ? "tab tab-active" : "tab"}
              onClick={() => setMode("neighborhood")}
            >
              Neighborhood
            </button>
            <button
              type="button"
              className={mode === "impact" ? "tab tab-active" : "tab"}
              onClick={() => setMode("impact")}
            >
              Blast radius
            </button>
            {mode === "impact" && (
              <select
                className="input graph-depth"
                value={depth}
                onChange={(e) => setDepth(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5].map((d) => (
                  <option key={d} value={d}>
                    depth {d}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {!focus && (
          <p style={{ color: "var(--muted)" }}>
            Search for a function or pick a most-called function above to explore its callers, callees,
            and blast radius.
          </p>
        )}

        {focus && canvas && (
          <>
            <div className="graph-canvas-wrap">
              <GraphCanvas
                nodes={canvas.nodes}
                edges={canvas.edges}
                width={width}
                height={canvas.height}
                onFocus={setFocus}
              />
            </div>

            {mode === "neighborhood" ? (
              <div className="graph-lists">
                <NodeList title="Callers" nodes={callers.data ?? []} onFocus={setFocus} />
                <NodeList title="Callees" nodes={callees.data ?? []} onFocus={setFocus} />
              </div>
            ) : (
              <div className="graph-lists">
                <NodeList
                  title={`Impacted (within ${depth} hop${depth > 1 ? "s" : ""})`}
                  nodes={impact.data ?? []}
                  onFocus={setFocus}
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

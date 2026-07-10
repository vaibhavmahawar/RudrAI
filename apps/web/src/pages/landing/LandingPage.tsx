import { Link } from "react-router-dom";
import { ROLE_CATALOG, ROLE_ORDER } from "../../lib/roles-catalog.js";
import { useReveal } from "../../lib/useReveal.js";
import { useAuthStore } from "../../stores/authStore.js";

const LOOP = [
  { k: "Plan", d: "Roles decompose the requirement into an ordered plan." },
  { k: "Act", d: "Agents call filesystem, GitHub, and process tools." },
  { k: "Observe", d: "Every step streams to a live Engineering Timeline." },
  { k: "Evaluate", d: "An LLM-as-judge scores results against your rubric." },
  { k: "Learn", d: "Graph + memory keep context on one shared model." },
];

const FEATURES = [
  {
    title: "Code knowledge graph",
    body: "A Neo4j graph of files, functions, and calls. Search, trace callers, and see the blast radius of a change before it happens.",
    color: "#5b8cff",
  },
  {
    title: "Engineering Timeline",
    body: "Runs are append-only event streams rendered live — inspect any step's reasoning, tool calls, and output.",
    color: "#3ed0e6",
  },
  {
    title: "Semantic memory",
    body: "pgvector embeddings over code, docs, and conversation so roles retrieve the right context, not random chunks.",
    color: "#c06bff",
  },
  {
    title: "Evaluation built in",
    body: "Weighted rubrics scored by an LLM judge against the same runtime and tools production uses.",
    color: "#45d483",
  },
  {
    title: "Human approval gate",
    body: "Pause a run for a reviewer to approve or reject the plan before any code is written.",
    color: "#f5b544",
  },
  {
    title: "Self-hostable",
    body: "The whole platform runs on a single node via Docker Compose behind Caddy — your code never leaves your infra.",
    color: "#ff6b6b",
  },
];

export function LandingPage(): JSX.Element {
  const user = useAuthStore((s) => s.user);
  const authed = !!user;
  const displayName = user?.name ?? user?.email ?? "";

  useReveal([]);

  return (
    <div className="landing">
      <div className="landing-orbs" aria-hidden>
        <span className="orb orb-1" />
        <span className="orb orb-2" />
        <span className="orb orb-3" />
      </div>

      <header className="landing-nav">
        <div className="brand-mark landing-brand">
          <span className="glyph">◆</span>
          Rudra
        </div>
        <nav className="landing-nav-links">
          <a href="#roles">Roles</a>
          <a href="#loop">How it works</a>
          <a href="#features">Platform</a>
          {authed ? (
            <>
              <span className="landing-user">
                <span className="landing-user-dot" />
                {displayName}
              </span>
              <Link className="btn landing-cta-sm" to="/dashboard">
                Open app →
              </Link>
            </>
          ) : (
            <>
              <Link className="btn-ghost" to="/login">
                Sign in
              </Link>
              <Link className="btn landing-cta-sm" to="/register">
                Get started
              </Link>
            </>
          )}
        </nav>
      </header>

      <section className="landing-hero">
        <span className="landing-eyebrow">Autonomous Engineering Platform</span>
        <h1 className="landing-title">RUDRA</h1>
        <p className="landing-sub">
          A team of specialized AI engineering roles that <b>design, build, test, secure, document,
          and ship</b> software — against a shared understanding of your codebase, with every step
          on a live timeline.
        </p>
        <div className="landing-cta">
          {authed ? (
            <>
              <Link className="btn landing-cta-lg" to="/dashboard">
                Open dashboard →
              </Link>
              <Link className="btn-ghost landing-cta-lg" to="/projects">
                Your projects
              </Link>
            </>
          ) : (
            <>
              <Link className="btn landing-cta-lg" to="/register">
                Start building →
              </Link>
              <Link className="btn-ghost landing-cta-lg" to="/login">
                Sign in
              </Link>
            </>
          )}
        </div>
        <div className="landing-pipeline" aria-hidden>
          {ROLE_ORDER.map((id, i) => {
            const m = ROLE_CATALOG[id];
            return (
              <span
                key={id}
                className="landing-pill"
                style={{
                  background: `linear-gradient(135deg, ${m.color}, ${m.color2})`,
                  animationDelay: `${i * 90}ms`,
                }}
              >
                {m.monogram}
              </span>
            );
          })}
        </div>
      </section>

      <section className="landing-section" id="loop">
        <h2 className="landing-h2" data-reveal>One loop, one data model</h2>
        <p className="landing-lead" data-reveal>
          Orchestration, tool execution, observability, and codebase understanding aren't four
          products. They're one loop — and the value is keeping them on shared context.
        </p>
        <div className="landing-loop">
          {LOOP.map((s, i) => (
            <div className="loop-step" key={s.k} data-reveal style={{ ["--reveal-delay" as string]: `${i * 70}ms` }}>
              <span className="loop-num">{i + 1}</span>
              <div>
                <div className="loop-k">{s.k}</div>
                <div className="loop-d">{s.d}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section" id="roles">
        <h2 className="landing-h2" data-reveal>Meet the team</h2>
        <p className="landing-lead" data-reveal>
          Eight roles, each with a focused job and a least-privilege tool allowlist.
        </p>
        <div className="landing-roles">
          {ROLE_ORDER.map((id, i) => {
            const m = ROLE_CATALOG[id];
            return (
              <div
                className="landing-role"
                key={id}
                data-reveal
                style={{
                  ["--role-a" as string]: m.color,
                  ["--role-b" as string]: m.color2,
                  ["--reveal-delay" as string]: `${i * 55}ms`,
                }}
              >
                <span
                  className="role-tile"
                  style={{ width: 42, height: 42, background: `linear-gradient(135deg, ${m.color}, ${m.color2})` }}
                >
                  {m.monogram}
                </span>
                <div className="landing-role-name">{m.name}</div>
                <div className="landing-role-tag">{m.tagline}</div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="landing-section" id="features">
        <h2 className="landing-h2" data-reveal>Built different</h2>
        <div className="landing-features">
          {FEATURES.map((f, i) => (
            <div
              className="landing-feature"
              key={f.title}
              data-reveal
              style={{ ["--f" as string]: f.color, ["--reveal-delay" as string]: `${i * 55}ms` }}
            >
              <div className="landing-feature-title">{f.title}</div>
              <p className="landing-feature-body">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-final" data-reveal>
        <h2 className="landing-final-h">Ship like a full team.</h2>
        <p className="landing-lead">Spin up Rudra and put your engineering roles to work.</p>
        <Link className="btn landing-cta-lg" to={authed ? "/dashboard" : "/register"}>
          {authed ? "Open dashboard →" : "Create your account →"}
        </Link>
      </section>

      <footer className="landing-footer">
        <span>Rudra AI — Autonomous Engineering Platform</span>
        <span className="dash-muted">Self-hostable · v0.1.0</span>
      </footer>
    </div>
  );
}

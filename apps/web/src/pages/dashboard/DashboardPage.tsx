import type { SVGProps } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLogout } from "../../api/auth.js";
import { useProjectDashboards } from "../../api/dashboard.js";
import { useProjects } from "../../api/projects.js";
import { useReveal } from "../../lib/useReveal.js";
import { useAuthStore } from "../../stores/authStore.js";
import { Badge } from "../../components/ui/badge.js";
import { Button } from "../../components/ui/button.js";
import { Card } from "../../components/ui/card.js";

function money(v: number): string {
  return v === 0 ? "$0" : `$${v.toFixed(v < 1 ? 4 : 2)}`;
}

const ico = {
  strokeWidth: 1.7,
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function IconFolder(p: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" {...ico} {...p}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}
function IconTerminal(p: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" {...ico} {...p}>
      <path d="m5 8 4 4-4 4M13 16h6" />
      <rect x="2" y="3" width="20" height="18" rx="2" />
    </svg>
  );
}
function IconGear(p: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" {...ico} {...p}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4a1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H1a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 2.6 7a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 2.6h.1A1.7 1.7 0 0 0 10 1a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H23a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}
function IconArrow(p: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" {...ico} {...p}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

interface StatProps {
  label: string;
  value: string;
  hint?: string;
  live?: boolean;
  delay: number;
  span?: string;
}
function Stat({ label, value, hint, live, delay, span }: StatProps): JSX.Element {
  return (
    <Card
      data-reveal
      style={{ ["--reveal-delay" as string]: `${delay}ms` }}
      className={`relative overflow-hidden p-5 transition-transform duration-200 hover:-translate-y-1 hover:border-border ${span ?? ""}`}
    >
      <span className="absolute inset-y-0 left-0 w-0.5 bg-gradient-to-b from-primary to-accent opacity-60" />
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {label}
      </div>
      <div className="mt-2 flex items-center gap-2 text-3xl font-extrabold tracking-tight tabular-nums">
        {value}
        {live && <span className="h-2 w-2 animate-pulse rounded-full bg-success shadow-[0_0_10px_hsl(var(--success-hsl))]" />}
      </div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </Card>
  );
}

interface NavCardProps {
  to: string;
  icon: JSX.Element;
  title: string;
  desc: string;
  span?: string;
  delay: number;
}
function NavCard({ to, icon, title, desc, span, delay }: NavCardProps): JSX.Element {
  return (
    <Link
      to={to}
      data-reveal
      style={{ ["--reveal-delay" as string]: `${delay}ms` }}
      className={`group block no-underline ${span ?? ""}`}
    >
      <Card className="h-full p-5 transition-all duration-200 hover:-translate-y-1 hover:border-primary/50">
        <div className="flex items-center justify-between">
          <span className="grid h-10 w-10 place-items-center rounded-xl border border-border bg-muted/40 text-foreground">
            {icon}
          </span>
          <IconArrow className="text-muted-foreground transition-transform duration-200 group-hover:translate-x-1 group-hover:text-primary" />
        </div>
        <div className="mt-4 text-base font-bold">{title}</div>
        <p className="mt-1 text-sm text-muted-foreground">{desc}</p>
      </Card>
    </Link>
  );
}

export function DashboardPage(): JSX.Element {
  const navigate = useNavigate();
  const logout = useLogout();
  const user = useAuthStore((s) => s.user);
  const memberships = useAuthStore((s) => s.memberships);
  const activeOrgId = useAuthStore((s) => s.activeOrgId);

  const projects = useProjects(activeOrgId);
  const projectIds = (projects.data ?? []).map((p) => p.id);
  const kpis = useProjectDashboards(projectIds);

  useReveal([projects.data, kpis.loading, memberships]);

  function onLogout(): void {
    logout.mutate(undefined, { onSettled: () => navigate("/login", { replace: true }) });
  }

  const displayName = user?.name ?? user?.email ?? "there";
  const loading = projects.isPending || kpis.loading;
  const kv = (n: number): string => (loading ? "—" : String(n));
  const projectCount = projects.data ? projects.data.length : 0;

  return (
    <div className="mx-auto max-w-6xl px-6 py-12">
      <header data-reveal className="mb-8 flex items-start justify-between gap-4">
        <div>
          <Badge variant="secondary" className="mb-3">
            Autonomous Engineering Platform
          </Badge>
          <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">
            Welcome back,{" "}
            <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
              {displayName}
            </span>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Your engineering roles are standing by.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/settings"
            title="Settings"
            aria-label="Settings"
            className="grid h-9 w-9 place-items-center rounded-md border border-border text-muted-foreground no-underline transition-colors hover:bg-muted/50 hover:text-foreground"
          >
            <IconGear />
          </Link>
          <Button variant="outline" size="sm" onClick={onLogout} disabled={logout.isPending}>
            {logout.isPending ? "Signing out…" : "Sign out"}
          </Button>
        </div>
      </header>

      {/* Bento: hero (2x2) + KPI tiles */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Link
          to="/projects"
          data-reveal
          className="group block no-underline md:col-span-2 md:row-span-2"
        >
          <Card className="relative flex h-full flex-col justify-between overflow-hidden p-7 transition-all duration-200 hover:-translate-y-1 hover:border-primary/50">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-primary/25 blur-3xl transition-opacity duration-300 group-hover:opacity-80"
            />
            <div className="relative">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-primary to-accent text-primary-foreground shadow-lg">
                <IconFolder width="22" height="22" />
              </span>
              <h2 className="mt-5 text-2xl font-extrabold tracking-tight">Projects</h2>
              <p className="mt-2 max-w-sm text-sm text-muted-foreground">
                Open a project to put your roles to work and plan, build, review, and ship on a single
                timeline.
              </p>
            </div>
            <div className="relative mt-6 flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                <span className="text-2xl font-extrabold text-foreground tabular-nums">
                  {projects.data ? projectCount : "—"}
                </span>{" "}
                {projectCount === 1 ? "project" : "projects"}
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                Open workspace
                <IconArrow className="transition-transform duration-200 group-hover:translate-x-1" />
              </span>
            </div>
          </Card>
        </Link>

        <Stat label="Total runs" value={kv(kpis.runs)} delay={60} />
        <Stat label="Active" value={kv(kpis.active)} live={!loading && kpis.active > 0} delay={100} />
        <Stat label="Spend" value={loading ? "—" : money(kpis.cost)} delay={140} />
        <Stat
          label="Eval pass"
          value={loading || kpis.evalPassRate === null ? "—" : `${Math.round(kpis.evalPassRate * 100)}%`}
          delay={180}
        />
      </div>

      {/* Secondary bento */}
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-4">
        <NavCard
          to="/prompts"
          icon={<IconTerminal />}
          title="Prompt Registry"
          desc="Versioned, append-only prompt templates with live variable detection."
          span="md:col-span-2"
          delay={60}
        />
        <Stat
          label="Pending approvals"
          value={kv(kpis.pendingApprovals)}
          delay={100}
          span="md:col-span-2"
        />
      </div>

      {/* Organizations */}
      <Card data-reveal className="mt-4 p-6">
        <div className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Your organizations
        </div>
        {memberships.length === 0 ? (
          <p className="text-sm text-muted-foreground">No organizations yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {memberships.map((m) => (
              <li
                key={m.orgId}
                className="flex items-center gap-3 rounded-xl border border-border/70 bg-white/[0.015] px-3 py-2.5"
              >
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-primary to-accent font-bold text-primary-foreground">
                  {m.org.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="flex-1 font-semibold">{m.org.name}</span>
                <Badge variant="secondary">{m.role}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

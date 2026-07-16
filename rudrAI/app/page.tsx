import Link from "next/link";
import { ThemeToggle } from "./components/ThemeProvider";
import { ScrollBackdrop } from "./components/ScrollBackdrop";
import { BrandMark } from "./components/BrandMark";

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark className="h-8 w-8" />
      <span className="text-lg font-semibold tracking-tight text-primary">
        RudrAI
      </span>
    </div>
  );
}

const NAV = [
  { label: "Features", href: "#features" },
  { label: "Docs", href: "https://github.com/vaibhavmahawar/RudrAI#readme" },
  { label: "GitHub", href: "https://github.com/vaibhavmahawar/RudrAI" },
];

const SMALL_FEATURES = [
  {
    icon: "smart_toy",
    title: "Multi-Agent Pipeline",
    body: "A Planner drafts the approach, a Builder writes the code, and a Reviewer checks it — then it fixes its own mistakes.",
  },
  {
    icon: "visibility",
    title: "Live Preview + Self-Verify",
    body: "RudrAI installs, runs the dev server, loads the app, and confirms it actually builds before calling it done.",
  },
  {
    icon: "extension",
    title: "MCP Tools",
    body: "Connect external tools (databases, design, deploy) via the Model Context Protocol, opt-in per project.",
  },
];

// The pipeline shown under the hero — the core multi-agent story.
const PIPELINE = ["Plan", "Build", "Preview", "Verify", "Review", "Ship"];

// Optional: set NEXT_PUBLIC_DEMO_URL to a recorded walkthrough (YouTube/Loom).
// Falls back to the on-page features anchor when unset.
const DEMO_URL = process.env.NEXT_PUBLIC_DEMO_URL;

export default function LandingPage() {
  const authDisabled = process.env.SKIP_AUTH === "true";
  return (
    <div className="relative min-h-dvh text-on-background">
      {/* Full-page artwork that fades to a soft texture as you scroll */}
      <ScrollBackdrop />
      <div className="relative z-10">
      {/* Nav */}
      <header className="sticky top-0 z-40 border-b border-outline-variant/40 glass-panel">
        <nav className="mx-auto flex max-w-[1200px] items-center justify-between px-6 py-4">
          <Logo />
          <div className="hidden items-center gap-8 md:flex">
            {NAV.map((n) => (
              <a
                key={n.label}
                href={n.href}
                className="text-sm text-on-surface-variant transition-colors hover:text-on-surface"
              >
                {n.label}
              </a>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            {!authDisabled && (
              <Link
                href="/login"
                className="hidden text-sm text-on-surface-variant transition-colors hover:text-on-surface sm:block"
              >
                Login
              </Link>
            )}
            <Link
              href="/workspace"
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-transform active:scale-95"
            >
              Get Started
            </Link>
          </div>
        </nav>
      </header>

      {/* Hero */}
      <section className="relative mx-auto max-w-[1200px] px-6 pt-24 pb-16 text-center">
        {/* Soft radial scrim: tints toward the theme bg behind the copy so text
            stays crisp while the artwork keeps shining at the edges */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-24 -z-10 h-[620px] [background:radial-gradient(58%_58%_at_50%_42%,color-mix(in_srgb,var(--background)_74%,transparent),transparent_72%)]"
        />
        <div className="mb-8 inline-flex items-center gap-2 rounded-full border border-outline-variant/70 bg-surface-container-low/80 px-3 py-1 text-xs text-on-surface-variant backdrop-blur-sm">
          <span className="material-symbols-outlined !text-[14px] text-secondary">
            smart_toy
          </span>
          Autonomous multi-agent software engineer
        </div>
        <h1 className="mx-auto max-w-3xl text-5xl font-semibold leading-tight tracking-tight text-on-surface [text-shadow:0_2px_28px_color-mix(in_srgb,var(--background)_75%,transparent)] sm:text-6xl">
          Build software by{" "}
          <span className="bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">
            talking to AI.
          </span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-base font-medium text-on-surface/90 [text-shadow:0_1px_16px_color-mix(in_srgb,var(--background)_80%,transparent)]">
          Describe your idea. RudrAI plans it, writes the code, runs it live,
          reviews its own work, and exports to GitHub — a team of AI agents in a
          single IDE.
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
          <Link
            href="/workspace"
            className="flex items-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-on-primary transition-transform active:scale-95"
          >
            Get Started
            <span className="material-symbols-outlined !text-[18px]">
              arrow_forward
            </span>
          </Link>
          <a
            href={DEMO_URL ?? "#features"}
            target={DEMO_URL ? "_blank" : undefined}
            rel={DEMO_URL ? "noopener noreferrer" : undefined}
            className="flex items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-low px-6 py-3 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-high"
          >
            <span className="material-symbols-outlined !text-[18px]">
              play_circle
            </span>
            Watch demo
          </a>
        </div>

        {/* Pipeline strip — the multi-agent loop at a glance. */}
        <div className="mt-12 flex flex-wrap items-center justify-center gap-2 text-xs text-on-surface-variant">
          {PIPELINE.map((step, i) => (
            <span key={step} className="flex items-center gap-2">
              <span className="rounded-full border border-outline-variant bg-surface-container-low px-3 py-1 font-medium">
                {step}
              </span>
              {i < PIPELINE.length - 1 && (
                <span className="material-symbols-outlined !text-[16px] opacity-40">
                  arrow_forward
                </span>
              )}
            </span>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto max-w-[1200px] px-6 pt-20 pb-16">
        {/* Two large cards */}
        <div className="grid gap-5 md:grid-cols-2">
          <div className="rounded-2xl border border-outline-variant/70 bg-surface-container-low/70 p-6 shadow-[0_16px_40px_-22px_rgba(0,0,0,0.6)] backdrop-blur-md transition duration-200 hover:-translate-y-0.5 hover:border-primary/50 hover:bg-surface-container/85">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-surface-container-high text-primary">
              <span className="material-symbols-outlined !text-[20px]">
                desktop_windows
              </span>
            </div>
            <h3 className="text-lg font-semibold text-on-surface">
              Frontend Development
            </h3>
            <p className="mt-2 text-sm text-on-surface-variant">
              Generate responsive React interfaces (Vite) from a natural-language
              prompt — components, state, and styling included.
            </p>
            <div className="mt-5 overflow-hidden rounded-xl border border-outline-variant bg-editor-bg">
              <div className="flex items-center gap-1.5 border-b border-outline-variant px-3 py-2">
                <span className="h-2.5 w-2.5 rounded-full bg-error/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-tertiary/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-primary/70" />
              </div>
              <pre className="overflow-x-auto p-4 font-code-base text-code-base leading-6 text-on-surface-variant">
                <span className="text-secondary">export function</span>{" "}
                <span className="text-primary">Dashboard</span>() {"{"}
                {"\n"}  <span className="text-secondary">return</span>{" "}
                <span className="text-[var(--syntax-punct)]">&lt;</span>
                <span className="text-primary">Layout</span>
                <span className="text-[var(--syntax-punct)]">&gt;</span>...
                {"\n"}
                {"}"}
              </pre>
            </div>
          </div>

          <div className="rounded-2xl border border-outline-variant/70 bg-surface-container-low/70 p-6 shadow-[0_16px_40px_-22px_rgba(0,0,0,0.6)] backdrop-blur-md transition duration-200 hover:-translate-y-0.5 hover:border-primary/50 hover:bg-surface-container/85">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-surface-container-high text-secondary">
              <span className="material-symbols-outlined !text-[20px]">
                dns
              </span>
            </div>
            <h3 className="text-lg font-semibold text-on-surface">
              Backend, Full Stack & Mobile
            </h3>
            <p className="mt-2 text-sm text-on-surface-variant">
              Ship an Express API, a full Next.js app, or a cross-platform Expo
              (React Native) mobile app — previewed live in the browser.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {["Next.js", "Express", "Expo", "Node.js", "Prisma", "MCP"].map(
                (t) => (
                  <span
                    key={t}
                    className="rounded-md bg-surface-container-high px-2.5 py-1 font-code-base text-xs text-on-surface-variant"
                  >
                    {t}
                  </span>
                ),
              )}
            </div>
          </div>
        </div>

        {/* Three small cards */}
        <div className="mt-5 grid gap-5 md:grid-cols-3">
          {SMALL_FEATURES.map((f) => (
            <div
              key={f.title}
              className="rounded-2xl border border-outline-variant/70 bg-surface-container-low/70 p-6 shadow-[0_16px_40px_-22px_rgba(0,0,0,0.6)] backdrop-blur-md transition duration-200 hover:-translate-y-0.5 hover:border-primary/50 hover:bg-surface-container/85"
            >
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-surface-container-high text-secondary">
                <span className="material-symbols-outlined !text-[20px]">
                  {f.icon}
                </span>
              </div>
              <h3 className="text-base font-semibold text-on-surface">
                {f.title}
              </h3>
              <p className="mt-2 text-sm text-on-surface-variant">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-[1200px] px-6 pb-20">
        <div className="relative isolate overflow-hidden rounded-3xl border border-outline-variant/70 bg-surface-container-low/70 px-6 py-16 text-center shadow-[0_24px_70px_-34px_rgba(0,0,0,0.7)] backdrop-blur-md">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 -z-10 [background:radial-gradient(70%_120%_at_50%_0%,color-mix(in_srgb,var(--primary)_16%,transparent),transparent_70%)]"
          />
          <h2 className="text-3xl font-semibold tracking-tight text-on-surface">
            Describe it. Watch RudrAI build it.
          </h2>
          <p className="mx-auto mt-3 max-w-lg text-sm text-on-surface-variant">
            Go from a one-line prompt to a running, reviewed project — then push
            it straight to GitHub.
          </p>
          <div className="mt-8 flex items-center justify-center gap-4">
            <Link
              href="/workspace"
              className="rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-on-primary transition-transform active:scale-95"
            >
              Start Building
            </Link>
            <a
              href={DEMO_URL ?? "#features"}
              target={DEMO_URL ? "_blank" : undefined}
              rel={DEMO_URL ? "noopener noreferrer" : undefined}
              className="text-sm text-on-surface-variant transition-colors hover:text-on-surface"
            >
              Watch demo
            </a>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-outline-variant/60">
        <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-4 px-6 py-8 sm:flex-row sm:items-center">
          <div>
            <span className="text-base font-semibold text-primary">
              RudrAI
            </span>
            <p className="mt-1 text-xs text-on-surface-variant opacity-70">
              © 2026 RudrAI. An autonomous multi-agent coding assistant.
            </p>
          </div>
          <div className="flex items-center gap-6 text-xs text-on-surface-variant">
            <a href="#" className="hover:text-on-surface">
              Privacy
            </a>
            <a href="#" className="hover:text-on-surface">
              Terms
            </a>
            <a href="#" className="hover:text-on-surface">
              Security
            </a>
            <a href="#" className="hover:text-on-surface">
              Status
            </a>
          </div>
        </div>
      </footer>
      </div>
    </div>
  );
}

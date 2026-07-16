"use client";

import { signIn } from "next-auth/react";
import { useEffect, useState } from "react";
import { ThemeToggle } from "../components/ThemeProvider";
import { Backdrop } from "../components/Backdrop";
import { BrandMark } from "../components/BrandMark";

type Mode = "signin" | "signup";

export function LoginForm({
  githubEnabled,
  googleEnabled,
  oauthOnly = false,
}: {
  githubEnabled: boolean;
  googleEnabled: boolean;
  oauthOnly?: boolean;
}) {
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<{
    users: number;
    projects: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setStats({ users: d.users, projects: d.projects });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const oauth = async (provider: "github" | "google") => {
    setError(null);
    await signIn(provider, { callbackUrl: "/workspace" });
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === "signup") {
        const res = await fetch("/api/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, email, password }),
        });
        const data = (await res.json()) as { ok: boolean; error?: string };
        if (!data.ok) {
          setError(data.error ?? "Could not create account.");
          setLoading(false);
          return;
        }
      }

      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      if (result?.error) {
        setError(
          mode === "signup"
            ? "Account created, but sign-in failed. Try signing in."
            : "Invalid email or password.",
        );
        setLoading(false);
        return;
      }
      // Full navigation so the server session/layout picks up immediately.
      window.location.href = "/workspace";
    } catch {
      setError("Something went wrong. Please try again.");
      setLoading(false);
    }
  }

  const oauthDisabledNote =
    !githubEnabled || !googleEnabled
      ? "Add AUTH_GITHUB_ID / AUTH_GOOGLE_ID (and secrets) to .env.local to enable."
      : null;

  return (
    <div className="flex min-h-dvh bg-background text-on-background">
      {/* Left: brand / abstract artwork (dark showcase panel in both themes) */}
      <div className="relative hidden w-1/2 overflow-hidden border-r border-outline-variant bg-[#0b1220] lg:flex lg:flex-col lg:justify-between lg:p-12">
        {/* Brand login artwork + fixed dark scrim so light text stays legible */}
        <Backdrop
          src="/brand/login.jpg"
          imgClassName="bd-login bg-cover bg-center"
          overlayClassName="bg-gradient-to-tr from-black/75 via-black/25 to-transparent"
        />
        <div className="relative z-10 flex items-center gap-3">
          <BrandMark className="h-10 w-10" />
          <span className="text-xl font-semibold tracking-tight text-white">
            RudrAI
          </span>
        </div>

        <div className="relative z-10 max-w-md">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight text-white">
            Built for the future of engineering.
          </h1>
          <p className="mt-4 text-sm text-white/70">
            Experience the first AI-native development environment designed to
            accelerate your flow state and eliminate technical debt.
          </p>
        </div>

        <div className="relative z-10 text-xs text-white/60">
          {stats && stats.users > 0 ? (
            <span>
              Trusted by{" "}
              <span className="font-semibold text-white/90">
                {stats.users.toLocaleString()}
              </span>{" "}
              builder{stats.users === 1 ? "" : "s"} ·{" "}
              <span className="font-semibold text-white/90">
                {stats.projects.toLocaleString()}
              </span>{" "}
              project{stats.projects === 1 ? "" : "s"} shipped
            </span>
          ) : (
            <span>Build, preview and ship — a team of AI agents in one IDE.</span>
          )}
        </div>
      </div>

      {/* Right: auth card */}
      <div className="relative flex w-full flex-col justify-center px-6 py-12 lg:w-1/2 lg:px-24">
        <div className="absolute right-6 top-6">
          <ThemeToggle />
        </div>

        <div className="mx-auto w-full max-w-sm">
          <h2 className="text-3xl font-semibold tracking-tight text-on-surface">
            {mode === "signin" ? "Welcome back" : "Create your account"}
          </h2>
          <p className="mt-2 text-sm text-on-surface-variant">
            {mode === "signin"
              ? "Sign in to your RudrAI account to continue."
              : "Start building software by talking to AI."}
          </p>

          <div className="mt-8 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => oauth("github")}
              disabled={!githubEnabled}
              title={githubEnabled ? "Continue with GitHub" : "GitHub OAuth not configured"}
              className="flex items-center justify-center gap-2 rounded-lg border border-outline-variant bg-surface-container-low px-4 py-2.5 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-high disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span className="material-symbols-outlined !text-[18px]">code</span>
              GitHub
            </button>
            <button
              type="button"
              onClick={() => oauth("google")}
              disabled={!googleEnabled}
              title={googleEnabled ? "Continue with Google" : "Google OAuth not configured"}
              className="flex items-center justify-center gap-2 rounded-lg border border-outline-variant bg-surface-container-low px-4 py-2.5 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-high disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span className="material-symbols-outlined !text-[18px]">mail</span>
              Google
            </button>
          </div>
          {oauthDisabledNote && (
            <p className="mt-2 text-[11px] text-on-surface-variant opacity-60">
              {oauthDisabledNote}
            </p>
          )}

          {oauthOnly ? (
            <p className="mt-6 text-center text-xs text-on-surface-variant">
              We use GitHub &amp; Google so every account is a verified, real
              developer. No passwords to manage.
            </p>
          ) : (
            <>
          <div className="my-6 flex items-center gap-4">
            <span className="h-px flex-1 bg-outline-variant" />
            <span className="text-xs text-on-surface-variant">OR</span>
            <span className="h-px flex-1 bg-outline-variant" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {mode === "signup" && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-on-surface-variant">
                  Name
                </label>
                <div className="flex items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 focus-within:border-primary-container">
                  <span className="material-symbols-outlined !text-[18px] text-on-surface-variant">
                    person
                  </span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Jane Developer"
                    className="w-full bg-transparent py-2.5 text-sm text-on-surface outline-none placeholder:text-on-surface-variant/60"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-on-surface-variant">
                Email
              </label>
              <div className="flex items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 focus-within:border-primary-container">
                <span className="material-symbols-outlined !text-[18px] text-on-surface-variant">
                  mail
                </span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="dev@rudra.ai"
                  className="w-full bg-transparent py-2.5 text-sm text-on-surface outline-none placeholder:text-on-surface-variant/60"
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="block text-xs font-medium text-on-surface-variant">
                  Password
                </label>
                {mode === "signin" && (
                  <span className="text-xs text-on-surface-variant opacity-60">
                    Min 8 characters
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 focus-within:border-primary-container">
                <span className="material-symbols-outlined !text-[18px] text-on-surface-variant">
                  lock
                </span>
                <input
                  type={showPw ? "text" : "password"}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-transparent py-2.5 text-sm text-on-surface outline-none placeholder:text-on-surface-variant/60"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="text-on-surface-variant hover:text-on-surface"
                  aria-label="Toggle password visibility"
                >
                  <span className="material-symbols-outlined !text-[18px]">
                    {showPw ? "visibility_off" : "visibility"}
                  </span>
                </button>
              </div>
            </div>

            {error && (
              <p className="rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-primary py-2.5 text-sm font-semibold text-on-primary transition-transform active:scale-[0.98] disabled:opacity-50"
            >
              {loading
                ? "Please wait…"
                : mode === "signin"
                  ? "Sign In"
                  : "Create Account"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-on-surface-variant">
            {mode === "signin" ? (
              <>
                Don&apos;t have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    setError(null);
                  }}
                  className="font-medium text-primary hover:underline"
                >
                  Create account
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    setError(null);
                  }}
                  className="font-medium text-primary hover:underline"
                >
                  Sign in
                </button>
              </>
            )}
          </p>
            </>
          )}
        </div>

        <p className="absolute bottom-6 right-6 text-xs text-on-surface-variant/70">
          By continuing, you agree to our{" "}
          <a href="#" className="underline">
            Terms
          </a>{" "}
          and{" "}
          <a href="#" className="underline">
            Privacy Policy
          </a>
          .
        </p>
      </div>
    </div>
  );
}

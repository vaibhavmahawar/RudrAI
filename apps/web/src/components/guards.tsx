import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuthStore } from "../stores/authStore.js";

function Splash(): JSX.Element {
  return (
    <div className="splash" role="status" aria-live="polite">
      <span className="spinner" aria-hidden />
      <span>Loading…</span>
    </div>
  );
}

/** Blocks a route until authenticated; unauthenticated users are sent to /login (Level 7 §4). */
export function RequireAuth({ children }: { children: ReactNode }): JSX.Element {
  const status = useAuthStore((s) => s.status);
  if (status === "loading") return <Splash />;
  if (status !== "authenticated") return <Navigate to="/login" replace />;
  return <>{children}</>;
}

/** For /login and /register: an already-authenticated user is bounced to the dashboard. */
export function RedirectIfAuthed({ children }: { children: ReactNode }): JSX.Element {
  const status = useAuthStore((s) => s.status);
  if (status === "loading") return <Splash />;
  if (status === "authenticated") return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

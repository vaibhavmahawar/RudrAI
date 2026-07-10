import { create } from "zustand";
import type { AuthUser, Membership } from "../api/types.js";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  memberships: Membership[];
  activeOrgId: string | null;
  setLoading: () => void;
  setAuth: (user: AuthUser, memberships: Membership[]) => void;
  clear: () => void;
}

/** UI-side auth state (Level 7 §4). Server truth comes from `GET /auth/me`; this mirrors it. */
export const useAuthStore = create<AuthState>((set) => ({
  status: "loading",
  user: null,
  memberships: [],
  activeOrgId: null,
  setLoading: () => set({ status: "loading" }),
  setAuth: (user, memberships) =>
    set({
      status: "authenticated",
      user,
      memberships,
      activeOrgId: memberships[0]?.orgId ?? null,
    }),
  clear: () =>
    set({ status: "unauthenticated", user: null, memberships: [], activeOrgId: null }),
}));

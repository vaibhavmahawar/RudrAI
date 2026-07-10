import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../stores/authStore.js";
import { apiFetch, clearCsrfToken, type ApiError } from "./client.js";
import type { AuthResponse } from "./types.js";

export interface RegisterInput {
  email: string;
  password: string;
  name?: string;
  orgName?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

const meQueryKey = ["auth", "me"] as const;

/** Loads the current session once and mirrors it into the auth store (Level 7 §4/§10). */
export function useAuthBootstrap(): void {
  const setLoading = useAuthStore((s) => s.setLoading);
  const setAuth = useAuthStore((s) => s.setAuth);
  const clear = useAuthStore((s) => s.clear);

  const query = useQuery<AuthResponse>({
    queryKey: meQueryKey,
    queryFn: () => apiFetch<AuthResponse>("/auth/me"),
    retry: false,
    staleTime: 30_000,
  });

  useEffect(() => {
    if (query.isPending) {
      setLoading();
    } else if (query.isSuccess) {
      setAuth(query.data.user, query.data.memberships);
    } else if (query.isError) {
      clear();
    }
  }, [query.isPending, query.isSuccess, query.isError, query.data, setAuth, clear, setLoading]);
}

export function useLogin() {
  const queryClient = useQueryClient();
  const setAuth = useAuthStore((s) => s.setAuth);
  return useMutation<AuthResponse, ApiError, LoginInput>({
    mutationFn: (input) => apiFetch<AuthResponse>("/auth/login", { method: "POST", body: input }),
    onSuccess: (data) => {
      clearCsrfToken();
      setAuth(data.user, data.memberships);
      queryClient.setQueryData(meQueryKey, data);
    },
  });
}

export function useRegister() {
  const queryClient = useQueryClient();
  const setAuth = useAuthStore((s) => s.setAuth);
  return useMutation<AuthResponse, ApiError, RegisterInput>({
    mutationFn: (input) => apiFetch<AuthResponse>("/auth/register", { method: "POST", body: input }),
    onSuccess: (data) => {
      clearCsrfToken();
      setAuth(data.user, data.memberships);
      queryClient.setQueryData(meQueryKey, data);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const clear = useAuthStore((s) => s.clear);
  return useMutation<void, ApiError, void>({
    mutationFn: () => apiFetch<void>("/auth/logout", { method: "POST", csrf: true }),
    onSettled: () => {
      clearCsrfToken();
      clear();
      queryClient.clear();
    },
  });
}

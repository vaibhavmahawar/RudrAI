import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "./client.js";

/** A target-stack preset offered on the run form. `preview` = whether the live preview can render it. */
export interface StackOption {
  id: string;
  label: string;
  category: string;
  preview: "renders" | "code";
}

/** Catalogue of stack presets (single source of truth in ai-engine, proxied by the gateway). */
export function useStacks() {
  return useQuery<StackOption[]>({
    queryKey: ["stacks"],
    queryFn: async () => (await apiFetch<{ stacks: StackOption[] }>("/stacks")).stacks,
    staleTime: 5 * 60 * 1000,
  });
}

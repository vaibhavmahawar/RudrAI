import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type ApiError } from "./client.js";
import type { Approval, ApprovalStatus } from "./types.js";

const approvalsKey = (projectId: string, status?: ApprovalStatus) =>
  ["projects", projectId, "approvals", status ?? "all"] as const;

/** Reviewer queue for a project (M24). Defaults to pending gates. */
export function useApprovals(projectId: string, status: ApprovalStatus = "PENDING") {
  return useQuery<Approval[]>({
    queryKey: approvalsKey(projectId, status),
    queryFn: async () => {
      const params = status ? `?status=${status}` : "";
      return (await apiFetch<{ approvals: Approval[] }>(`/projects/${projectId}/approvals${params}`))
        .approvals;
    },
  });
}

export interface DecideInput {
  decision: "APPROVED" | "REJECTED";
  reason?: string;
  /** Optional stack override chosen at the stack gate; omit to accept the proposed stack. */
  stack?: string;
}

/** Approve/reject a gate; on success refresh the project's approvals + runs. */
export function useDecideApproval(projectId: string) {
  const qc = useQueryClient();
  return useMutation<Approval, ApiError, { approvalId: string } & DecideInput>({
    mutationFn: ({ approvalId, decision, reason, stack }) =>
      apiFetch<Approval>(`/approvals/${approvalId}/decision`, {
        method: "POST",
        body: { decision, reason, stack },
        csrf: true,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["projects", projectId, "approvals"] });
      void qc.invalidateQueries({ queryKey: ["projects", projectId, "runs"] });
    },
  });
}

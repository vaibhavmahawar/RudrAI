import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, type ApiError } from "./client.js";
import type { Member, MembershipRole, OrgSummary } from "./types.js";

const orgsKey = ["orgs"] as const;
const orgKey = (orgId: string) => ["orgs", orgId] as const;
const membersKey = (orgId: string) => ["orgs", orgId, "members"] as const;

export function useMyOrgs() {
  return useQuery<OrgSummary[]>({
    queryKey: orgsKey,
    queryFn: async () => {
      const res = await apiFetch<{ organizations: OrgSummary[] }>("/orgs");
      return res.organizations;
    },
  });
}

export function useOrg(orgId: string | null) {
  return useQuery<OrgSummary>({
    queryKey: orgId ? orgKey(orgId) : ["orgs", "none"],
    queryFn: () => apiFetch<OrgSummary>(`/orgs/${orgId!}`),
    enabled: !!orgId,
  });
}

export function useMembers(orgId: string | null) {
  return useQuery<Member[]>({
    queryKey: orgId ? membersKey(orgId) : ["orgs", "none", "members"],
    queryFn: async () => {
      const res = await apiFetch<{ members: Member[] }>(`/orgs/${orgId!}/members`);
      return res.members;
    },
    enabled: !!orgId,
  });
}

export function useAddMember(orgId: string) {
  const qc = useQueryClient();
  return useMutation<Member, ApiError, { email: string }>({
    mutationFn: (body) =>
      apiFetch<Member>(`/orgs/${orgId}/members`, { method: "POST", body, csrf: true }),
    onSuccess: () => qc.invalidateQueries({ queryKey: membersKey(orgId) }),
  });
}

export function useChangeRole(orgId: string) {
  const qc = useQueryClient();
  return useMutation<Member, ApiError, { userId: string; role: MembershipRole }>({
    mutationFn: ({ userId, role }) =>
      apiFetch<Member>(`/orgs/${orgId}/members/${userId}`, {
        method: "PATCH",
        body: { role },
        csrf: true,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: membersKey(orgId) }),
  });
}

export function useRemoveMember(orgId: string) {
  const qc = useQueryClient();
  return useMutation<void, ApiError, { userId: string }>({
    mutationFn: ({ userId }) =>
      apiFetch<void>(`/orgs/${orgId}/members/${userId}`, { method: "DELETE", csrf: true }),
    onSuccess: () => qc.invalidateQueries({ queryKey: membersKey(orgId) }),
  });
}

export function useRenameOrg(orgId: string) {
  const qc = useQueryClient();
  return useMutation<OrgSummary, ApiError, { name: string }>({
    mutationFn: (body) =>
      apiFetch<OrgSummary>(`/orgs/${orgId}`, { method: "PATCH", body, csrf: true }),
    onSuccess: (org) => {
      qc.invalidateQueries({ queryKey: orgKey(orgId) });
      qc.invalidateQueries({ queryKey: orgsKey });
      return org;
    },
  });
}

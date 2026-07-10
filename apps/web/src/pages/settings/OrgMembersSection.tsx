import { useState } from "react";
import { useMembers, useOrg, useRenameOrg } from "../../api/orgs.js";
import { useAuthStore } from "../../stores/authStore.js";
import { AddMemberForm } from "../../features/members/AddMemberForm.js";
import { MembersTable } from "../../features/members/MembersTable.js";

export function OrgMembersSection(): JSX.Element {
  const activeOrgId = useAuthStore((s) => s.activeOrgId);
  const org = useOrg(activeOrgId);
  const members = useMembers(activeOrgId);
  const rename = useRenameOrg(activeOrgId ?? "");
  const [name, setName] = useState<string | null>(null);

  if (!activeOrgId) return <p style={{ color: "var(--muted)" }}>No active organization.</p>;
  if (org.isPending || members.isPending) return <p style={{ color: "var(--muted)" }}>Loading…</p>;
  if (org.isError || members.isError)
    return <p className="form-error">Failed to load organization.</p>;

  const canManage = org.data.role === "OWNER" || org.data.role === "ADMIN";
  const currentName = name ?? org.data.name;

  return (
    <div>
      <div className="card">
        <h2 style={{ marginTop: 0, fontSize: 16 }}>Organization</h2>
        {canManage ? (
          <form
            className="add-member-row"
            onSubmit={(e) => {
              e.preventDefault();
              rename.mutate({ name: currentName });
            }}
          >
            <input
              value={currentName}
              onChange={(e) => setName(e.target.value)}
              aria-label="Organization name"
            />
            <button className="btn-inline" type="submit" disabled={rename.isPending}>
              {rename.isPending ? "Saving…" : "Rename"}
            </button>
          </form>
        ) : (
          <p style={{ margin: 0 }}>{org.data.name}</p>
        )}
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0, fontSize: 16 }}>Members</h2>
        {canManage && <AddMemberForm orgId={activeOrgId} />}
        <MembersTable orgId={activeOrgId} members={members.data} canManage={canManage} />
      </div>
    </div>
  );
}

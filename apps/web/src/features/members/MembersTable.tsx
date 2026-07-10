import { useChangeRole, useRemoveMember } from "../../api/orgs.js";
import { ApiError } from "../../api/client.js";
import type { Member, MembershipRole } from "../../api/types.js";

const ROLES: MembershipRole[] = ["OWNER", "ADMIN", "MEMBER"];

export function MembersTable({
  orgId,
  members,
  canManage,
}: {
  orgId: string;
  members: Member[];
  canManage: boolean;
}): JSX.Element {
  const changeRole = useChangeRole(orgId);
  const removeMember = useRemoveMember(orgId);

  const ownerCount = members.filter((m) => m.role === "OWNER").length;
  const actionError =
    (changeRole.error instanceof ApiError && changeRole.error) ||
    (removeMember.error instanceof ApiError && removeMember.error) ||
    null;

  return (
    <div>
      {actionError && <div className="form-error">{actionError.message}</div>}
      <table className="members-table">
        <thead>
          <tr>
            <th>Member</th>
            <th>Role</th>
            {canManage && <th aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {members.map((m) => {
            const isLastOwner = m.role === "OWNER" && ownerCount <= 1;
            return (
              <tr key={m.userId}>
                <td>
                  <div className="member-name">{m.name ?? m.email}</div>
                  <div className="member-email">{m.email}</div>
                </td>
                <td>
                  {canManage ? (
                    <select
                      value={m.role}
                      disabled={isLastOwner || changeRole.isPending}
                      onChange={(e) =>
                        changeRole.mutate({ userId: m.userId, role: e.target.value as MembershipRole })
                      }
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="role-pill">{m.role}</span>
                  )}
                </td>
                {canManage && (
                  <td style={{ textAlign: "right" }}>
                    <button
                      className="btn-danger"
                      disabled={isLastOwner || removeMember.isPending}
                      title={isLastOwner ? "An org must keep at least one owner" : "Remove member"}
                      onClick={() => removeMember.mutate({ userId: m.userId })}
                    >
                      Remove
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

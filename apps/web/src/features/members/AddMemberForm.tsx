import { useState, type FormEvent } from "react";
import { useAddMember } from "../../api/orgs.js";
import { ApiError } from "../../api/client.js";

export function AddMemberForm({ orgId }: { orgId: string }): JSX.Element {
  const addMember = useAddMember(orgId);
  const [email, setEmail] = useState("");

  const errorMessage = addMember.error instanceof ApiError ? addMember.error.message : null;

  function onSubmit(e: FormEvent): void {
    e.preventDefault();
    if (!email) return;
    addMember.mutate({ email }, { onSuccess: () => setEmail("") });
  }

  return (
    <form className="add-member" onSubmit={onSubmit}>
      <div className="add-member-row">
        <input
          type="email"
          placeholder="teammate@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-label="Member email"
        />
        <button className="btn-inline" type="submit" disabled={addMember.isPending}>
          {addMember.isPending ? "Adding…" : "Add member"}
        </button>
      </div>
      {errorMessage && <div className="error">{errorMessage}</div>}
    </form>
  );
}

import { useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useApprovals, useDecideApproval } from "../../api/approvals.js";
import { useStacks } from "../../api/stacks.js";
import type { Approval, ApprovalStatus } from "../../api/types.js";
import type { ProjectContext } from "./ProjectLayout.js";

function statusBadge(status: ApprovalStatus): string {
  if (status === "APPROVED") return "status-badge status-ok";
  if (status === "REJECTED") return "status-badge status-err";
  return "status-badge status-live";
}

function ApprovalCard({ approval, projectId }: { approval: Approval; projectId: string }): JSX.Element {
  const decide = useDecideApproval(projectId);
  const stacks = useStacks();
  const [reason, setReason] = useState("");
  // Empty = accept the agent's proposed stack; otherwise the reviewer's override.
  const [stackOverride, setStackOverride] = useState("");
  const pending = approval.status === "PENDING";
  const busy = decide.isPending;
  const hasStack = approval.proposedStack !== null;

  const stackLabel = (id: string): string =>
    stacks.data?.find((s) => s.id === id)?.label ?? id;

  return (
    <div className="approval-card">
      <div className="approval-head">
        <Link to={`../runs/${approval.runId}`} className="approval-req">
          {approval.requirement}
        </Link>
        <span className={statusBadge(approval.status)}>{approval.status}</span>
      </div>

      <p className="approval-kind">
        Gate: {approval.kind} · {hasStack ? "proposed stack + plan" : "proposed plan"}
      </p>

      {hasStack && (
        <div className="approval-stack">
          <p className="approval-stack-head">
            <span className="role-badge">Stack</span>
            <span>{stackLabel(approval.proposedStack!)}</span>
          </p>
          {approval.stackRationale && (
            <p className="approval-stack-why">{approval.stackRationale}</p>
          )}
          {pending && (
            <label className="approval-stack-pick">
              Use a different stack:
              <select
                className="input"
                value={stackOverride}
                onChange={(e) => setStackOverride(e.target.value)}
                disabled={busy || stacks.isPending}
              >
                <option value="">Keep proposed ({stackLabel(approval.proposedStack!)})</option>
                {stacks.data
                  ?.filter((s) => s.id !== approval.proposedStack)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>
      )}

      <ol className="approval-plan">
        {approval.plan.map((step, i) => (
          <li key={i}>
            <span className="role-badge">{step.roleType}</span>
            <span>{step.title}</span>
          </li>
        ))}
        {approval.plan.length === 0 && <li style={{ color: "var(--muted)" }}>Empty plan.</li>}
      </ol>

      {approval.reason && <p className="approval-reason">Reason: {approval.reason}</p>}

      {pending && (
        <div className="approval-actions">
          <input
            className="input"
            placeholder="Optional reason…"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              decide.mutate({
                approvalId: approval.id,
                decision: "APPROVED",
                reason: reason.trim() || undefined,
                stack: stackOverride || undefined,
              })
            }
          >
            {stackOverride ? `Approve with ${stackLabel(stackOverride)}` : "Approve"}
          </button>
          <button
            className="btn-ghost"
            disabled={busy}
            onClick={() =>
              decide.mutate({
                approvalId: approval.id,
                decision: "REJECTED",
                reason: reason.trim() || undefined,
              })
            }
          >
            Reject
          </button>
        </div>
      )}
      {decide.isError && <p className="form-error">{decide.error.message}</p>}
    </div>
  );
}

export function ApprovalsPage(): JSX.Element {
  const { project } = useOutletContext<ProjectContext>();
  const [status, setStatus] = useState<ApprovalStatus>("PENDING");
  const approvals = useApprovals(project.id, status);

  return (
    <div className="card">
      <div className="event-head">
        <h2 style={{ marginTop: 0 }}>Approvals</h2>
        <select
          className="input event-filter"
          value={status}
          onChange={(e) => setStatus(e.target.value as ApprovalStatus)}
        >
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>

      {approvals.isPending && <p style={{ color: "var(--muted)" }}>Loading…</p>}
      {approvals.data && approvals.data.length === 0 && (
        <p style={{ color: "var(--muted)" }}>Nothing {status.toLowerCase()}.</p>
      )}
      <div className="approval-list">
        {approvals.data?.map((a) => (
          <ApprovalCard key={a.id} approval={a} projectId={project.id} />
        ))}
      </div>
    </div>
  );
}

import { useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import {
  useCreateEvalSuite,
  useEvalSuites,
  useEvaluateRun,
  useProjectEvaluations,
} from "../../api/eval.js";
import { useRuns } from "../../api/runs.js";
import type { EvalResult, EvalSuite } from "../../api/types.js";
import type { ProjectContext } from "./ProjectLayout.js";

/** Parse a textarea of `key: description` lines into criteria (weight defaults to 1 server-side). */
function parseCriteria(text: string): { key: string; description: string }[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf(":");
      if (idx === -1) return { key: line, description: "" };
      return { key: line.slice(0, idx).trim(), description: line.slice(idx + 1).trim() };
    })
    .filter((c) => c.key);
}

function verdictClass(verdict: string): string {
  if (verdict === "PASS") return "status-badge status-ok";
  if (verdict === "FAIL") return "status-badge status-err";
  return "status-badge status-muted";
}

function SuiteForm({ projectId }: { projectId: string }): JSX.Element {
  const create = useCreateEvalSuite(projectId);
  const [name, setName] = useState("");
  const [criteriaText, setCriteriaText] = useState(
    "correctness: Does the work meet the requirement?\nclarity: Is the output clear and well-structured?",
  );
  const [threshold, setThreshold] = useState("3");

  const submit = (e: React.FormEvent): void => {
    e.preventDefault();
    const criteria = parseCriteria(criteriaText);
    if (!name.trim() || criteria.length === 0) return;
    create.mutate(
      { name: name.trim(), criteria, passThreshold: Number(threshold) || 3 },
      { onSuccess: () => setName("") },
    );
  };

  return (
    <form onSubmit={submit}>
      <input
        className="input"
        placeholder="Suite name, e.g. Baseline quality"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <textarea
        className="input"
        rows={4}
        placeholder="One criterion per line — key: description"
        value={criteriaText}
        onChange={(e) => setCriteriaText(e.target.value)}
      />
      <label className="eval-threshold">
        <span>Pass threshold (0–5)</span>
        <input
          className="input"
          type="number"
          min={0}
          max={5}
          step={0.5}
          value={threshold}
          onChange={(e) => setThreshold(e.target.value)}
        />
      </label>
      {create.isError && <p className="form-error">{create.error.message}</p>}
      <button className="btn" type="submit" disabled={create.isPending}>
        {create.isPending ? "Saving…" : "Create suite"}
      </button>
    </form>
  );
}

function EvaluateForm({
  projectId,
  suites,
}: {
  projectId: string;
  suites: EvalSuite[];
}): JSX.Element {
  const runs = useRuns(projectId);
  const evaluate = useEvaluateRun(projectId);
  const [runId, setRunId] = useState("");
  const [suiteId, setSuiteId] = useState("");

  const completed = useMemo(
    () => (runs.data ?? []).filter((r) => r.status === "COMPLETED"),
    [runs.data],
  );

  const submit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!runId || !suiteId) return;
    evaluate.mutate({ runId, suiteId });
  };

  if (suites.length === 0) {
    return <p style={{ color: "var(--muted)" }}>Create a suite first.</p>;
  }

  return (
    <form onSubmit={submit} className="eval-run-form">
      <select className="input" value={runId} onChange={(e) => setRunId(e.target.value)}>
        <option value="">Select a completed run…</option>
        {completed.map((r) => (
          <option key={r.id} value={r.id}>
            {r.requirement.slice(0, 60)}
          </option>
        ))}
      </select>
      <select className="input" value={suiteId} onChange={(e) => setSuiteId(e.target.value)}>
        <option value="">Select a suite…</option>
        {suites.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <button className="btn" type="submit" disabled={evaluate.isPending || !runId || !suiteId}>
        {evaluate.isPending ? "Judging…" : "Evaluate"}
      </button>
      {completed.length === 0 && !runs.isPending && (
        <p style={{ color: "var(--muted)" }}>No completed runs to evaluate yet.</p>
      )}
      {evaluate.isError && <p className="form-error">{evaluate.error.message}</p>}
    </form>
  );
}

function ResultCard({ result }: { result: EvalResult }): JSX.Element {
  return (
    <div className="eval-result">
      <div className="eval-result-head">
        <span className="eval-suite-name">{result.suiteName}</span>
        <span className={verdictClass(result.verdict)}>{result.verdict}</span>
        <span className="eval-overall">
          {result.overallScore === null ? "—" : `${result.overallScore.toFixed(2)} / 5`}
        </span>
      </div>
      {result.summary && <p className="eval-summary">{result.summary}</p>}
      <ul className="eval-scores">
        {result.scores.map((s) => (
          <li key={s.key}>
            <span className="eval-score-key">{s.key}</span>
            <span className="eval-score-val">{s.score === null ? "unscored" : `${s.score}/5`}</span>
            {s.rationale && <span className="eval-score-why">{s.rationale}</span>}
          </li>
        ))}
      </ul>
      <p className="eval-result-meta">
        {new Date(result.createdAt).toLocaleString()}
        {result.model ? ` · ${result.model}` : ""}
      </p>
    </div>
  );
}

export function EvalPage(): JSX.Element {
  const { project } = useOutletContext<ProjectContext>();
  const suites = useEvalSuites(project.id);
  const results = useProjectEvaluations(project.id);

  return (
    <div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>New eval suite</h2>
        <p style={{ color: "var(--muted)", marginTop: 0 }}>
          A weighted rubric. An LLM-as-judge scores a completed run against these criteria.
        </p>
        <SuiteForm projectId={project.id} />
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Evaluate a run</h2>
        <EvaluateForm projectId={project.id} suites={suites.data ?? []} />
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Suites</h2>
        {suites.isPending && <p style={{ color: "var(--muted)" }}>Loading…</p>}
        {suites.data && suites.data.length === 0 && (
          <p style={{ color: "var(--muted)" }}>No suites yet.</p>
        )}
        <div className="eval-suite-list">
          {suites.data?.map((s) => (
            <div key={s.id} className="eval-suite-row">
              <div className="eval-suite-row-head">
                <span className="eval-suite-name">{s.name}</span>
                <span className="eval-suite-thresh">pass ≥ {s.passThreshold}</span>
              </div>
              <div className="eval-criteria-tags">
                {s.criteria.map((c) => (
                  <span key={c.key} className="role-badge" title={c.description}>
                    {c.key}
                    {c.weight !== 1 ? ` ×${c.weight}` : ""}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Results</h2>
        {results.isPending && <p style={{ color: "var(--muted)" }}>Loading…</p>}
        {results.data && results.data.length === 0 && (
          <p style={{ color: "var(--muted)" }}>No evaluations yet.</p>
        )}
        <div className="eval-result-list">
          {results.data?.map((r) => (
            <ResultCard key={r.id} result={r} />
          ))}
        </div>
      </div>
    </div>
  );
}

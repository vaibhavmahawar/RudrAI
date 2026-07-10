import { useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { EVENT_CATALOG, EVENT_TYPES, type EventSeverity, useEvents } from "../../api/events.js";
import type { ActivityEvent } from "../../api/types.js";
import type { ProjectContext } from "./ProjectLayout.js";

function severityClass(severity: EventSeverity): string {
  return `event-dot event-dot-${severity}`;
}

function describe(event: ActivityEvent): { label: string; severity: EventSeverity } {
  const meta = EVENT_CATALOG[event.type];
  return meta ?? { label: event.type, severity: "info" };
}

function EventRow({ event }: { event: ActivityEvent }): JSX.Element {
  const { label, severity } = describe(event);
  const body = (
    <>
      <span className={severityClass(severity)} aria-hidden />
      <span className="event-label">{label}</span>
      <span className="event-actor">{event.actorType.toLowerCase()}</span>
      <span className="run-time">{new Date(event.createdAt).toLocaleString()}</span>
    </>
  );
  return event.runId ? (
    <Link to={`../runs/${event.runId}`} className="event-row event-row-link">
      {body}
    </Link>
  ) : (
    <div className="event-row">{body}</div>
  );
}

export function ActivityPage(): JSX.Element {
  const { project } = useOutletContext<ProjectContext>();
  const [type, setType] = useState<string>("");
  const feed = useEvents(project.id, type ? { type } : {});
  const events = feed.data?.pages.flatMap((p) => p.events) ?? [];

  return (
    <div className="card">
      <div className="event-head">
        <h2 style={{ marginTop: 0 }}>Activity</h2>
        <select
          className="input event-filter"
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          <option value="">All events</option>
          {EVENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {EVENT_CATALOG[t]!.label}
            </option>
          ))}
        </select>
      </div>

      {feed.isPending && <p style={{ color: "var(--muted)" }}>Loading…</p>}
      {feed.isError && <p className="form-error">Could not load activity.</p>}
      {feed.data && events.length === 0 && (
        <p style={{ color: "var(--muted)" }}>No activity yet.</p>
      )}

      <div className="event-list">
        {events.map((event) => (
          <EventRow key={event.id} event={event} />
        ))}
      </div>

      {feed.hasNextPage && (
        <button
          className="btn-ghost"
          type="button"
          onClick={() => void feed.fetchNextPage()}
          disabled={feed.isFetchingNextPage}
        >
          {feed.isFetchingNextPage ? "Loading…" : "Load more"}
        </button>
      )}
    </div>
  );
}

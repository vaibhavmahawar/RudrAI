import { Link } from "react-router-dom";
import { OrgMembersSection } from "./OrgMembersSection.js";

export function SettingsPage(): JSX.Element {
  return (
    <div className="dash">
      <div className="dash-header">
        <div>
          <h1 style={{ margin: 0 }}>Settings</h1>
          <p style={{ color: "var(--muted)", margin: "4px 0 0" }}>Organization &amp; members</p>
        </div>
        <Link className="btn-ghost" to="/dashboard">
          Back to dashboard
        </Link>
      </div>
      <OrgMembersSection />
    </div>
  );
}

import { Navigate, Route, Routes } from "react-router-dom";
import { useAuthBootstrap } from "./api/auth.js";
import { RedirectIfAuthed, RequireAuth } from "./components/guards.js";
import { LoginPage } from "./pages/login/LoginPage.js";
import { RegisterPage } from "./pages/register/RegisterPage.js";
import { DashboardPage } from "./pages/dashboard/DashboardPage.js";
import { SettingsPage } from "./pages/settings/SettingsPage.js";
import { ProjectsListPage } from "./pages/projects/ProjectsListPage.js";
import { PromptsPage } from "./pages/prompts/PromptsPage.js";
import { ProjectLayout } from "./pages/project/ProjectLayout.js";
import { ProjectOverviewPage } from "./pages/project/ProjectOverviewPage.js";
import { RolesPage } from "./pages/project/RolesPage.js";
import { LandingPage } from "./pages/landing/LandingPage.js";
import { ProjectSettingsPage } from "./pages/project/ProjectSettingsPage.js";
import { RunsListPage } from "./pages/project/RunsListPage.js";
import { RunTimelinePage } from "./pages/project/RunTimelinePage.js";
import { ActivityPage } from "./pages/project/ActivityPage.js";
import { ApprovalsPage } from "./pages/project/ApprovalsPage.js";
import { EvalPage } from "./pages/project/EvalPage.js";
import { GraphPage } from "./pages/project/GraphPage.js";

export function App(): JSX.Element {
  useAuthBootstrap();

  return (
    <Routes>
      <Route
        path="/login"
        element={
          <RedirectIfAuthed>
            <LoginPage />
          </RedirectIfAuthed>
        }
      />
      <Route
        path="/register"
        element={
          <RedirectIfAuthed>
            <RegisterPage />
          </RedirectIfAuthed>
        }
      />
      <Route
        path="/dashboard"
        element={
          <RequireAuth>
            <DashboardPage />
          </RequireAuth>
        }
      />
      <Route
        path="/settings"
        element={
          <RequireAuth>
            <SettingsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/projects"
        element={
          <RequireAuth>
            <ProjectsListPage />
          </RequireAuth>
        }
      />
      <Route
        path="/prompts"
        element={
          <RequireAuth>
            <PromptsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/projects/:projectId"
        element={
          <RequireAuth>
            <ProjectLayout />
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="overview" element={<ProjectOverviewPage />} />
        <Route path="roles" element={<RolesPage />} />
        <Route path="runs" element={<RunsListPage />} />
        <Route path="runs/:runId" element={<RunTimelinePage />} />
        <Route path="graph" element={<GraphPage />} />
        <Route path="eval" element={<EvalPage />} />
        <Route path="activity" element={<ActivityPage />} />
        <Route path="approvals" element={<ApprovalsPage />} />
        <Route path="settings" element={<ProjectSettingsPage />} />
      </Route>
      <Route path="/" element={<LandingPage />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

import { exportToGitHub, getGitHubStatus } from "@/lib/github";
import { getOwnedProjectByWorkspace } from "@/lib/authz";

export const maxDuration = 300;

// Lets the UI check whether GitHub is configured (and to which account) before
// it triggers a push, so nothing is created silently.
export async function GET() {
  return Response.json(await getGitHubStatus());
}

export async function POST(req: Request) {
  const {
    workspaceId,
    repoName,
    private: isPrivate,
  } = (await req.json()) as {
    workspaceId?: string;
    repoName?: string;
    private?: boolean;
  };
  if (!workspaceId) {
    return new Response("Missing workspaceId", { status: 400 });
  }
  if (!(await getOwnedProjectByWorkspace(workspaceId)))
    return new Response("Forbidden", { status: 403 });
  try {
    const result = await exportToGitHub(
      workspaceId,
      repoName || workspaceId,
      isPrivate ?? true,
    );
    return Response.json({ ok: true, ...result });
  } catch (e) {
    return Response.json({
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

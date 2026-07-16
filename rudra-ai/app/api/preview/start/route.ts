import { startPreview, snapshot, type PreviewMode } from "@/lib/preview";
import { getOwnedProjectByWorkspace } from "@/lib/authz";

export const maxDuration = 300;

export async function POST(req: Request) {
  const { workspaceId, mode } = (await req.json()) as {
    workspaceId?: string;
    mode?: PreviewMode;
  };
  if (!workspaceId) {
    return new Response("Missing workspaceId", { status: 400 });
  }
  if (!(await getOwnedProjectByWorkspace(workspaceId)))
    return new Response("Forbidden", { status: 403 });
  const runMode: PreviewMode = mode === "device" ? "device" : "web";
  // Run in the background; the client polls /status for progress.
  startPreview(workspaceId, runMode).catch((e) =>
    console.error("[preview] start:", e),
  );
  return Response.json(snapshot(workspaceId));
}

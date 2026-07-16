import { stopPreview, snapshot } from "@/lib/preview";
import { getOwnedProjectByWorkspace } from "@/lib/authz";

export async function POST(req: Request) {
  const { workspaceId } = (await req.json()) as { workspaceId?: string };
  if (!workspaceId) {
    return new Response("Missing workspaceId", { status: 400 });
  }
  if (!(await getOwnedProjectByWorkspace(workspaceId)))
    return new Response("Forbidden", { status: 403 });
  stopPreview(workspaceId);
  return Response.json(snapshot(workspaceId));
}

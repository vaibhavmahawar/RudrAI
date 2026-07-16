import type { NextRequest } from "next/server";
import { listWorkspaceFiles } from "@/lib/workspace";
import { getOwnedProjectByWorkspace } from "@/lib/authz";

export async function GET(req: NextRequest) {
  const ws = req.nextUrl.searchParams.get("ws");
  if (!ws) return Response.json({ files: [] });
  if (!(await getOwnedProjectByWorkspace(ws)))
    return new Response("Forbidden", { status: 403 });
  try {
    const files = await listWorkspaceFiles(ws);
    return Response.json({ files });
  } catch {
    return Response.json({ files: [] });
  }
}

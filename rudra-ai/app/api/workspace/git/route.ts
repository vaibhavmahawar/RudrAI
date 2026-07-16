import type { NextRequest } from "next/server";
import { gitStatus } from "@/lib/workspace";
import { getOwnedProjectByWorkspace } from "@/lib/authz";

export async function GET(req: NextRequest) {
  const ws = req.nextUrl.searchParams.get("ws");
  if (!ws) return new Response("Missing ws", { status: 400 });
  if (!(await getOwnedProjectByWorkspace(ws)))
    return new Response("Forbidden", { status: 403 });
  try {
    const result = await gitStatus(ws);
    return Response.json(result);
  } catch {
    return Response.json({ repo: false, statuses: {} });
  }
}

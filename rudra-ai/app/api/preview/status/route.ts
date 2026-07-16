import type { NextRequest } from "next/server";
import { snapshot } from "@/lib/preview";
import { getOwnedProjectByWorkspace } from "@/lib/authz";

export async function GET(req: NextRequest) {
  const ws = req.nextUrl.searchParams.get("ws");
  if (!ws) return new Response("Missing ws", { status: 400 });
  if (!(await getOwnedProjectByWorkspace(ws)))
    return new Response("Forbidden", { status: 403 });
  return Response.json(snapshot(ws));
}

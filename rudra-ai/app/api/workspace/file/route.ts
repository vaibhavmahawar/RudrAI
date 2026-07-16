import type { NextRequest } from "next/server";
import { readWorkspaceFile, writeWorkspaceFile } from "@/lib/workspace";
import { getOwnedProjectByWorkspace } from "@/lib/authz";

export async function GET(req: NextRequest) {
  const ws = req.nextUrl.searchParams.get("ws");
  const filePath = req.nextUrl.searchParams.get("path");
  if (!ws || !filePath) {
    return new Response("Missing ws or path", { status: 400 });
  }
  if (!(await getOwnedProjectByWorkspace(ws)))
    return new Response("Forbidden", { status: 403 });
  try {
    const content = await readWorkspaceFile(ws, filePath);
    if (content == null) return new Response("Not found", { status: 404 });
    return Response.json({ path: filePath, content });
  } catch {
    return new Response("Error", { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const { ws, path: filePath, content } = (await req
    .json()
    .catch(() => ({}))) as { ws?: string; path?: string; content?: string };
  if (!ws || !filePath || typeof content !== "string") {
    return new Response("Missing ws, path, or content", { status: 400 });
  }
  if (!(await getOwnedProjectByWorkspace(ws)))
    return new Response("Forbidden", { status: 403 });
  try {
    await writeWorkspaceFile(ws, filePath, content);
    return Response.json({ ok: true, path: filePath });
  } catch {
    return new Response("Error", { status: 500 });
  }
}

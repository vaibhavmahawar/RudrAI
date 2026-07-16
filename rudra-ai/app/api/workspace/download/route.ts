import type { NextRequest } from "next/server";
import { zipWorkspace } from "@/lib/workspace";
import { getOwnedProjectByWorkspace } from "@/lib/authz";

function safeName(name: string): string {
  return (
    name
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, "-")
      .replace(/^-+|-+$/g, "") || "rudra-project"
  );
}

export async function GET(req: NextRequest) {
  const ws = req.nextUrl.searchParams.get("ws");
  if (!ws) return new Response("Missing ws", { status: 400 });
  const project = await getOwnedProjectByWorkspace(ws);
  if (!project) return new Response("Forbidden", { status: 403 });

  try {
    const zip = await zipWorkspace(ws);
    return new Response(new Uint8Array(zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${safeName(project.name)}.zip"`,
        "Content-Length": String(zip.length),
      },
    });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "Zip failed", {
      status: 500,
    });
  }
}

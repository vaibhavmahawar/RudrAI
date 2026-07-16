import { promises as fs } from "node:fs";
import { getOwnedProject } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { workspaceDir } from "@/lib/workspace";
import { stopPreview } from "@/lib/preview";

type Scope = "fullstack" | "frontend" | "backend" | "mobile";
const SCOPES: Scope[] = ["fullstack", "frontend", "backend", "mobile"];

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const project = await getOwnedProject(id);
  if (!project) return new Response("Not found", { status: 404 });

  const messages = await prisma.message.findMany({
    where: { projectId: id },
    orderBy: { createdAt: "asc" },
    select: { id: true, role: true, parts: true },
  });

  return Response.json({
    project: {
      id: project.id,
      name: project.name,
      scope: project.scope,
      stack: project.stack,
      mcpConfig: project.mcpConfig,
      workspaceId: project.workspaceId,
    },
    messages: messages.map((m) => ({
      id: m.id,
      role: m.role,
      parts: safeParse(m.parts),
    })),
  });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const project = await getOwnedProject(id);
  if (!project) return new Response("Not found", { status: 404 });

  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    scope?: string;
    stack?: string;
    mcpConfig?: unknown;
  };

  const data: {
    name?: string;
    scope?: string;
    stack?: string;
    mcpConfig?: string;
  } = {};
  if (typeof body.name === "string" && body.name.trim())
    data.name = body.name.trim().slice(0, 80);
  if (SCOPES.includes(body.scope as Scope)) data.scope = body.scope;
  if (typeof body.stack === "string") data.stack = body.stack.slice(0, 60);
  if (body.mcpConfig !== undefined) {
    // Accept an object (stored as JSON) or null to clear the selection.
    data.mcpConfig =
      body.mcpConfig === null ? undefined : JSON.stringify(body.mcpConfig);
  }

  const updated = await prisma.project.update({
    where: { id },
    data,
    select: {
      id: true,
      name: true,
      scope: true,
      stack: true,
      mcpConfig: true,
      workspaceId: true,
      updatedAt: true,
    },
  });
  return Response.json({ project: updated });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const project = await getOwnedProject(id);
  if (!project) return new Response("Not found", { status: 404 });

  try {
    stopPreview(project.workspaceId);
  } catch {
    /* preview may not be running */
  }
  await fs
    .rm(workspaceDir(project.workspaceId), { recursive: true, force: true })
    .catch(() => {});
  await prisma.project.delete({ where: { id } });

  return Response.json({ ok: true });
}

function safeParse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return [];
  }
}

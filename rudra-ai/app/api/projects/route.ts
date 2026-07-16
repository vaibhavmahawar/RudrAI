import { randomUUID } from "node:crypto";
import { currentUserId } from "@/lib/authz";
import { prisma } from "@/lib/prisma";

type Scope = "fullstack" | "frontend" | "backend" | "mobile";
const SCOPES: Scope[] = ["fullstack", "frontend", "backend", "mobile"];

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const projects = await prisma.project.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      name: true,
      scope: true,
      stack: true,
      workspaceId: true,
      updatedAt: true,
    },
  });
  return Response.json({ projects });
}

export async function POST(req: Request) {
  const userId = await currentUserId();
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    scope?: string;
  };
  const name = (body.name ?? "").trim() || "Untitled Project";
  const scope: Scope = SCOPES.includes(body.scope as Scope)
    ? (body.scope as Scope)
    : "fullstack";

  const project = await prisma.project.create({
    data: {
      userId,
      name: name.slice(0, 80),
      scope,
      workspaceId: `ws_${randomUUID().replace(/-/g, "")}`,
    },
    select: {
      id: true,
      name: true,
      scope: true,
      stack: true,
      workspaceId: true,
      updatedAt: true,
    },
  });

  return Response.json({ project });
}

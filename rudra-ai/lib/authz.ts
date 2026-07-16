import { auth } from "./auth";
import { prisma } from "./prisma";

/** Returns the signed-in user's id, or null if unauthenticated. */
export async function currentUserId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

/**
 * Loads a project by its on-disk workspaceId and verifies the current user owns
 * it. Returns the project or null (unauthenticated / not found / not owner).
 */
export async function getOwnedProjectByWorkspace(workspaceId: string) {
  const userId = await currentUserId();
  if (!userId) return null;
  const project = await prisma.project.findUnique({ where: { workspaceId } });
  if (!project || project.userId !== userId) return null;
  return project;
}

/** Loads a project by id and verifies ownership. */
export async function getOwnedProject(projectId: string) {
  const userId = await currentUserId();
  if (!userId) return null;
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project || project.userId !== userId) return null;
  return project;
}

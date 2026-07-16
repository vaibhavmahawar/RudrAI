import { auth } from "./auth";
import { prisma } from "./prisma";

// When SKIP_AUTH=true (self-hosted / local dev), all auth checks are bypassed
// and the single "local" user owns everything.
const skipAuth = process.env.SKIP_AUTH === "true";
const LOCAL_USER_ID = "__local__";

// Lazily ensure the synthetic local user exists so projects (which FK to User)
// can be created in no-login mode. Memoized so it runs at most once per process.
let localUserReady: Promise<void> | null = null;
function ensureLocalUser(): Promise<void> {
  if (!localUserReady) {
    localUserReady = prisma.user
      .upsert({
        where: { id: LOCAL_USER_ID },
        update: {},
        create: {
          id: LOCAL_USER_ID,
          name: "Local User",
          email: "local@rudra.local",
        },
      })
      .then(() => undefined)
      .catch((e) => {
        // Reset so a transient failure can be retried on the next call.
        localUserReady = null;
        throw e;
      });
  }
  return localUserReady;
}

/** Returns the signed-in user's id, or null if unauthenticated. */
export async function currentUserId(): Promise<string | null> {
  if (skipAuth) {
    await ensureLocalUser();
    return LOCAL_USER_ID;
  }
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
  if (!project) return null;
  if (skipAuth) return project;
  if (project.userId !== userId) return null;
  return project;
}

/** Loads a project by id and verifies ownership. */
export async function getOwnedProject(projectId: string) {
  const userId = await currentUserId();
  if (!userId) return null;
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return null;
  if (skipAuth) return project;
  if (project.userId !== userId) return null;
  return project;
}

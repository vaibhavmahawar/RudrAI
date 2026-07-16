import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// Public usage metrics shown on the dashboard as social proof + a signal of
// whether the tool is getting traction. Aggregate counts only — no PII.
type Stats = {
  users: number;
  projects: number;
  builds: number;
  newUsers7d: number;
};

let cache: { at: number; data: Stats } | null = null;
const TTL_MS = 60_000;

export async function GET() {
  if (cache && Date.now() - cache.at < TTL_MS) {
    return Response.json(cache.data);
  }

  // Exclude the placeholder identity used in SKIP_AUTH self-host mode.
  const notLocal = { id: { not: "__local__" } };
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  try {
    const [users, projects, builds, newUsers7d] = await Promise.all([
      prisma.user.count({ where: notLocal }),
      prisma.project.count(),
      prisma.message.count({ where: { role: "user" } }),
      prisma.user.count({ where: { ...notLocal, createdAt: { gte: since } } }),
    ]);

    const data: Stats = { users, projects, builds, newUsers7d };
    cache = { at: Date.now(), data };
    return Response.json(data);
  } catch {
    return Response.json(
      { users: 0, projects: 0, builds: 0, newUsers7d: 0 },
      { status: 200 },
    );
  }
}

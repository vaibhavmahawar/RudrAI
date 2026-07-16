import { getDemoUsage } from "@/lib/demo";
import { currentUserId } from "@/lib/authz";

export async function GET(req: Request) {
  const userId = await currentUserId();
  const usage = getDemoUsage(req, userId);
  return Response.json(usage);
}

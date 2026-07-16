import { currentUserId } from "@/lib/authz";
import { availableProviders, DEFAULT_PROVIDER } from "@/lib/llm";

export async function GET() {
  const userId = await currentUserId();
  if (!userId) return new Response("Unauthorized", { status: 401 });
  return Response.json({
    providers: availableProviders(),
    default: DEFAULT_PROVIDER,
  });
}

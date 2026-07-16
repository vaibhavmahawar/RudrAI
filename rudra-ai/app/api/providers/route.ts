import { auth } from "@/lib/auth";
import { availableProviders, DEFAULT_PROVIDER } from "@/lib/llm";

export async function GET() {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  return Response.json({
    providers: availableProviders(),
    default: DEFAULT_PROVIDER,
  });
}

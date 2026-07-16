import { currentUserId } from "@/lib/authz";
import { listMcpServers } from "@/lib/mcp";

export const maxDuration = 60;

// Lists configured MCP servers and their available tools so a project can pick
// which servers/tools the agent may use. Auth-gated but not project-specific.
export async function GET() {
  const userId = await currentUserId();
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const servers = await listMcpServers();
  return Response.json({ servers });
}

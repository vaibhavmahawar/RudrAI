import { auth } from "@/lib/auth";

export async function GET() {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  const { id, name, email, image } = session.user;
  return Response.json({ user: { id, name, email, image } });
}

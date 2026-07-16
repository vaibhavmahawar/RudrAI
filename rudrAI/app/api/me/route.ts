import { auth } from "@/lib/auth";

export async function GET() {
  // SKIP_AUTH mode: return a local user identity without requiring login.
  if (process.env.SKIP_AUTH === "true") {
    return Response.json({
      user: { id: "__local__", name: "Local User", email: "" },
      authDisabled: true,
    });
  }
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  const { id, name, email, image } = session.user;
  return Response.json({ user: { id, name, email, image }, authDisabled: false });
}

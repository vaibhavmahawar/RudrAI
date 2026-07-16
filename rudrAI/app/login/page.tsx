import { redirect } from "next/navigation";
import { auth, enabledOAuth, oauthOnly } from "@/lib/auth";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  if (process.env.SKIP_AUTH === "true") redirect("/workspace");
  const session = await auth();
  if (session?.user) redirect("/workspace");

  return (
    <LoginForm
      githubEnabled={enabledOAuth.github}
      googleEnabled={enabledOAuth.google}
      oauthOnly={oauthOnly}
    />
  );
}

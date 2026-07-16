import { redirect } from "next/navigation";
import { auth, enabledOAuth } from "@/lib/auth";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  const session = await auth();
  if (session?.user) redirect("/workspace");

  return (
    <LoginForm
      githubEnabled={enabledOAuth.github}
      googleEnabled={enabledOAuth.google}
    />
  );
}

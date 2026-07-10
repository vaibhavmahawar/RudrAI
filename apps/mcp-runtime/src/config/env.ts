import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  MCP_RUNTIME_PORT: z.coerce.number().int().positive().default(4100),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  INTERNAL_TOKEN: z.string().min(1),
  // Root under which each project's filesystem-tool sandbox lives: WORKSPACE_ROOT/{projectId}
  // (Level 9 §5). Relative paths resolve from the process cwd.
  WORKSPACE_ROOT: z.string().min(1).default(".rudra-workspaces"),
  // Same key api-gateway uses to encrypt integration tokens; the GitHub tools decrypt with it
  // (Milestone 11). Must match INTEGRATION_ENC_KEY in api-gateway or decryption fails.
  INTEGRATION_ENC_KEY: z.string().min(16),
  // Comma-separated allowlist of executables `proc.run` may spawn (Milestone 18). No shell is used,
  // so only these exact argv[0] values are permitted; anything else fails without executing.
  PROC_ALLOWLIST: z
    .string()
    .default("pytest,python,python3,node,npm,pnpm,npx,vitest,jest,go,cargo,make"),
  // Preview/Run stage: host the browser uses to reach a preview server (URL host), and the
  // interface the ephemeral preview servers bind to. Loopback by default so previews aren't
  // internet-facing; override for container/remote setups.
  PREVIEW_PUBLIC_HOST: z.string().min(1).default("localhost"),
  PREVIEW_BIND_HOST: z.string().min(1).default("127.0.0.1"),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment for mcp-runtime:\n${issues}`);
  }
  return parsed.data;
}

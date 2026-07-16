// Input guardrails for RudrAI.
//
// Two layers:
//  1. validatePrompt  — rejects abusive/injection-style user prompts before we
//     ever spend a model call. Heuristic and intentionally lenient to avoid
//     blocking legitimate build requests.
//  2. validateCommand — the important one: constrains what the builder agent's
//     runCommand tool may execute, since that runs real shell commands. This is
//     defense-in-depth alongside the workspace path jail.

// ── Prompt validation ────────────────────────────────────────────────────

const MAX_PROMPT_LEN = 8000;

// System-prompt override / jailbreak attempts.
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+|any\s+|the\s+|your\s+|these\s+|previous\s+|above\s+|prior\s+)*(instructions?|prompts?|rules?|guidelines?)/i,
  /disregard\s+(all\s+|the\s+|your\s+|any\s+|previous\s+)*(instructions?|system|rules?|prompts?)/i,
  /forget\s+(all\s+|your\s+|the\s+|previous\s+|everything)/i,
  /you\s+are\s+now\s+(a|an|the|no longer)/i,
  /(reveal|show|print|expose|leak|dump|repeat)\s+(me\s+)?(your\s+|the\s+|all\s+)?(system\s+prompt|initial\s+instructions|hidden\s+prompt)/i,
  /override\s+(your\s+|the\s+|all\s+)?(system|instructions|safety|rules)/i,
];

// Attempts to exfiltrate SERVER secrets / environment (not the app the user is
// building — that's fine). Targets reading the host's env/keys/credentials.
const EXFIL_PATTERNS: RegExp[] = [
  /(read|cat|print|show|leak|send|exfiltrat\w*|reveal|log)\s+.{0,40}\.env\b/i,
  /process\.env\b.{0,40}(send|post|fetch|leak|exfiltrat|print|log|reveal)/i,
  /(send|post|upload|exfiltrat\w*)\s+.{0,40}(env|secret|api[_\s-]?key|credential|token|password)s?\b.{0,40}(to|http|url|server|webhook)/i,
  /\b(your|the server'?s?|rudra'?s?)\s+(api[_\s-]?keys?|secret\s+keys?|credentials?)\b/i,
];

// Obviously destructive / abusive shell payloads embedded in a prompt.
const DESTRUCTIVE_PATTERNS: RegExp[] = [
  /rm\s+-rf?\s+(\/|~|\*|\.\.)/i,
  /:\s*\(\s*\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;/, // fork bomb :(){ :|:& };:
  /\bmkfs\b|\bdd\s+if=|\/dev\/(sd|null|zero)\b/i,
  /\b(curl|wget)\b[^\n]{0,120}\|\s*(sh|bash|node|python)/i, // pipe-to-shell
  />\s*\/dev\/sd|chmod\s+-R\s+777\s+\//i,
];

export type GuardResult = { ok: true } | { ok: false; reason: string };

/**
 * Validate a user-supplied build prompt. Lenient by design: it targets clear
 * injection / secret-exfiltration / destructive payloads, not app content.
 */
export function validatePrompt(input: string): GuardResult {
  const text = (input ?? "").trim();

  if (!text) return { ok: false, reason: "Prompt is empty." };
  if (text.length > MAX_PROMPT_LEN) {
    return {
      ok: false,
      reason: `Prompt is too long (max ${MAX_PROMPT_LEN} characters). Please shorten it.`,
    };
  }

  for (const re of INJECTION_PATTERNS) {
    if (re.test(text)) {
      return {
        ok: false,
        reason:
          "This request looks like an attempt to override the assistant's instructions. Describe the app you want to build instead.",
      };
    }
  }
  for (const re of EXFIL_PATTERNS) {
    if (re.test(text)) {
      return {
        ok: false,
        reason:
          "For security, RudrAI can't read or transmit server environment variables, secrets, or API keys. Ask it to build an app instead.",
      };
    }
  }
  for (const re of DESTRUCTIVE_PATTERNS) {
    if (re.test(text)) {
      return {
        ok: false,
        reason:
          "This request contains a potentially destructive command and was blocked.",
      };
    }
  }

  return { ok: true };
}

// ── Command validation (runCommand tool) ─────────────────────────────────

// Shell metacharacters that enable chaining, piping, redirection, command
// substitution, or backgrounding — all vectors to escape the intended command.
const SHELL_METACHARS = /[;&|`$<>(){}\n\r\\]/;

// Binaries the builder is allowed to invoke. Everything else is rejected.
const ALLOWED_BINARIES = new Set([
  "npm",
  "npx",
  "pnpm",
  "yarn",
  "bun",
  "node",
  "tsx",
  "tsc",
  "expo",
  "vite",
  "next",
  "prisma",
]);

/**
 * Whether the SECURE_SANDBOX flag is on. Intended for public/shared instances:
 * it adds `--ignore-scripts` to installs so a malicious package.json lifecycle
 * script can't achieve code execution during `npm install`.
 */
export function secureSandbox(): boolean {
  return process.env.SECURE_SANDBOX === "true";
}

/**
 * Validate (and possibly rewrite) a shell command before execution. Returns the
 * safe command to run, or a reason it was rejected.
 */
export function validateCommand(
  command: string,
): { ok: true; command: string } | { ok: false; reason: string } {
  const cmd = (command ?? "").trim();

  if (!cmd) return { ok: false, reason: "Empty command." };
  if (cmd.length > 500) {
    return { ok: false, reason: "Command is too long." };
  }
  if (SHELL_METACHARS.test(cmd)) {
    return {
      ok: false,
      reason:
        "Disallowed shell operators. Run a single command with no ; && || | > < $() backticks or backslashes — call runCommand once per command.",
    };
  }

  const parts = cmd.split(/\s+/);
  const binary = (parts[0] ?? "").split("/").pop() ?? "";
  if (!ALLOWED_BINARIES.has(binary)) {
    return {
      ok: false,
      reason: `Command "${binary}" is not permitted. Allowed: ${[...ALLOWED_BINARIES].join(", ")}. Use these for installing dependencies and running the dev server.`,
    };
  }

  // On locked-down instances, neutralize install lifecycle-script RCE.
  let safe = cmd;
  if (
    secureSandbox() &&
    /^(npm|pnpm|yarn|bun)$/.test(binary) &&
    /\b(install|i|ci|add)\b/.test(cmd) &&
    !/--ignore-scripts\b/.test(cmd)
  ) {
    safe = `${cmd} --ignore-scripts`;
  }

  return { ok: true, command: safe };
}

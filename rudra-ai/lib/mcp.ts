import { createMCPClient } from "@ai-sdk/mcp";
import { Experimental_StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
import type { ToolSet } from "ai";
import { promises as fs } from "node:fs";
import path from "node:path";

// A single external MCP server the agent may call tools from.
export type McpServerConfig = {
  /** Short, unique id. Used to namespace tool names as `<name>_<tool>`. */
  name: string;
  /** When true the server is ignored (kept in config for reference). */
  disabled?: boolean;
} & (
  | {
      type: "http" | "sse";
      url: string;
      headers?: Record<string, string>;
      /**
       * When true, the remote server is reached through the `mcp-remote` stdio
       * proxy, which performs the full OAuth 2.1 + PKCE flow (Dynamic Client
       * Registration, browser consent, token cache in `~/.mcp-auth`, auto
       * refresh). Use for servers that require OAuth (e.g. Figma, Vercel, Neon).
       * Static `headers` are still forwarded to the server. Leave off for
       * servers you authenticate with a static token/header (e.g. GitHub PAT).
       */
      oauth?: boolean;
      /** Allow plain-HTTP remote (only for trusted localhost servers). */
      allowHttp?: boolean;
    }
  | { type: "stdio"; command: string; args?: string[]; env?: Record<string, string>; cwd?: string }
);

type McpClient = Awaited<ReturnType<typeof createMCPClient>>;

/** Per-server selection for a project: whether it's on, and which tools. */
export type ServerSelection = {
  /** When false, the server is off for this project. Defaults to on. */
  enabled?: boolean;
  /** Allowed tool names (unprefixed). Omitted/undefined = all tools allowed. */
  tools?: string[];
};

/** Per-project MCP selection, keyed by server name. */
export type ProjectMcpSelection = Record<string, ServerSelection>;

/** Available server + its tools, for the settings UI. */
export type McpServerInfo = {
  name: string;
  type: McpServerConfig["type"];
  disabled: boolean;
  tools: string[];
  error?: string;
};

// Connected clients are cached for the lifetime of the server process (and
// survive Next.js HMR via globalThis) so we don't re-spawn/reconnect per chat.
const globalForMcp = globalThis as unknown as {
  __rudraMcpClients?: Map<string, McpClient>;
};
const clients: Map<string, McpClient> =
  globalForMcp.__rudraMcpClients ?? (globalForMcp.__rudraMcpClients = new Map());

/** Replace `${VAR}` in a string with the corresponding env var (or empty). */
function interpolate(value: string): string {
  return value.replace(/\$\{([A-Z0-9_]+)\}/gi, (_, key) => process.env[key] ?? "");
}

function interpolateRecord(
  rec?: Record<string, string>,
): Record<string, string> | undefined {
  if (!rec) return undefined;
  return Object.fromEntries(
    Object.entries(rec).map(([k, v]) => [k, interpolate(v)]),
  );
}

async function loadConfig(): Promise<McpServerConfig[]> {
  // 1) Env var wins (useful for deployments): MCP_SERVERS = JSON array.
  const fromEnv = process.env.MCP_SERVERS;
  if (fromEnv) {
    try {
      const parsed = JSON.parse(fromEnv);
      if (Array.isArray(parsed)) return parsed;
    } catch (e) {
      console.error("[mcp] invalid MCP_SERVERS env JSON:", e);
    }
  }
  // 2) Fall back to a local config file at the project root.
  try {
    const raw = await fs.readFile(
      path.join(process.cwd(), "mcp.servers.json"),
      "utf8",
    );
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : (parsed.servers ?? []);
  } catch {
    return [];
  }
}

function keyOf(cfg: McpServerConfig): string {
  return JSON.stringify(cfg);
}

/** Sanitize a server name so namespaced tool names stay model-friendly. */
function safeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_]/g, "_");
}

async function connect(cfg: McpServerConfig): Promise<McpClient | null> {
  const cacheKey = keyOf(cfg);
  const cached = clients.get(cacheKey);
  if (cached) return cached;

  try {
    let transport;
    if (cfg.type === "stdio") {
      transport = new Experimental_StdioMCPTransport({
        command: cfg.command,
        args: cfg.args?.map(interpolate),
        env: interpolateRecord(cfg.env),
        cwd: cfg.cwd,
      });
    } else if (cfg.oauth) {
      // Bridge OAuth-protected remote servers through `mcp-remote`, which runs
      // the OAuth 2.1 + PKCE browser flow and caches tokens under ~/.mcp-auth.
      const url = interpolate(cfg.url);
      const args = ["-y", "mcp-remote", url];
      if (cfg.allowHttp || url.startsWith("http://")) args.push("--allow-http");
      const headers = interpolateRecord(cfg.headers);
      if (headers) {
        for (const [k, v] of Object.entries(headers)) {
          if (v) args.push("--header", `${k}: ${v}`);
        }
      }
      transport = new Experimental_StdioMCPTransport({ command: "npx", args });
    } else {
      transport = {
        type: cfg.type,
        url: interpolate(cfg.url),
        headers: interpolateRecord(cfg.headers),
      };
    }

    const client = await createMCPClient({ transport });
    clients.set(cacheKey, client);
    return client;
  } catch (e) {
    console.error(`[mcp] failed to connect "${cfg.name}":`, e);
    return null;
  }
}

/**
 * Connect to the enabled MCP servers and return their tools, namespaced as
 * `<server>_<tool>` and merged into a single ToolSet. Failures are logged and
 * skipped so a broken server never breaks a chat.
 *
 * @param selection Optional per-project filter. A server is included unless it
 * is explicitly `enabled: false`; when a server lists `tools`, only those tool
 * names are exposed. When omitted, all configured servers/tools are included.
 */
export async function getMcpTools(
  selection?: ProjectMcpSelection,
): Promise<ToolSet> {
  const configs = (await loadConfig()).filter((c) => !c.disabled);
  const out: ToolSet = {};

  await Promise.all(
    configs.map(async (cfg) => {
      const sel = selection?.[cfg.name];
      // MCP is opt-in per project: a server is only attached when explicitly
      // enabled in this project's selection. Keeps token usage low by default.
      if (!sel?.enabled) return;
      const client = await connect(cfg);
      if (!client) return;
      try {
        const tools = await client.tools();
        const prefix = safeName(cfg.name);
        for (const [toolName, toolDef] of Object.entries(tools)) {
          if (sel?.tools && !sel.tools.includes(toolName)) continue; // restricted
          out[`${prefix}_${toolName}`] = toolDef as ToolSet[string];
        }
      } catch (e) {
        console.error(`[mcp] failed to list tools for "${cfg.name}":`, e);
        // Drop the (possibly dead) client so the next request reconnects.
        clients.delete(keyOf(cfg));
      }
    }),
  );

  return out;
}

/**
 * List every configured MCP server and the tools it exposes. Used by the
 * settings UI so a project can pick which servers/tools the agent may use.
 * Never throws — connection/listing failures surface as `error` per server.
 */
export async function listMcpServers(): Promise<McpServerInfo[]> {
  const configs = await loadConfig();
  return Promise.all(
    configs.map(async (cfg): Promise<McpServerInfo> => {
      const base = { name: cfg.name, type: cfg.type } as const;
      if (cfg.disabled) return { ...base, disabled: true, tools: [] };
      const client = await connect(cfg);
      if (!client)
        return { ...base, disabled: false, tools: [], error: "Failed to connect" };
      try {
        const tools = await client.tools();
        return { ...base, disabled: false, tools: Object.keys(tools) };
      } catch (e) {
        clients.delete(keyOf(cfg));
        return {
          ...base,
          disabled: false,
          tools: [],
          error: e instanceof Error ? e.message : String(e),
        };
      }
    }),
  );
}

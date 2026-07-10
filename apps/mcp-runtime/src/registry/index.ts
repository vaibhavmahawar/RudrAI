import type { ToolDescriptor } from "./types.js";

/**
 * In-process tool registry (Level 9 §3). Tools self-register at boot; lookup is by name.
 * A future migration to the official MCP SDK can back this without changing the REST seam.
 */
export class ToolRegistry {
  private readonly tools = new Map<string, ToolDescriptor>();

  register(tool: ToolDescriptor): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool already registered: ${tool.name}`);
    }
    this.tools.set(tool.name, tool);
  }

  get(name: string): ToolDescriptor | undefined {
    return this.tools.get(name);
  }

  list(): ToolDescriptor[] {
    return [...this.tools.values()];
  }
}

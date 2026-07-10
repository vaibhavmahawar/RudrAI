import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Never collect tests from generated app workspaces — those belong to the projects Rudra
    // builds (with their own, uninstalled deps), not to mcp-runtime's own suite.
    exclude: [...configDefaults.exclude, "**/.rudra-workspaces/**"],
  },
});

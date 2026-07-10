// Moved to @rudra/shared in Milestone 11 (mcp-runtime is now a second consumer). Re-exported here
// so existing api-gateway imports and tests keep their `../lib/github` path.
export { GitHubApiError, HttpGitHubClient } from "@rudra/shared";
export type { GitHubClient, GitHubRepoInfo } from "@rudra/shared";

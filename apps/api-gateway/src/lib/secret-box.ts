// Moved to @rudra/shared in Milestone 11 (mcp-runtime is now a second consumer). Re-exported here
// so existing api-gateway imports and tests keep their `../lib/secret-box` path.
export { SecretBox, last4 } from "@rudra/shared";

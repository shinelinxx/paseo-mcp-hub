import type { McpHubConfig } from "../shared/types";

export const MCP_HUB_STATE_QUERY_KEY = ["mcp-hub", "state"] as const;

type ConfigListener = (config: McpHubConfig) => void;

let latestConfig: McpHubConfig | null = null;
const listeners = new Set<ConfigListener>();

export function getCachedHubConfig(): McpHubConfig | null {
  return latestConfig;
}

export function publishHubConfig(config: McpHubConfig): void {
  latestConfig = config;
  for (const listener of listeners) {
    try {
      listener(config);
    } catch {
      // Isolate listener errors
    }
  }
}

export function subscribeHubConfig(listener: ConfigListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

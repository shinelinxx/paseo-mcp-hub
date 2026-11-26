import * as os from "node:os";
import type { McpServerConfig } from "@getpaseo/protocol/agent-types";
import type { PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import { evaluateAllServersForSession } from "../shared/evaluate.ts";
import type { McpHubConfig } from "../shared/types.ts";
import { buildCanonicalMcpConfig } from "./env-expand.ts";

export interface SessionResolveResult {
  injected: Record<string, McpServerConfig>;
  injectedNames: string[];
  missingEnvWarnings: Array<{ server: string; vars: string[] }>;
}

export function resolveMcpServersForSession(
  config: McpHubConfig,
  request: Pick<
    PluginSessionOpenRequest,
    "provider" | "cwd" | "purpose" | "background" | "metadata" | "mcpServers"
  >,
  options?: {
    homeDir?: string;
    env?: Readonly<Record<string, string | undefined>>;
  },
): SessionResolveResult {
  if (request.purpose === "history") {
    return { injected: {}, injectedNames: [], missingEnvWarnings: [] };
  }

  const existingNames = new Set(Object.keys(request.mcpServers ?? {}));
  const evaluations = evaluateAllServersForSession(config, {
    provider: request.provider,
    cwd: request.cwd,
    background: request.background,
    metadata: request.metadata,
    existingNames,
    homeDir: options?.homeDir ?? os.homedir(),
  });

  const injected: Record<string, McpServerConfig> = {};
  const injectedNames: string[] = [];
  const missingEnvWarnings: Array<{ server: string; vars: string[] }> = [];

  for (const item of evaluations) {
    if (!item.active) continue;
    const { config: canonical, missingEnvVars } = buildCanonicalMcpConfig(
      item.server,
      options?.env ?? process.env,
    );
    injected[item.server.name] = canonical;
    injectedNames.push(item.server.name);
    if (missingEnvVars.length > 0) {
      missingEnvWarnings.push({ server: item.server.name, vars: missingEnvVars });
    }
  }

  return { injected, injectedNames, missingEnvWarnings };
}

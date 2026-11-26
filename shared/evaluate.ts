import {
  RESERVED_MCP_NAMES,
  readSessionOverrides,
  type EffectiveServerEvaluation,
  type McpHubConfig,
  type McpServerEntry,
} from "./types.ts";

export interface SessionEvalContext {
  provider: string;
  cwd: string;
  background?: boolean;
  metadata?: unknown;
  existingNames?: ReadonlySet<string>;
  homeDir?: string;
}

export function normalizeFsPath(rawPath: string, homeDir?: string): string {
  let trimmed = rawPath.trim();
  if (!trimmed) return "";
  if (homeDir && (trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("~\\"))) {
    trimmed = homeDir.replace(/[\\/]+$/, "") + trimmed.slice(1);
  }
  const normalized = trimmed.replace(/\\/g, "/").replace(/\/+$/, "");
  return normalized || "/";
}

export function matchesWorkspacePath(cwd: string, pattern: string, homeDir?: string): boolean {
  const normCwd = normalizeFsPath(cwd, homeDir);
  const normPattern = normalizeFsPath(pattern, homeDir);
  if (!normCwd || !normPattern) return false;
  if (normCwd === normPattern) return true;
  if (normPattern === "/") return true;
  return normCwd.startsWith(`${normPattern}/`);
}

function matchesProviderScope(server: McpServerEntry, provider: string): boolean {
  const { providerMode, providers } = server.scope;
  if (providerMode === "all") return true;
  const target = provider.trim().toLowerCase();
  const list = providers.map((p) => p.trim().toLowerCase()).filter(Boolean);
  const inList = list.includes(target);
  return providerMode === "include" ? inList : !inList;
}

function matchesWorkspaceScope(server: McpServerEntry, cwd: string, homeDir?: string): boolean {
  const { workspaceMode, workspacePaths } = server.scope;
  if (workspaceMode === "all") return true;
  const patterns = workspacePaths.map((p) => p.trim()).filter(Boolean);
  const matched = patterns.some((pattern) => matchesWorkspacePath(cwd, pattern, homeDir));
  return workspaceMode === "include" ? matched : !matched;
}

export function evaluateServerForSession(
  server: McpServerEntry,
  config: McpHubConfig,
  ctx: SessionEvalContext,
): EffectiveServerEvaluation {
  const overrides = readSessionOverrides(ctx.metadata);
  const hasOverride = Object.prototype.hasOwnProperty.call(overrides, server.name);
  const override = hasOverride ? overrides[server.name] : null;

  if (RESERVED_MCP_NAMES.has(server.name.toLowerCase())) {
    return { server, active: false, reason: "reserved", override };
  }

  if (config.options.respectExisting && ctx.existingNames?.has(server.name)) {
    return { server, active: false, reason: "existing_preserved", override };
  }

  if (!config.options.masterEnabled) {
    return { server, active: false, reason: "master_off", override };
  }

  if (override === false) {
    return { server, active: false, reason: "override_off", override };
  }

  if (override === true) {
    return { server, active: true, reason: "override_on", override };
  }

  if (!server.enabled) {
    return { server, active: false, reason: "disabled", override };
  }

  if (ctx.background && config.options.skipBackgroundAgents && !server.injectBackground) {
    return { server, active: false, reason: "background_skipped", override };
  }

  if (!matchesProviderScope(server, ctx.provider)) {
    return { server, active: false, reason: "provider_filtered", override };
  }

  if (!matchesWorkspaceScope(server, ctx.cwd, ctx.homeDir)) {
    return { server, active: false, reason: "workspace_filtered", override };
  }

  return { server, active: true, reason: "enabled", override };
}

export function evaluateAllServersForSession(
  config: McpHubConfig,
  ctx: SessionEvalContext,
): EffectiveServerEvaluation[] {
  return config.servers.map((server) => evaluateServerForSession(server, config, ctx));
}

export function formatReasonLabel(reason: EffectiveServerEvaluation["reason"]): string {
  switch (reason) {
    case "enabled":
      return "全局生效";
    case "override_on":
      return "本会话强制开启";
    case "override_off":
      return "本会话已关闭";
    case "master_off":
      return "全局总开关已关";
    case "disabled":
      return "全局已停用";
    case "background_skipped":
      return "后台 Agent 跳过";
    case "provider_filtered":
      return "当前 Provider 未匹配";
    case "workspace_filtered":
      return "当前工作区未匹配";
    case "reserved":
      return "保留名称";
    case "existing_preserved":
      return "保留已有同名配置";
  }
}

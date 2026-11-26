import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {
  MCP_NAME_REGEX,
  RESERVED_MCP_NAMES,
  type DiscoveredMcp,
  type McpServerDraft,
  type McpServerEntry,
  type ScannedSource,
} from "../shared/types.ts";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function toStringRecord(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      result[k] = String(v);
    }
  }
  return result;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v) => typeof v === "string" || typeof v === "number")
    .map((v) => String(v));
}

function parseSingleServerObject(
  name: string,
  raw: Record<string, unknown>,
): { draft?: McpServerDraft; error?: string } {
  const cleanName = name.trim();
  if (!cleanName || !MCP_NAME_REGEX.test(cleanName)) {
    return { error: `名称 "${name}" 不合法` };
  }
  if (RESERVED_MCP_NAMES.has(cleanName.toLowerCase())) {
    return { error: `名称 "${cleanName}" 为 Paseo 保留名称，已跳过` };
  }

  // Normalize command/args (supports standard command string + args, or OpenCode command array)
  let command = "";
  let args: string[] = [];
  if (typeof raw.command === "string") {
    command = raw.command.trim();
    args = toStringArray(raw.args);
  } else if (Array.isArray(raw.command)) {
    const arr = toStringArray(raw.command);
    command = arr[0] ?? "";
    args = [...arr.slice(1), ...toStringArray(raw.args)];
  }

  // Normalize URL (supports url, serverUrl, httpUrl)
  const rawUrl =
    typeof raw.url === "string"
      ? raw.url
      : typeof raw.serverUrl === "string"
        ? raw.serverUrl
        : typeof raw.httpUrl === "string"
          ? raw.httpUrl
          : "";
  const url = rawUrl.trim();

  // Normalize transport
  const rawType = typeof raw.type === "string" ? raw.type.toLowerCase() : "";
  let transport: "stdio" | "http" | "sse";
  if (rawType === "stdio" || rawType === "local") {
    transport = "stdio";
  } else if (rawType === "sse") {
    transport = "sse";
  } else if (rawType === "http" || rawType === "streamable-http" || rawType === "remote") {
    transport = "http";
  } else if (command) {
    transport = "stdio";
  } else if (url) {
    transport = /\/sse(?:$|\?)/i.test(url) ? "sse" : "http";
  } else {
    return { error: `"${cleanName}" 缺少 command 或 url 字段` };
  }

  const env = toStringRecord(raw.env ?? raw.environment);
  const headers = toStringRecord(raw.headers ?? raw.http_headers);
  const enabled =
    typeof raw.disabled === "boolean"
      ? !raw.disabled
      : typeof raw.enabled === "boolean"
        ? raw.enabled
        : true;
  const description = typeof raw.description === "string" ? raw.description.slice(0, 240) : "";
  const alwaysLoad = typeof raw.alwaysLoad === "boolean" ? raw.alwaysLoad : false;

  return {
    draft: {
      name: cleanName,
      description,
      enabled,
      transport,
      command,
      args,
      env,
      url,
      headers,
      alwaysLoad,
      injectBackground: false,
      scope: {
        providerMode: "all",
        providers: [],
        workspaceMode: "all",
        workspacePaths: [],
      },
    },
  };
}

export function parseMcpServersJson(rawJson: string): {
  drafts: McpServerDraft[];
  errors: string[];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (error) {
    return {
      drafts: [],
      errors: [`JSON 解析失败：${error instanceof Error ? error.message : String(error)}`],
    };
  }

  if (!isPlainObject(parsed)) {
    return { drafts: [], errors: ["根节点必须是 JSON 对象"] };
  }

  let serverMap: Record<string, unknown> | null = null;
  if (isPlainObject(parsed.mcpServers)) {
    serverMap = parsed.mcpServers;
  } else if (isPlainObject(parsed.servers)) {
    serverMap = parsed.servers;
  } else if (isPlainObject(parsed.mcp)) {
    serverMap = parsed.mcp;
  } else {
    serverMap = parsed;
  }

  const drafts: McpServerDraft[] = [];
  const errors: string[] = [];

  for (const [name, value] of Object.entries(serverMap)) {
    if (!isPlainObject(value)) {
      errors.push(`"${name}" 不是合法的服务配置对象`);
      continue;
    }
    const res = parseSingleServerObject(name, value);
    if (res.error) errors.push(res.error);
    if (res.draft) drafts.push(res.draft);
  }

  if (drafts.length === 0 && errors.length === 0) {
    errors.push("未在 JSON 中找到任何 MCP 服务条目");
  }

  return { drafts, errors };
}

export function formatStandardMcpJson(servers: McpServerEntry[], includeDisabled: boolean): {
  json: string;
  count: number;
} {
  const mcpServers: Record<string, Record<string, unknown>> = {};
  let count = 0;

  for (const s of servers) {
    if (!includeDisabled && !s.enabled) continue;
    count += 1;
    if (s.transport === "stdio") {
      mcpServers[s.name] = {
        type: "stdio",
        command: s.command,
        ...(s.args.length > 0 ? { args: s.args } : {}),
        ...(Object.keys(s.env).length > 0 ? { env: s.env } : {}),
        ...(s.alwaysLoad ? { alwaysLoad: true } : {}),
      };
    } else {
      mcpServers[s.name] = {
        type: s.transport,
        url: s.url,
        ...(Object.keys(s.headers).length > 0 ? { headers: s.headers } : {}),
        ...(s.alwaysLoad ? { alwaysLoad: true } : {}),
      };
    }
  }

  return {
    json: JSON.stringify({ mcpServers }, null, 2),
    count,
  };
}

function unquoteTomlString(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseTomlStringArray(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return [];
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];
  const items: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let escape = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (escape) {
      current += ch;
      escape = false;
      continue;
    }
    if (quote === '"' && ch === "\\") {
      current += ch;
      escape = true;
      continue;
    }
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ",") {
      if (current.trim()) items.push(unquoteTomlString(current));
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) items.push(unquoteTomlString(current));
  return items;
}

function stripTomlComment(line: string): string {
  let quote: '"' | "'" | null = null;
  let escape = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (quote === '"' && ch === "\\") {
      escape = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "#") {
      return line.slice(0, i);
    }
  }
  return line;
}

/** Lightweight parser specifically for Codex's [mcp_servers.<name>] TOML sections. */
export function parseCodexTomlMcpServers(
  content: string,
  sourcePath: string,
): DiscoveredMcp[] {
  const records = new Map<string, Record<string, unknown>>();
  let currentServer: string | null = null;
  let currentSubtable: "env" | "http_headers" | null = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = stripTomlComment(rawLine).trim();
    if (!line) continue;

    const sectionMatch = line.match(/^\[([^\]]+)\]$/);
    if (sectionMatch) {
      const section = sectionMatch[1].trim();
      const mcpMatch = section.match(
        /^mcp_servers\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))(?:\.(env|http_headers))?$/,
      );
      if (mcpMatch) {
        currentServer = mcpMatch[1] || mcpMatch[2] || mcpMatch[3] || null;
        currentSubtable = (mcpMatch[4] as "env" | "http_headers" | undefined) ?? null;
        if (currentServer && !records.has(currentServer)) {
          records.set(currentServer, { env: {}, http_headers: {} });
        }
      } else {
        currentServer = null;
        currentSubtable = null;
      }
      continue;
    }

    if (!currentServer) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = unquoteTomlString(line.slice(0, eqIndex));
    const rawVal = line.slice(eqIndex + 1).trim();
    const target = records.get(currentServer);
    if (!target) continue;

    if (currentSubtable) {
      const map = target[currentSubtable] as Record<string, string>;
      map[key] = unquoteTomlString(rawVal);
      continue;
    }

    if (key === "args") {
      target.args = parseTomlStringArray(rawVal);
    } else if (key === "command" || key === "url" || key === "type") {
      target[key] = unquoteTomlString(rawVal);
    } else if (key === "enabled" && (rawVal === "true" || rawVal === "false")) {
      target.enabled = rawVal === "true";
    }
  }

  const results: DiscoveredMcp[] = [];
  for (const [name, raw] of records.entries()) {
    const parsed = parseSingleServerObject(name, raw);
    if (!parsed.draft) continue;
    results.push({
      source: "Codex CLI",
      sourcePath,
      name: parsed.draft.name,
      transport: parsed.draft.transport,
      command: parsed.draft.command,
      args: parsed.draft.args,
      env: parsed.draft.env,
      url: parsed.draft.url,
      headers: parsed.draft.headers,
    });
  }
  return results;
}

interface ScanTarget {
  source: string;
  filePath: string;
  format: "json" | "codex-toml";
}

function getLocalScanTargets(homeDir: string): ScanTarget[] {
  return [
    { source: "Claude Code", filePath: path.join(homeDir, ".claude.json"), format: "json" },
    { source: "Codex CLI", filePath: path.join(homeDir, ".codex", "config.toml"), format: "codex-toml" },
    {
      source: "Antigravity",
      filePath: path.join(homeDir, ".gemini", "antigravity", "mcp_config.json"),
      format: "json",
    },
    { source: "Gemini CLI", filePath: path.join(homeDir, ".gemini", "settings.json"), format: "json" },
    { source: "Cursor", filePath: path.join(homeDir, ".cursor", "mcp.json"), format: "json" },
    {
      source: "OpenCode",
      filePath: path.join(homeDir, ".config", "opencode", "opencode.json"),
      format: "json",
    },
  ];
}

export async function scanLocalCliConfigs(homeDir: string = os.homedir()): Promise<{
  items: DiscoveredMcp[];
  sources: ScannedSource[];
}> {
  const targets = getLocalScanTargets(homeDir);
  const items: DiscoveredMcp[] = [];
  const sources: ScannedSource[] = [];

  for (const target of targets) {
    let content: string;
    try {
      content = await fs.readFile(target.filePath, "utf8");
    } catch {
      sources.push({ source: target.source, path: target.filePath, found: false, count: 0 });
      continue;
    }

    let discovered: DiscoveredMcp[] = [];
    if (target.format === "codex-toml") {
      discovered = parseCodexTomlMcpServers(content, target.filePath);
    } else {
      try {
        const json: unknown = JSON.parse(content);
        if (isPlainObject(json)) {
          const map = isPlainObject(json.mcpServers)
            ? json.mcpServers
            : isPlainObject(json.mcp)
              ? json.mcp
              : null;
          if (map) {
            for (const [name, raw] of Object.entries(map)) {
              if (!isPlainObject(raw)) continue;
              const parsed = parseSingleServerObject(name, raw);
              if (!parsed.draft) continue;
              discovered.push({
                source: target.source,
                sourcePath: target.filePath,
                name: parsed.draft.name,
                transport: parsed.draft.transport,
                command: parsed.draft.command,
                args: parsed.draft.args,
                env: parsed.draft.env,
                url: parsed.draft.url,
                headers: parsed.draft.headers,
              });
            }
          }
        }
      } catch {
        // Ignore invalid local CLI JSON files gracefully.
      }
    }

    items.push(...discovered);
    sources.push({
      source: target.source,
      path: target.filePath,
      found: true,
      count: discovered.length,
    });
  }

  return { items, sources };
}

export async function findNativeDuplicates(
  servers: McpServerEntry[],
  homeDir: string = os.homedir(),
): Promise<Record<string, string[]>> {
  if (servers.length === 0) return {};
  const { items } = await scanLocalCliConfigs(homeDir);
  const configuredNames = new Set(servers.map((s) => s.name));
  const duplicates: Record<string, string[]> = {};
  for (const item of items) {
    if (!configuredNames.has(item.name)) continue;
    const list = duplicates[item.name] ?? [];
    if (!list.includes(item.source)) {
      list.push(item.source);
    }
    duplicates[item.name] = list;
  }
  return duplicates;
}

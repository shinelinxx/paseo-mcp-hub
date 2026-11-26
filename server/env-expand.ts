import type { McpServerConfig } from "@getpaseo/protocol/agent-types";
import type { McpServerDraft, McpServerEntry } from "../shared/types.ts";

const ENV_PATTERN = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

export interface EnvExpandResult {
  value: string;
  missing: string[];
}

export function expandEnvString(
  input: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): EnvExpandResult {
  const missing: string[] = [];
  const value = input.replace(ENV_PATTERN, (match, varName: string, fallback?: string) => {
    const resolved = env[varName];
    if (resolved !== undefined && resolved !== "") {
      return resolved;
    }
    if (fallback !== undefined) {
      return fallback;
    }
    if (!missing.includes(varName)) {
      missing.push(varName);
    }
    return match;
  });
  return { value, missing };
}

export function expandStringMap(
  record: Readonly<Record<string, string>>,
  env: Readonly<Record<string, string | undefined>> = process.env,
): { values: Record<string, string>; missing: string[] } {
  const values: Record<string, string> = {};
  const missing = new Set<string>();
  for (const [key, raw] of Object.entries(record)) {
    const trimmedKey = key.trim();
    if (!trimmedKey) continue;
    const expanded = expandEnvString(raw, env);
    values[trimmedKey] = expanded.value;
    for (const name of expanded.missing) missing.add(name);
  }
  return { values, missing: Array.from(missing) };
}

export function buildCanonicalMcpConfig(
  entry: Pick<
    McpServerEntry | McpServerDraft,
    "transport" | "command" | "args" | "env" | "url" | "headers" | "alwaysLoad"
  >,
  env: Readonly<Record<string, string | undefined>> = process.env,
): { config: McpServerConfig; missingEnvVars: string[] } {
  const missing = new Set<string>();

  if (entry.transport === "stdio") {
    const cmdExpanded = expandEnvString(entry.command.trim(), env);
    for (const m of cmdExpanded.missing) missing.add(m);

    const expandedArgs = entry.args.map((arg) => {
      const res = expandEnvString(arg, env);
      for (const m of res.missing) missing.add(m);
      return res.value;
    });

    const expandedEnv = expandStringMap(entry.env, env);
    for (const m of expandedEnv.missing) missing.add(m);

    const config: McpServerConfig = {
      type: "stdio",
      command: cmdExpanded.value,
      ...(expandedArgs.length > 0 ? { args: expandedArgs } : {}),
      ...(Object.keys(expandedEnv.values).length > 0 ? { env: expandedEnv.values } : {}),
      ...(entry.alwaysLoad ? { alwaysLoad: true } : {}),
    };
    return { config, missingEnvVars: Array.from(missing) };
  }

  const urlExpanded = expandEnvString(entry.url.trim(), env);
  for (const m of urlExpanded.missing) missing.add(m);

  const expandedHeaders = expandStringMap(entry.headers, env);
  for (const m of expandedHeaders.missing) missing.add(m);

  const config: McpServerConfig = {
    type: entry.transport,
    url: urlExpanded.value,
    ...(Object.keys(expandedHeaders.values).length > 0 ? { headers: expandedHeaders.values } : {}),
    ...(entry.alwaysLoad ? { alwaysLoad: true } : {}),
  };
  return { config, missingEnvVars: Array.from(missing) };
}

import { z } from "zod";

export const SESSION_META_KEY = "mcp-hub:session";

export const RESERVED_MCP_NAMES = new Set(["paseo"]);

export const MCP_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

export const TransportSchema = z.enum(["stdio", "http", "sse"]);
export type McpTransport = z.infer<typeof TransportSchema>;

export const ScopeModeSchema = z.enum(["all", "include", "exclude"]);
export type ScopeMode = z.infer<typeof ScopeModeSchema>;

export const McpServerScopeSchema = z.object({
  providerMode: ScopeModeSchema.default("all"),
  providers: z.array(z.string()).default([]),
  workspaceMode: ScopeModeSchema.default("all"),
  workspacePaths: z.array(z.string()).default([]),
});
export type McpServerScope = z.infer<typeof McpServerScopeSchema>;

export const McpServerEntrySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "名称不能为空")
    .max(64, "名称不能超过 64 个字符")
    .regex(MCP_NAME_REGEX, "名称仅支持字母、数字、点、下划线与连字符，且需以字母或数字开头")
    .refine((val) => !RESERVED_MCP_NAMES.has(val.toLowerCase()), "名称不能使用 Paseo 保留名称"),
  description: z.string().max(240).default(""),
  enabled: z.boolean().default(true),
  transport: TransportSchema,
  command: z.string().default(""),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
  url: z.string().default(""),
  headers: z.record(z.string(), z.string()).default({}),
  alwaysLoad: z.boolean().default(false),
  injectBackground: z.boolean().default(false),
  scope: McpServerScopeSchema.default({
    providerMode: "all",
    providers: [],
    workspaceMode: "all",
    workspacePaths: [],
  }),
  createdAt: z.string().default(""),
  updatedAt: z.string().default(""),
});
export type McpServerEntry = z.infer<typeof McpServerEntrySchema>;

export const McpServerDraftSchema = McpServerEntrySchema.omit({
  createdAt: true,
  updatedAt: true,
}).superRefine((entry, ctx) => {
  if (entry.transport === "stdio") {
    if (!entry.command.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["command"],
        message: "stdio 类型必须填写可执行命令（command）",
      });
    }
  } else {
    const trimmedUrl = entry.url.trim();
    if (!trimmedUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: "HTTP / SSE 类型必须填写 URL",
      });
    } else if (!/^https?:\/\/.+|^\$\{.+\}/.test(trimmedUrl)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["url"],
        message: "URL 需以 http:// 或 https:// 开头（或使用 ${ENV_VAR}）",
      });
    }
  }
});
export type McpServerDraft = z.infer<typeof McpServerDraftSchema>;

export const McpHubOptionsSchema = z.object({
  masterEnabled: z.boolean().default(true),
  skipBackgroundAgents: z.boolean().default(true),
  respectExisting: z.boolean().default(true),
  showComposerPill: z.boolean().default(true),
});
export type McpHubOptions = z.infer<typeof McpHubOptionsSchema>;

export const McpHubConfigSchema = z.object({
  version: z.literal(1).default(1),
  options: McpHubOptionsSchema.default({
    masterEnabled: true,
    skipBackgroundAgents: true,
    respectExisting: true,
    showComposerPill: true,
  }),
  servers: z.array(McpServerEntrySchema).default([]),
});
export type McpHubConfig = z.infer<typeof McpHubConfigSchema>;

export const SessionMetaSchema = z.object({
  overrides: z.record(z.string(), z.boolean()).default({}),
});
export type SessionMeta = z.infer<typeof SessionMetaSchema>;

export const ProviderSummarySchema = z.object({
  id: z.string(),
  label: z.string(),
  status: z.string(),
  enabled: z.boolean(),
});
export type ProviderSummary = z.infer<typeof ProviderSummarySchema>;

export const WorkspaceSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  directory: z.string(),
});
export type WorkspaceSummary = z.infer<typeof WorkspaceSummarySchema>;

export const ProbeResultSchema = z.object({
  ok: z.boolean(),
  latencyMs: z.number(),
  message: z.string(),
  serverName: z.string().optional(),
  serverVersion: z.string().optional(),
  toolCount: z.number().optional(),
  toolNames: z.array(z.string()).optional(),
  statusCode: z.number().optional(),
  missingEnvVars: z.array(z.string()).optional(),
});
export type ProbeResult = z.infer<typeof ProbeResultSchema>;

export const DiscoveredMcpSchema = z.object({
  source: z.string(),
  sourcePath: z.string(),
  name: z.string(),
  transport: TransportSchema,
  command: z.string().default(""),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
  url: z.string().default(""),
  headers: z.record(z.string(), z.string()).default({}),
});
export type DiscoveredMcp = z.infer<typeof DiscoveredMcpSchema>;

export const ScannedSourceSchema = z.object({
  source: z.string(),
  path: z.string(),
  found: z.boolean(),
  count: z.number(),
});
export type ScannedSource = z.infer<typeof ScannedSourceSchema>;

export const EffectiveReasonSchema = z.enum([
  "enabled",
  "override_on",
  "override_off",
  "master_off",
  "disabled",
  "background_skipped",
  "provider_filtered",
  "workspace_filtered",
  "reserved",
  "existing_preserved",
]);
export type EffectiveReason = z.infer<typeof EffectiveReasonSchema>;

export interface EffectiveServerEvaluation {
  server: McpServerEntry;
  active: boolean;
  reason: EffectiveReason;
  override: boolean | null;
}

export function createDefaultConfig(): McpHubConfig {
  return {
    version: 1,
    options: {
      masterEnabled: true,
      skipBackgroundAgents: true,
      respectExisting: true,
      showComposerPill: true,
    },
    servers: [],
  };
}

export function readSessionOverrides(metadata: unknown): Record<string, boolean> {
  if (!metadata || typeof metadata !== "object") return {};
  const raw = (metadata as Record<string, unknown>)[SESSION_META_KEY];
  const parsed = SessionMetaSchema.safeParse(raw);
  return parsed.success ? parsed.data.overrides : {};
}

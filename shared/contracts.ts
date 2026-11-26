import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import {
  DiscoveredMcpSchema,
  McpHubConfigSchema,
  McpHubOptionsSchema,
  McpServerDraftSchema,
  McpServerEntrySchema,
  ProbeResultSchema,
  ProviderSummarySchema,
  ScannedSourceSchema,
  WorkspaceSummarySchema,
} from "./types.ts";

export const getStateRpc = defineRpc({
  name: "mcp_hub.get_state",
  input: z.object({}),
  output: z.object({
    config: McpHubConfigSchema,
    configPath: z.string(),
    homeDir: z.string(),
    providers: z.array(ProviderSummarySchema),
    workspaces: z.array(WorkspaceSummarySchema),
    nativeDuplicates: z.record(z.string(), z.array(z.string())),
  }),
});

export const upsertServerRpc = defineRpc({
  name: "mcp_hub.upsert_server",
  input: z.object({
    previousName: z.string().optional(),
    server: McpServerDraftSchema,
  }),
  output: z.object({
    server: McpServerEntrySchema,
    config: McpHubConfigSchema,
  }),
});

export const deleteServerRpc = defineRpc({
  name: "mcp_hub.delete_server",
  input: z.object({
    name: z.string().min(1),
  }),
  output: z.object({
    deleted: z.boolean(),
    config: McpHubConfigSchema,
  }),
});

export const toggleServerRpc = defineRpc({
  name: "mcp_hub.toggle_server",
  input: z.object({
    name: z.string().min(1),
    enabled: z.boolean(),
  }),
  output: z.object({
    config: McpHubConfigSchema,
  }),
});

export const updateOptionsRpc = defineRpc({
  name: "mcp_hub.update_options",
  input: McpHubOptionsSchema.partial(),
  output: z.object({
    config: McpHubConfigSchema,
  }),
});

export const probeServerRpc = defineRpc({
  name: "mcp_hub.probe_server",
  input: z.object({
    name: z.string().optional(),
    draft: McpServerDraftSchema.optional(),
  }),
  output: ProbeResultSchema,
});

export const importJsonRpc = defineRpc({
  name: "mcp_hub.import_json",
  input: z.object({
    rawJson: z.string().min(1),
    overwrite: z.boolean().default(false),
  }),
  output: z.object({
    imported: z.array(z.string()),
    skipped: z.array(z.string()),
    errors: z.array(z.string()),
    config: McpHubConfigSchema,
  }),
});

export const exportJsonRpc = defineRpc({
  name: "mcp_hub.export_json",
  input: z.object({
    includeDisabled: z.boolean().default(true),
  }),
  output: z.object({
    json: z.string(),
    count: z.number(),
  }),
});

export const scanLocalClisRpc = defineRpc({
  name: "mcp_hub.scan_local_clis",
  input: z.object({}),
  output: z.object({
    items: z.array(DiscoveredMcpSchema),
    sources: z.array(ScannedSourceSchema),
  }),
});

export const importDiscoveredRpc = defineRpc({
  name: "mcp_hub.import_discovered",
  input: z.object({
    items: z.array(DiscoveredMcpSchema),
    overwrite: z.boolean().default(false),
  }),
  output: z.object({
    imported: z.array(z.string()),
    skipped: z.array(z.string()),
    errors: z.array(z.string()),
    config: McpHubConfigSchema,
  }),
});

export const setSessionOverrideRpc = defineRpc({
  name: "mcp_hub.set_session_override",
  input: z.object({
    agentId: z.string().min(1),
    serverName: z.string().min(1),
    override: z.boolean().nullable(),
    reload: z.boolean().default(false),
  }),
  output: z.object({
    overrides: z.record(z.string(), z.boolean()),
    reloaded: z.boolean(),
  }),
});

export const clearSessionOverridesRpc = defineRpc({
  name: "mcp_hub.clear_session_overrides",
  input: z.object({
    agentId: z.string().min(1),
    reload: z.boolean().default(false),
  }),
  output: z.object({
    reloaded: z.boolean(),
  }),
});

export const reloadAgentRpc = defineRpc({
  name: "mcp_hub.reload_agent",
  input: z.object({
    agentId: z.string().min(1),
  }),
  output: z.object({
    reloaded: z.boolean(),
  }),
});

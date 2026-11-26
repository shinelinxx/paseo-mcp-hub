import * as os from "node:os";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import type { JsonValue } from "@getpaseo/protocol/agent-types";
import {
  clearSessionOverridesRpc,
  deleteServerRpc,
  exportJsonRpc,
  getStateRpc,
  importDiscoveredRpc,
  importJsonRpc,
  probeServerRpc,
  reloadAgentRpc,
  scanLocalClisRpc,
  setSessionOverrideRpc,
  toggleServerRpc,
  updateOptionsRpc,
  upsertServerRpc,
} from "./shared/contracts";
import { readSessionOverrides, SESSION_META_KEY, type McpServerDraft } from "./shared/types";
import {
  findNativeDuplicates,
  formatStandardMcpJson,
  parseMcpServersJson,
  scanLocalCliConfigs,
} from "./server/importer";
import { probeMcpServer } from "./server/probe";
import { resolveMcpServersForSession } from "./server/resolver";
import { McpHubStore } from "./server/store";

export default function contribute(server: PluginServerContext) {
  const store = new McpHubStore();

  const removeOpenHook = server.addHook("agent.open.before", async ({ request }) => {
    if (request.purpose === "history") return;
    const config = await store.read();
    const { injected, injectedNames, missingEnvWarnings } = resolveMcpServersForSession(
      config,
      request,
    );

    if (injectedNames.length === 0) return;

    console.log(
      `[mcp-hub] Injecting ${injectedNames.length} MCP server(s) into ${request.provider} (${request.agentId}): ${injectedNames.join(", ")}`,
    );
    for (const warn of missingEnvWarnings) {
      console.error(
        `[mcp-hub] Server "${warn.server}" references unset env var(s): ${warn.vars.join(", ")}`,
      );
    }

    return {
      ...request,
      mcpServers: {
        ...request.mcpServers,
        ...injected,
      },
    };
  });

  server.handle(getStateRpc, async (_input, { paseo }) => {
    const config = await store.read();
    const homeDir = os.homedir();

    const [providersRes, workspacesRes, nativeDuplicates] = await Promise.all([
      paseo.providers
        .snapshot()
        .then((snap) =>
          snap.entries.map((p) => ({
            id: p.provider,
            label: p.label || p.provider,
            status: p.status,
            enabled: p.enabled,
          })),
        )
        .catch(() => []),
      paseo.workspaces
        .list()
        .then((res) =>
          res.entries
            .filter((w) => !w.background)
            .map((w) => ({
              id: w.id,
              name: w.title || w.name || w.workspaceDirectory,
              directory: w.workspaceDirectory,
            })),
        )
        .catch(() => []),
      findNativeDuplicates(config.servers, homeDir).catch(() => ({})),
    ]);

    return {
      config,
      configPath: store.configPath,
      homeDir,
      providers: providersRes,
      workspaces: workspacesRes,
      nativeDuplicates,
    };
  });

  server.handle(upsertServerRpc, async ({ previousName, server: draft }) => {
    return store.upsertServer(draft, previousName);
  });

  server.handle(deleteServerRpc, async ({ name }) => {
    return store.deleteServer(name);
  });

  server.handle(toggleServerRpc, async ({ name, enabled }) => {
    const config = await store.toggleServer(name, enabled);
    return { config };
  });

  server.handle(updateOptionsRpc, async (patch) => {
    const config = await store.updateOptions(patch);
    return { config };
  });

  server.handle(probeServerRpc, async ({ name, draft }) => {
    if (draft) {
      return probeMcpServer(draft);
    }
    if (!name) {
      throw new Error("必须提供要测试的服务名称或配置草稿");
    }
    const config = await store.read();
    const found = config.servers.find((s) => s.name === name);
    if (!found) {
      throw new Error(`未找到名为 "${name}" 的 MCP 服务`);
    }
    return probeMcpServer(found);
  });

  server.handle(importJsonRpc, async ({ rawJson, overwrite }) => {
    const { drafts, errors: parseErrors } = parseMcpServersJson(rawJson);
    if (drafts.length === 0) {
      const config = await store.read();
      return { imported: [], skipped: [], errors: parseErrors, config };
    }
    const merged = await store.mergeServers(drafts, overwrite);
    return {
      imported: merged.imported,
      skipped: merged.skipped,
      errors: [...parseErrors, ...merged.errors],
      config: merged.config,
    };
  });

  server.handle(exportJsonRpc, async ({ includeDisabled }) => {
    const config = await store.read();
    return formatStandardMcpJson(config.servers, includeDisabled);
  });

  server.handle(scanLocalClisRpc, async () => {
    return scanLocalCliConfigs(os.homedir());
  });

  server.handle(importDiscoveredRpc, async ({ items, overwrite }) => {
    const drafts: McpServerDraft[] = items.map((item) => ({
      name: item.name,
      description: `导入自 ${item.source}`,
      enabled: true,
      transport: item.transport,
      command: item.command,
      args: item.args,
      env: item.env,
      url: item.url,
      headers: item.headers,
      alwaysLoad: false,
      injectBackground: false,
      scope: {
        providerMode: "all",
        providers: [],
        workspaceMode: "all",
        workspacePaths: [],
      },
    }));
    return store.mergeServers(drafts, overwrite);
  });

  server.handle(setSessionOverrideRpc, async ({ agentId, serverName, override, reload }, { paseo }) => {
    const handle = paseo.agents.ref(agentId);
    const refreshed = await handle.refresh().catch(() => null);
    const existingMeta = refreshed?.agent?.metadata ?? handle.metadata ?? {};
    const overrides = { ...readSessionOverrides(existingMeta) };

    if (override === null) {
      delete overrides[serverName];
    } else {
      overrides[serverName] = override;
    }

    const metaValue: JsonValue =
      Object.keys(overrides).length > 0 ? { overrides } : null;
    await handle.setMetadata({ [SESSION_META_KEY]: metaValue });

    let reloaded = false;
    if (reload) {
      await handle.reload();
      reloaded = true;
    }
    return { overrides, reloaded };
  });

  server.handle(clearSessionOverridesRpc, async ({ agentId, reload }, { paseo }) => {
    const handle = paseo.agents.ref(agentId);
    await handle.setMetadata({ [SESSION_META_KEY]: null });
    let reloaded = false;
    if (reload) {
      await handle.reload();
      reloaded = true;
    }
    return { reloaded };
  });

  server.handle(reloadAgentRpc, async ({ agentId }, { paseo }) => {
    await paseo.agents.ref(agentId).reload();
    return { reloaded: true };
  });

  return () => {
    removeOpenHook();
  };
}

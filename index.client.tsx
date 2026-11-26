import type {
  PluginButtonRegistration,
  PluginClientContext,
  PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import type { JsonValue } from "@getpaseo/protocol/agent-types";
import { McpHubScreen } from "./client/mcp-hub-screen";
import { createSessionPillPopover } from "./client/session-pill-popover";
import { getCachedHubConfig, publishHubConfig, subscribeHubConfig } from "./client/state-bus";
import { getStateRpc } from "./shared/contracts";
import { evaluateAllServersForSession } from "./shared/evaluate";
import type { McpHubConfig } from "./shared/types";

interface TrackedAgent {
  id: string;
  workspaceId: string | null;
  provider: string;
  cwd: string;
  archivedAt: string | null;
  background: boolean;
  metadata: Readonly<Record<string, JsonValue>>;
}

interface PillEntry {
  reg: PluginButtonRegistration;
  workspaceId: string;
  label: string;
  title: string;
}

function SidebarHeaderEntry({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="Plug"
      label="MCP Hub"
      active={currentScreen?.screenId === "mcp-hub"}
      onPress={() => openScreen({ screenId: "mcp-hub" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  const openHubScreen = () => client.openScreen({ screenId: "mcp-hub" });
  const SessionMcpPopover = createSessionPillPopover(openHubScreen);

  const removeScreen = client.addScreen({
    id: "mcp-hub",
    title: "MCP Hub",
    Component: McpHubScreen,
  });

  const removeSettingsScreen = client.addSettingsScreen({
    id: "mcp-hub-settings",
    title: "MCP Hub",
    icon: "Plug",
    Component: McpHubScreen,
  });

  const removeSidebarItem = client.addSidebarHeaderItem({
    id: "mcp-hub-nav",
    title: "MCP Hub",
    Component: SidebarHeaderEntry,
  });

  const removeCommand = client.addCommandCenterItem({
    id: "mcp-hub-open",
    title: "打开 MCP Hub（跨 Provider MCP 管理）",
    icon: "Plug",
    keywords: ["mcp", "tools", "server", "provider", "hub", "工具", "插件"],
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: "mcp-hub" });
    },
  });

  const removeSlash = client.addSlashCommand({
    name: "mcp",
    description: "打开 MCP Hub 管理跨 Provider MCP 服务",
    argumentHint: "",
    context: "workspace",
    onSubmit({ openScreen }) {
      openScreen({ screenId: "mcp-hub" });
    },
  });

  const lifetime = new AbortController();
  const pills = new Map<string, PillEntry>();
  const trackedAgents = new Map<string, TrackedAgent>();
  let currentConfig: McpHubConfig | null = getCachedHubConfig();
  let homeDir = "";
  let unsubscribeAgents: (() => void) | null = null;

  const removeAllPills = () => {
    for (const pill of pills.values()) {
      pill.reg.remove();
    }
    pills.clear();
  };

  const syncPillForAgent = (agent: TrackedAgent) => {
    if (lifetime.signal.aborted || !currentConfig) return;

    const shouldShow =
      currentConfig.options.showComposerPill &&
      Boolean(agent.workspaceId) &&
      !agent.archivedAt &&
      !agent.background;

    const existing = pills.get(agent.id);
    if (!shouldShow || !agent.workspaceId) {
      if (existing) {
        existing.reg.remove();
        pills.delete(agent.id);
      }
      return;
    }

    const evaluations = evaluateAllServersForSession(currentConfig, {
      provider: agent.provider,
      cwd: agent.cwd,
      background: agent.background,
      metadata: agent.metadata,
      homeDir: homeDir || undefined,
    });
    const activeCount = evaluations.filter((e) => e.active).length;
    const label = activeCount > 0 ? `MCP ${activeCount}` : "MCP";
    const title = `MCP Hub：当前会话生效 ${activeCount} / ${evaluations.length} 个服务`;

    if (existing) {
      if (existing.workspaceId === agent.workspaceId) {
        if (existing.label !== label || existing.title !== title) {
          existing.reg.update({ label, title });
          existing.label = label;
          existing.title = title;
        }
        return;
      }
      existing.reg.remove();
      pills.delete(agent.id);
    }

    const reg = client.addComposerPill({
      id: "mcp-hub-session-pill",
      workspaceId: agent.workspaceId,
      agentId: agent.id,
      button: {
        title,
        label,
        icon: "Plug",
        behavior: {
          kind: "popover",
          Content: SessionMcpPopover,
        },
      },
    });
    pills.set(agent.id, { reg, workspaceId: agent.workspaceId, label, title });
  };

  const syncAllPills = () => {
    if (lifetime.signal.aborted) return;
    for (const agent of trackedAgents.values()) {
      syncPillForAgent(agent);
    }
  };

  const unsubscribeConfig = subscribeHubConfig((nextConfig) => {
    currentConfig = nextConfig;
    syncAllPills();
  });

  void client
    .rpc(getStateRpc, {})
    .then((res) => {
      if (lifetime.signal.aborted) return;
      homeDir = res.homeDir;
      currentConfig = res.config;
      publishHubConfig(res.config);
      syncAllPills();
    })
    .catch((err) => {
      if (!lifetime.signal.aborted) {
        console.error("[mcp-hub] Failed to load initial config:", err);
      }
    });

  void client.paseo.agents
    .list({ scope: "active", subscribe: {}, signal: lifetime.signal })
    .then(({ subscription }) => {
      if (lifetime.signal.aborted) {
        void subscription.release().catch(() => undefined);
        return undefined;
      }
      unsubscribeAgents = subscription.subscribe({
        snapshot: ({ entries }) => {
          const nextIds = new Set<string>();
          for (const { agent } of entries) {
            const tracked: TrackedAgent = {
              id: agent.id,
              workspaceId: agent.workspaceId ?? null,
              provider: agent.provider,
              cwd: agent.cwd,
              archivedAt: agent.archivedAt ?? null,
              background: Boolean(agent.background),
              metadata: agent.metadata ?? {},
            };
            nextIds.add(tracked.id);
            trackedAgents.set(tracked.id, tracked);
            syncPillForAgent(tracked);
          }
          for (const existingId of Array.from(trackedAgents.keys())) {
            if (!nextIds.has(existingId)) trackedAgents.delete(existingId);
          }
          for (const [pillAgentId, pill] of Array.from(pills.entries())) {
            if (!nextIds.has(pillAgentId)) {
              pill.reg.remove();
              pills.delete(pillAgentId);
            }
          }
        },
        update: (message) => {
          if (message.type !== "agent_update") return;
          const update = message.payload;
          if (update.kind === "upsert") {
            const agent = update.agent;
            const tracked: TrackedAgent = {
              id: agent.id,
              workspaceId: agent.workspaceId ?? null,
              provider: agent.provider,
              cwd: agent.cwd,
              archivedAt: agent.archivedAt ?? null,
              background: Boolean(agent.background),
              metadata: agent.metadata ?? {},
            };
            trackedAgents.set(tracked.id, tracked);
            syncPillForAgent(tracked);
          } else {
            trackedAgents.delete(update.agentId);
            const existing = pills.get(update.agentId);
            if (existing) {
              existing.reg.remove();
              pills.delete(update.agentId);
            }
          }
        },
      });
      return undefined;
    })
    .catch((err) => {
      if (!lifetime.signal.aborted) {
        console.error("[mcp-hub] Agent observation failed:", err);
      }
    });

  return () => {
    lifetime.abort();
    unsubscribeAgents?.();
    unsubscribeAgents = null;
    unsubscribeConfig();
    removeAllPills();
    trackedAgents.clear();
    removeSlash();
    removeCommand();
    removeSidebarItem();
    removeSettingsScreen();
    removeScreen();
  };
}

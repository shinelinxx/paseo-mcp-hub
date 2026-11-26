import {
  useAgent,
  useRpc,
  type PluginButtonContentProps,
} from "@getpaseo/plugin/client";
import { Icon, Loading, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  clearSessionOverridesRpc,
  getStateRpc,
  reloadAgentRpc,
  setSessionOverrideRpc,
} from "../shared/contracts";
import { evaluateAllServersForSession, formatReasonLabel } from "../shared/evaluate";
import { readSessionOverrides } from "../shared/types";
import { MCP_HUB_STATE_QUERY_KEY } from "./state-bus";

export function createSessionPillPopover(openHubScreen: () => void) {
  return function SessionMcpPopover(props: PluginButtonContentProps) {
    const { theme, layout, close } = props;
    const agentId = props.context === "agent" ? props.agentId : null;
    const toast = useToast();

    const fetchState = useRpc(getStateRpc);
    const setOverride = useRpc(setSessionOverrideRpc);
    const clearOverrides = useRpc(clearSessionOverridesRpc);
    const reloadAgent = useRpc(reloadAgentRpc);

    const [busyServer, setBusyServer] = useState<string | null>(null);
    const [reloading, setReloading] = useState(false);
    const [dirtyNeedsReload, setDirtyNeedsReload] = useState(false);

    const agent = useAgent(agentId ?? "", (a) => ({
      id: a.id,
      provider: a.provider,
      cwd: a.cwd,
      status: a.status,
      background: a.background,
      metadata: a.metadata,
    }));

    const stateQuery = useQuery({
      queryKey: MCP_HUB_STATE_QUERY_KEY,
      queryFn: () => fetchState({}),
    });

    const styles = useMemo(
      () => ({
        container: {
          width: layout.compact ? undefined : 360,
          maxHeight: 460,
          backgroundColor: theme.colors.surface0,
          padding: 14,
          gap: 12,
        },
        headerRow: {
          flexDirection: "row" as const,
          alignItems: "center" as const,
          justifyContent: "space-between" as const,
          gap: 8,
        },
        title: {
          color: theme.colors.foreground,
          fontSize: 15,
          fontWeight: "700" as const,
        },
        muted: {
          color: theme.colors.foregroundMuted,
          fontSize: 12,
        },
        row: {
          padding: 10,
          borderRadius: 9,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          flexDirection: "row" as const,
          alignItems: "center" as const,
          justifyContent: "space-between" as const,
          gap: 8,
        },
        serverName: {
          color: theme.colors.foreground,
          fontSize: 13,
          fontWeight: "600" as const,
        },
        pill: {
          paddingHorizontal: 10,
          paddingVertical: 5,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface2,
        },
        pillOn: {
          borderColor: theme.colors.accent,
          backgroundColor: theme.colors.accent,
        },
        footer: {
          flexDirection: "row" as const,
          justifyContent: "space-between" as const,
          gap: 8,
          paddingTop: 4,
        },
        secondaryBtn: {
          flex: 1,
          paddingHorizontal: 10,
          paddingVertical: 9,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          flexDirection: "row" as const,
          alignItems: "center" as const,
          justifyContent: "center" as const,
          gap: 5,
        },
        primaryBtn: {
          flex: 1,
          paddingHorizontal: 10,
          paddingVertical: 9,
          borderRadius: 8,
          backgroundColor: theme.colors.accent,
          flexDirection: "row" as const,
          alignItems: "center" as const,
          justifyContent: "center" as const,
          gap: 5,
        },
        noticeBox: {
          padding: 8,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: theme.colors.statusWarning,
          backgroundColor: theme.colors.surface1,
        },
      }),
      [theme, layout.compact],
    );

    if (!agentId || !agent) {
      return (
        <View style={styles.container}>
          <Text style={styles.muted}>未找到当前会话信息。</Text>
        </View>
      );
    }

    if (stateQuery.isLoading || !stateQuery.data) {
      return (
        <View style={[styles.container, { minHeight: 120 }]}>
          <Loading />
        </View>
      );
    }

    const { config, homeDir } = stateQuery.data;
    const evaluations = evaluateAllServersForSession(config, {
      provider: agent.provider,
      cwd: agent.cwd,
      background: agent.background,
      metadata: agent.metadata,
      homeDir,
    });
    const activeCount = evaluations.filter((e) => e.active).length;
    const overrideCount = Object.keys(readSessionOverrides(agent.metadata)).length;

    const handleToggle = async (serverName: string, nextValue: boolean | null) => {
      setBusyServer(serverName);
      try {
        await setOverride({
          agentId: agent.id,
          serverName,
          override: nextValue,
          reload: false,
        });
        setDirtyNeedsReload(true);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err));
      } finally {
        setBusyServer(null);
      }
    };

    const handleClearAll = async () => {
      setBusyServer("__all__");
      try {
        await clearOverrides({ agentId: agent.id, reload: false });
        setDirtyNeedsReload(true);
        toast.show("已清除本会话覆盖规则", { variant: "info" });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err));
      } finally {
        setBusyServer(null);
      }
    };

    const handleReload = async () => {
      setReloading(true);
      try {
        await reloadAgent({ agentId: agent.id });
        setDirtyNeedsReload(false);
        toast.show("已重载会话，最新 MCP 配置已生效", { variant: "success" });
        close();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err));
      } finally {
        setReloading(false);
      }
    };

    return (
      <View style={styles.container}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>
              本会话 MCP（{activeCount} / {evaluations.length}）
            </Text>
            <Text style={styles.muted} numberOfLines={1}>
              {agent.provider} · {agent.cwd}
            </Text>
          </View>
          {overrideCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              disabled={busyServer !== null}
              onPress={() => void handleClearAll()}
            >
              <Text style={{ color: theme.colors.accent, fontSize: 12, fontWeight: "600" }}>
                重置覆盖
              </Text>
            </Pressable>
          ) : null}
        </View>

        {dirtyNeedsReload ? (
          <View style={styles.noticeBox}>
            <Text style={{ color: theme.colors.statusWarning, fontSize: 12 }}>
              本会话 MCP 覆盖已保存，点击下方“重载会话生效”即可重新注入。
              {agent.status === "running" ? "（注意：当前有运行中轮次，重载会中断本轮）" : ""}
            </Text>
          </View>
        ) : null}

        {evaluations.length === 0 ? (
          <View style={styles.row}>
            <Text style={styles.muted}>尚未在 MCP Hub 中添加任何服务。</Text>
          </View>
        ) : (
          <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ gap: 8 }}>
            {evaluations.map((item) => {
              const isBusy = busyServer === item.server.name;
              const isOverridden = item.override !== null;
              return (
                <View key={item.server.name} style={styles.row}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.serverName} numberOfLines={1}>
                      {item.server.name}
                    </Text>
                    <Text style={styles.muted}>
                      {item.server.transport.toUpperCase()} · {formatReasonLabel(item.reason)}
                    </Text>
                  </View>

                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    {isOverridden ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={isBusy}
                        onPress={() => void handleToggle(item.server.name, null)}
                      >
                        <Text style={styles.muted}>还原</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityRole="switch"
                      disabled={isBusy}
                      onPress={() => void handleToggle(item.server.name, !item.active)}
                      style={[styles.pill, item.active && styles.pillOn]}
                    >
                      <Text
                        style={{
                          color: item.active
                            ? theme.colors.accentForeground
                            : theme.colors.foreground,
                          fontSize: 11,
                          fontWeight: "600",
                        }}
                      >
                        {item.active ? "生效" : "关闭"}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}

        <View style={styles.footer}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              close();
              openHubScreen();
            }}
            style={styles.secondaryBtn}
          >
            <Icon name="Plug" size={14} color={theme.colors.foreground} />
            <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "500" }}>
              管理 MCP
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={reloading}
            onPress={() => void handleReload()}
            style={styles.primaryBtn}
          >
            <Icon name="RefreshCw" size={14} color={theme.colors.accentForeground} />
            <Text style={{ color: theme.colors.accentForeground, fontSize: 12, fontWeight: "600" }}>
              {reloading ? "重载中..." : "重载会话生效"}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  };
}

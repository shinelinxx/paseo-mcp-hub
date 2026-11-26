import { useRpc, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  Icon,
  Loading,
  ScrollView,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  deleteServerRpc,
  getStateRpc,
  probeServerRpc,
  toggleServerRpc,
  updateOptionsRpc,
  upsertServerRpc,
} from "../shared/contracts";
import type {
  McpHubConfig,
  McpHubOptions,
  McpServerDraft,
  McpServerEntry,
  ProbeResult,
} from "../shared/types";
import { CliScannerModal } from "./cli-scanner-modal";
import { ImportExportModal } from "./import-export-modal";
import { ServerEditorModal } from "./server-editor-modal";
import { MCP_HUB_STATE_QUERY_KEY, publishHubConfig } from "./state-bus";

function formatScopeSummary(server: McpServerEntry): string {
  const providerPart =
    server.scope.providerMode === "all"
      ? "全部 Provider"
      : server.scope.providerMode === "include"
        ? `仅 ${server.scope.providers.join(", ") || "未选择"}`
        : `排除 ${server.scope.providers.join(", ") || "无"}`;

  const workspacePart =
    server.scope.workspaceMode === "all"
      ? "全部工作区"
      : server.scope.workspaceMode === "include"
        ? `仅 ${server.scope.workspacePaths.length} 个目录`
        : `排除 ${server.scope.workspacePaths.length} 个目录`;

  return `${providerPart} · ${workspacePart}`;
}

export function McpHubScreen({ theme, layout }: PluginSurfaceProps) {
  const toast = useToast();
  const queryClient = useQueryClient();

  const fetchState = useRpc(getStateRpc);
  const upsertServer = useRpc(upsertServerRpc);
  const deleteServer = useRpc(deleteServerRpc);
  const toggleServer = useRpc(toggleServerRpc);
  const updateOptions = useRpc(updateOptionsRpc);
  const probeServer = useRpc(probeServerRpc);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingServer, setEditingServer] = useState<McpServerEntry | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [showGlobalPolicy, setShowGlobalPolicy] = useState(false);
  const [confirmDeleteName, setConfirmDeleteName] = useState<string | null>(null);
  const [probingNames, setProbingNames] = useState<Record<string, boolean>>({});
  const [probeResults, setProbeResults] = useState<Record<string, ProbeResult>>({});

  const stateQuery = useQuery({
    queryKey: MCP_HUB_STATE_QUERY_KEY,
    queryFn: () => fetchState({}),
  });

  useEffect(() => {
    if (stateQuery.data?.config) {
      publishHubConfig(stateQuery.data.config);
    }
  }, [stateQuery.data?.config]);

  const applyConfigToCache = (config: McpHubConfig) => {
    publishHubConfig(config);
    queryClient.setQueryData(
      MCP_HUB_STATE_QUERY_KEY,
      (prev: Awaited<ReturnType<typeof fetchState>> | undefined) =>
        prev ? { ...prev, config } : prev,
    );
    void queryClient.invalidateQueries({ queryKey: MCP_HUB_STATE_QUERY_KEY });
  };

  const upsertMutation = useMutation({
    mutationFn: ({ draft, previousName }: { draft: McpServerDraft; previousName?: string }) =>
      upsertServer({ server: draft, previousName }),
    onSuccess: (res) => {
      applyConfigToCache(res.config);
      toast.show(`已保存 MCP：${res.server.name}`, { variant: "success" });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ name, enabled }: { name: string; enabled: boolean }) =>
      toggleServer({ name, enabled }),
    onSuccess: (res) => {
      applyConfigToCache(res.config);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (name: string) => deleteServer({ name }),
    onSuccess: (res, name) => {
      setConfirmDeleteName(null);
      applyConfigToCache(res.config);
      toast.show(`已删除 MCP：${name}`, { variant: "info" });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const optionsMutation = useMutation({
    mutationFn: (patch: Partial<McpHubOptions>) => updateOptions(patch),
    onSuccess: (res) => {
      applyConfigToCache(res.config);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const handleProbe = async (name: string) => {
    setProbingNames((prev) => ({ ...prev, [name]: true }));
    try {
      const res = await probeServer({ name });
      setProbeResults((prev) => ({ ...prev, [name]: res }));
      if (!res.ok) {
        toast.show(`${name}: ${res.message}`, { variant: "warning" });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setProbeResults((prev) => ({
        ...prev,
        [name]: { ok: false, latencyMs: 0, message },
      }));
    } finally {
      setProbingNames((prev) => ({ ...prev, [name]: false }));
    }
  };

  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        backgroundColor: theme.colors.surface0,
      },
      content: {
        padding: layout.compact ? 14 : 24,
        gap: 16,
      },
      heroCard: {
        padding: layout.compact ? 14 : 18,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        gap: 12,
      },
      rowBetween: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 10,
      },
      heroTitle: {
        color: theme.colors.foreground,
        fontSize: layout.compact ? 17 : 20,
        fontWeight: "700" as const,
      },
      muted: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
      },
      actionBar: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        gap: 8,
      },
      primaryBtn: {
        paddingHorizontal: 14,
        paddingVertical: 9,
        borderRadius: 8,
        backgroundColor: theme.colors.accent,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
      },
      primaryBtnText: {
        color: theme.colors.accentForeground,
        fontSize: 13,
        fontWeight: "600" as const,
      },
      secondaryBtn: {
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
      },
      secondaryBtnText: {
        color: theme.colors.foreground,
        fontSize: 12,
        fontWeight: "500" as const,
      },
      card: {
        padding: layout.compact ? 12 : 16,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        gap: 10,
      },
      cardDisabled: {
        opacity: 0.72,
      },
      serverName: {
        color: theme.colors.foreground,
        fontSize: 15,
        fontWeight: "600" as const,
      },
      badgeRow: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        gap: 6,
        alignItems: "center" as const,
      },
      badge: {
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 5,
        backgroundColor: theme.colors.surface2,
      },
      badgeText: {
        color: theme.colors.foregroundMuted,
        fontSize: 11,
        fontWeight: "600" as const,
      },
      codeBox: {
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: 7,
        backgroundColor: theme.colors.surface2,
      },
      codeText: {
        color: theme.colors.foreground,
        fontSize: 12,
      },
      togglePill: {
        paddingHorizontal: 11,
        paddingVertical: 5,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
      },
      togglePillOn: {
        borderColor: theme.colors.accent,
        backgroundColor: theme.colors.accent,
      },
      warnBox: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: theme.colors.statusWarning,
        backgroundColor: theme.colors.surface0,
      },
      probeBox: {
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 8,
        borderWidth: 1,
        backgroundColor: theme.colors.surface0,
        gap: 4,
      },
      smallBtn: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 5,
      },
      dangerBtn: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: theme.colors.statusDanger,
        backgroundColor: theme.colors.surface0,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 5,
      },
      emptyCard: {
        padding: 24,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        alignItems: "center" as const,
        gap: 10,
      },
    }),
    [theme, layout.compact],
  );

  if (stateQuery.isLoading) {
    return <Loading />;
  }

  if (stateQuery.isError || !stateQuery.data) {
    return (
      <View style={[styles.screen, styles.content]}>
        <Text style={{ color: theme.colors.statusDanger, fontSize: 14 }}>
          无法加载 MCP Hub 配置：
          {stateQuery.error instanceof Error ? stateQuery.error.message : "未知错误"}
        </Text>
      </View>
    );
  }

  const { config, configPath, providers, workspaces, nativeDuplicates } = stateQuery.data;
  const enabledCount = config.servers.filter((s) => s.enabled).length;
  const availableProviders = providers.filter((p) => p.enabled || p.status === "ready");
  const existingNames = new Set(config.servers.map((s) => s.name));

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.heroCard}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.heroTitle}>MCP Hub</Text>
            <Text style={styles.muted}>
              统一配置外部 MCP 服务，按策略自动注入任意兼容 Provider（已启用 {enabledCount} /{" "}
              {config.servers.length}）
            </Text>
          </View>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="全局 MCP 注入总开关"
            onPress={() =>
              optionsMutation.mutate({ masterEnabled: !config.options.masterEnabled })
            }
            style={[styles.togglePill, config.options.masterEnabled && styles.togglePillOn]}
          >
            <Text
              style={{
                color: config.options.masterEnabled
                  ? theme.colors.accentForeground
                  : theme.colors.foreground,
                fontSize: 12,
                fontWeight: "600",
              }}
            >
              {config.options.masterEnabled ? "总开关：开" : "总开关：关"}
            </Text>
          </Pressable>
        </View>

        {availableProviders.length > 0 ? (
          <View style={styles.badgeRow}>
            <Text style={styles.muted}>当前可用 Provider：</Text>
            {availableProviders.map((p) => (
              <View key={p.id} style={styles.badge}>
                <Text style={styles.badgeText}>{p.label}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.actionBar}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setEditingServer(null);
              setEditorOpen(true);
            }}
            style={styles.primaryBtn}
          >
            <Icon name="Plus" size={15} color={theme.colors.accentForeground} />
            <Text style={styles.primaryBtnText}>添加 MCP</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setImportOpen(true)}
            style={styles.secondaryBtn}
          >
            <Icon name="FileJson" size={14} color={theme.colors.foreground} />
            <Text style={styles.secondaryBtnText}>导入 / 导出 JSON</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setScannerOpen(true)}
            style={styles.secondaryBtn}
          >
            <Icon name="Radar" size={14} color={theme.colors.foreground} />
            <Text style={styles.secondaryBtnText}>扫描本地 CLI</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowGlobalPolicy((v) => !v)}
            style={styles.secondaryBtn}
          >
            <Icon name="SlidersHorizontal" size={14} color={theme.colors.foreground} />
            <Text style={styles.secondaryBtnText}>
              {showGlobalPolicy ? "收起全局策略" : "全局策略"}
            </Text>
          </Pressable>
        </View>

        <Text style={styles.muted}>
          提示：修改配置后对所有新建会话自动生效；已打开会话可在输入框上方点击 MCP 胶囊一键重载。
        </Text>
      </View>

      {showGlobalPolicy ? (
        <SettingsSection title="全局注入策略">
          <SettingsCard>
            <SettingsSwitch
              label="跳过后台辅助 Agent"
              hint="默认不向后台任务 agent 注入 MCP，减少进程与上下文开销（单个服务可单独覆盖）"
              value={config.options.skipBackgroundAgents}
              onValueChange={(value) => optionsMutation.mutate({ skipBackgroundAgents: value })}
            />
            <SettingsSwitch
              label="保留已有同名 MCP 配置"
              hint="当其他插件或会话自身已声明同名 MCP 时，不覆盖已有定义"
              value={config.options.respectExisting}
              onValueChange={(value) => optionsMutation.mutate({ respectExisting: value })}
            />
            <SettingsSwitch
              label="在对话输入框上方显示 MCP 胶囊"
              hint="查看当前会话实际生效的 MCP，支持按会话单独开关并一键重载"
              value={config.options.showComposerPill}
              onValueChange={(value) => optionsMutation.mutate({ showComposerPill: value })}
            />
            <SettingsRow label="配置文件路径" hint={`${configPath}（权限 0600，支持 \${ENV_VAR}）`} />
          </SettingsCard>
        </SettingsSection>
      ) : null}

      {config.servers.length === 0 ? (
        <View style={styles.emptyCard}>
          <Icon name="Plug" size={28} color={theme.colors.foregroundMuted} />
          <Text style={styles.serverName}>还没有配置外部 MCP 服务</Text>
          <Text style={[styles.muted, { textAlign: "center" }]}>
            点击上方“添加 MCP”、“导入 JSON”或“扫描本地 CLI”迁移你已有的 MCP 配置。
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {config.servers.map((server) => {
            const duplicates = nativeDuplicates[server.name] ?? [];
            const probe = probeResults[server.name];
            const isProbing = Boolean(probingNames[server.name]);
            const envCount = Object.keys(server.env).length;
            const headerCount = Object.keys(server.headers).length;
            const endpointPreview =
              server.transport === "stdio"
                ? [server.command, ...server.args].join(" ")
                : server.url;
            const confirmingDelete = confirmDeleteName === server.name;

            return (
              <View
                key={server.name}
                style={[styles.card, !server.enabled && styles.cardDisabled]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <View style={styles.badgeRow}>
                      <Text style={styles.serverName}>{server.name}</Text>
                      <View style={styles.badge}>
                        <Text style={styles.badgeText}>{server.transport.toUpperCase()}</Text>
                      </View>
                      {server.alwaysLoad ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>ALWAYS LOAD</Text>
                        </View>
                      ) : null}
                      {envCount > 0 ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>{envCount} env</Text>
                        </View>
                      ) : null}
                      {headerCount > 0 ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>{headerCount} header</Text>
                        </View>
                      ) : null}
                    </View>
                    {server.description ? (
                      <Text style={styles.muted}>{server.description}</Text>
                    ) : null}
                  </View>

                  <Pressable
                    accessibilityRole="switch"
                    accessibilityLabel={`切换 ${server.name}`}
                    onPress={() =>
                      toggleMutation.mutate({ name: server.name, enabled: !server.enabled })
                    }
                    style={[styles.togglePill, server.enabled && styles.togglePillOn]}
                  >
                    <Text
                      style={{
                        color: server.enabled
                          ? theme.colors.accentForeground
                          : theme.colors.foreground,
                        fontSize: 12,
                        fontWeight: "600",
                      }}
                    >
                      {server.enabled ? "已启用" : "已停用"}
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.codeBox}>
                  <Text style={styles.codeText} numberOfLines={2}>
                    {endpointPreview}
                  </Text>
                </View>

                <Text style={styles.muted}>作用域：{formatScopeSummary(server)}</Text>

                {duplicates.length > 0 ? (
                  <View style={styles.warnBox}>
                    <Text style={{ color: theme.colors.statusWarning, fontSize: 12 }}>
                      ⚠ 本地 {duplicates.join(" / ")} 原生配置中也存在同名服务，建议移除重复项以免重复加载工具。
                    </Text>
                  </View>
                ) : null}

                {probe ? (
                  <View
                    style={[
                      styles.probeBox,
                      {
                        borderColor: probe.ok
                          ? theme.colors.statusSuccess
                          : theme.colors.statusDanger,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: probe.ok
                          ? theme.colors.statusSuccess
                          : theme.colors.statusDanger,
                        fontSize: 12,
                        fontWeight: "600",
                      }}
                    >
                      {probe.ok ? "✓ " : "✕ "}
                      {probe.message}（{probe.latencyMs}ms）
                    </Text>
                    {probe.serverName ? (
                      <Text style={styles.muted}>
                        {probe.serverName}
                        {probe.serverVersion ? ` v${probe.serverVersion}` : ""}
                      </Text>
                    ) : null}
                    {probe.toolNames && probe.toolNames.length > 0 ? (
                      <Text style={styles.muted} numberOfLines={2}>
                        工具：{probe.toolNames.slice(0, 12).join(", ")}
                        {probe.toolNames.length > 12 ? " ..." : ""}
                      </Text>
                    ) : null}
                    {probe.missingEnvVars && probe.missingEnvVars.length > 0 ? (
                      <Text style={{ color: theme.colors.statusWarning, fontSize: 12 }}>
                        缺少环境变量：{probe.missingEnvVars.join(", ")}
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                <View style={styles.badgeRow}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isProbing}
                    onPress={() => void handleProbe(server.name)}
                    style={styles.smallBtn}
                  >
                    <Icon name="Activity" size={13} color={theme.colors.foreground} />
                    <Text style={styles.secondaryBtnText}>
                      {isProbing ? "探测中..." : "测试"}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setEditingServer(server);
                      setEditorOpen(true);
                    }}
                    style={styles.smallBtn}
                  >
                    <Icon name="Pencil" size={13} color={theme.colors.foreground} />
                    <Text style={styles.secondaryBtnText}>编辑</Text>
                  </Pressable>
                  {confirmingDelete ? (
                    <>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => deleteMutation.mutate(server.name)}
                        style={styles.dangerBtn}
                      >
                        <Text style={{ color: theme.colors.statusDanger, fontSize: 12, fontWeight: "600" }}>
                          确认删除
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setConfirmDeleteName(null)}
                        style={styles.smallBtn}
                      >
                        <Text style={styles.secondaryBtnText}>取消</Text>
                      </Pressable>
                    </>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setConfirmDeleteName(server.name)}
                      style={styles.smallBtn}
                    >
                      <Icon name="Trash2" size={13} color={theme.colors.statusDanger} />
                      <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>删除</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}

      <ServerEditorModal
        open={editorOpen}
        onOpenChange={setEditorOpen}
        initialServer={editingServer}
        providers={providers}
        workspaces={workspaces}
        saving={upsertMutation.isPending}
        onSave={async (draft, previousName) => {
          await upsertMutation.mutateAsync({ draft, previousName });
        }}
        theme={theme}
        layout={layout}
      />

      <ImportExportModal
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={applyConfigToCache}
        theme={theme}
        layout={layout}
      />

      <CliScannerModal
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        existingNames={existingNames}
        onImported={applyConfigToCache}
        theme={theme}
        layout={layout}
      />
    </ScrollView>
  );
}

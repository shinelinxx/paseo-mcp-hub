import { useRpc, type PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { probeServerRpc } from "../shared/contracts";
import {
  McpServerDraftSchema,
  type McpServerDraft,
  type McpServerEntry,
  type McpTransport,
  type ProbeResult,
  type ProviderSummary,
  type ScopeMode,
  type WorkspaceSummary,
} from "../shared/types";

export interface ServerEditorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialServer: McpServerEntry | null;
  providers: ProviderSummary[];
  workspaces: WorkspaceSummary[];
  saving: boolean;
  onSave: (draft: McpServerDraft, previousName?: string) => Promise<void>;
  theme: PluginHostProps["theme"];
  layout: PluginHostProps["layout"];
}

function recordToLines(record: Record<string, string>, separator: "=" | ": "): string {
  return Object.entries(record)
    .map(([k, v]) => `${k}${separator}${v}`)
    .join("\n");
}

function parseKeyValueLines(raw: string, separator: "=" | ":"): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf(separator);
    if (idx <= 0) continue;
    const key = trimmed.slice(0, idx).trim();
    const value = trimmed.slice(idx + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

function parseMultilineList(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

const TRANSPORTS: readonly { value: McpTransport; label: string }[] = [
  { value: "stdio", label: "stdio（本地进程）" },
  { value: "http", label: "HTTP（Streamable）" },
  { value: "sse", label: "SSE" },
];

const SCOPE_MODES: readonly { value: ScopeMode; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "include", label: "仅选定" },
  { value: "exclude", label: "排除选定" },
];

export function ServerEditorModal({
  open,
  onOpenChange,
  initialServer,
  providers,
  workspaces,
  saving,
  onSave,
  theme,
  layout,
}: ServerEditorModalProps) {
  const toast = useToast();
  const runProbe = useRpc(probeServerRpc);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [transport, setTransport] = useState<McpTransport>("stdio");
  const [command, setCommand] = useState("");
  const [argsText, setArgsText] = useState("");
  const [envText, setEnvText] = useState("");
  const [url, setUrl] = useState("");
  const [headersText, setHeadersText] = useState("");
  const [alwaysLoad, setAlwaysLoad] = useState(false);
  const [injectBackground, setInjectBackground] = useState(false);
  const [providerMode, setProviderMode] = useState<ScopeMode>("all");
  const [selectedProviders, setSelectedProviders] = useState<string[]>([]);
  const [workspaceMode, setWorkspaceMode] = useState<ScopeMode>("all");
  const [workspacePathsText, setWorkspacePathsText] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorText(null);
    setProbeResult(null);
    if (initialServer) {
      setName(initialServer.name);
      setDescription(initialServer.description);
      setEnabled(initialServer.enabled);
      setTransport(initialServer.transport);
      setCommand(initialServer.command);
      setArgsText(initialServer.args.join("\n"));
      setEnvText(recordToLines(initialServer.env, "="));
      setUrl(initialServer.url);
      setHeadersText(recordToLines(initialServer.headers, ": "));
      setAlwaysLoad(initialServer.alwaysLoad);
      setInjectBackground(initialServer.injectBackground);
      setProviderMode(initialServer.scope.providerMode);
      setSelectedProviders(initialServer.scope.providers);
      setWorkspaceMode(initialServer.scope.workspaceMode);
      setWorkspacePathsText(initialServer.scope.workspacePaths.join("\n"));
    } else {
      setName("");
      setDescription("");
      setEnabled(true);
      setTransport("stdio");
      setCommand("npx");
      setArgsText("-y\n@modelcontextprotocol/server-filesystem\n.");
      setEnvText("");
      setUrl("");
      setHeadersText("");
      setAlwaysLoad(false);
      setInjectBackground(false);
      setProviderMode("all");
      setSelectedProviders([]);
      setWorkspaceMode("all");
      setWorkspacePathsText("");
    }
  }, [open, initialServer]);

  const styles = useMemo(
    () => ({
      field: { gap: 6 },
      label: {
        color: theme.colors.foreground,
        fontSize: 13,
        fontWeight: "600" as const,
      },
      hint: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
      },
      input: {
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        color: theme.colors.foreground,
        fontSize: 13,
      },
      multilineInput: {
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        color: theme.colors.foreground,
        fontSize: 13,
        minHeight: 74,
        textAlignVertical: "top" as const,
      },
      segmentRow: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        gap: 8,
      },
      chip: {
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      },
      chipActive: {
        borderColor: theme.colors.accent,
        backgroundColor: theme.colors.accent,
      },
      chipText: {
        color: theme.colors.foreground,
        fontSize: 12,
        fontWeight: "500" as const,
      },
      chipTextActive: {
        color: theme.colors.accentForeground,
        fontSize: 12,
        fontWeight: "600" as const,
      },
      sectionCard: {
        padding: 12,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        gap: 10,
      },
      toggleRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 12,
      },
      togglePill: {
        paddingHorizontal: 10,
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
      errorBox: {
        padding: 10,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.statusDanger,
        backgroundColor: theme.colors.surface1,
      },
      errorText: {
        color: theme.colors.statusDanger,
        fontSize: 12,
      },
      probeBox: {
        padding: 10,
        borderRadius: 8,
        borderWidth: 1,
        backgroundColor: theme.colors.surface1,
        gap: 4,
      },
      footer: {
        flexDirection: layout.compact ? ("column" as const) : ("row" as const),
        justifyContent: "flex-end" as const,
        gap: 8,
        paddingTop: 4,
      },
      secondaryBtn: {
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        gap: 6,
      },
      primaryBtn: {
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: 8,
        backgroundColor: theme.colors.accent,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        gap: 6,
      },
    }),
    [theme, layout.compact],
  );

  const buildDraft = (): { draft?: McpServerDraft; error?: string } => {
    const raw: McpServerDraft = {
      name: name.trim(),
      description: description.trim(),
      enabled,
      transport,
      command: transport === "stdio" ? command.trim() : "",
      args: transport === "stdio" ? parseMultilineList(argsText) : [],
      env: transport === "stdio" ? parseKeyValueLines(envText, "=") : {},
      url: transport !== "stdio" ? url.trim() : "",
      headers: transport !== "stdio" ? parseKeyValueLines(headersText, ":") : {},
      alwaysLoad,
      injectBackground,
      scope: {
        providerMode,
        providers: selectedProviders,
        workspaceMode,
        workspacePaths: parseMultilineList(workspacePathsText),
      },
    };
    const parsed = McpServerDraftSchema.safeParse(raw);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "表单校验失败" };
    }
    return { draft: parsed.data };
  };

  const toggleProvider = (providerId: string) => {
    setSelectedProviders((prev) =>
      prev.includes(providerId) ? prev.filter((id) => id !== providerId) : [...prev, providerId],
    );
  };

  const addWorkspacePath = (directory: string) => {
    const current = parseMultilineList(workspacePathsText);
    if (current.includes(directory)) return;
    setWorkspacePathsText([...current, directory].join("\n"));
  };

  const handleProbe = async () => {
    const built = buildDraft();
    if (!built.draft) {
      setErrorText(built.error ?? "配置不完整");
      return;
    }
    setErrorText(null);
    setProbing(true);
    try {
      const res = await runProbe({ draft: built.draft });
      setProbeResult(res);
    } catch (err) {
      setProbeResult({
        ok: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setProbing(false);
    }
  };

  const handleSave = async () => {
    const built = buildDraft();
    if (!built.draft) {
      setErrorText(built.error ?? "配置不合法");
      return;
    }
    setErrorText(null);
    try {
      await onSave(built.draft, initialServer?.name);
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorText(msg);
      toast.error(msg);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={initialServer ? `编辑 MCP：${initialServer.name}` : "添加 MCP 服务"}
      icon={<Icon name="Plug" size={18} color={theme.colors.accent} />}
    >
      <Modal.Content>
        <View style={styles.field}>
          <Text style={styles.label}>服务名称</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="例如 context7、github、fetch"
            placeholderTextColor={theme.colors.foregroundMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.input}
          />
          <Text style={styles.hint}>仅支持字母、数字、点、下划线、连字符；不可使用 paseo。</Text>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>备注（可选）</Text>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder="简短说明用途，方便多服务时识别"
            placeholderTextColor={theme.colors.foregroundMuted}
            style={styles.input}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>传输方式</Text>
          <View style={styles.segmentRow}>
            {TRANSPORTS.map((item) => {
              const active = transport === item.value;
              return (
                <Pressable
                  key={item.value}
                  accessibilityRole="button"
                  onPress={() => setTransport(item.value)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={active ? styles.chipTextActive : styles.chipText}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {transport === "stdio" ? (
          <>
            <View style={styles.field}>
              <Text style={styles.label}>可执行命令（command）</Text>
              <TextInput
                value={command}
                onChangeText={setCommand}
                placeholder="npx / uvx / node / 绝对路径"
                placeholderTextColor={theme.colors.foregroundMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>启动参数（每行一个参数）</Text>
              <TextInput
                value={argsText}
                onChangeText={setArgsText}
                placeholder={"-y\n@upstash/context7-mcp"}
                placeholderTextColor={theme.colors.foregroundMuted}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.multilineInput}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>环境变量（每行 KEY=VALUE，支持 ${"{ENV_VAR}"}）</Text>
              <TextInput
                value={envText}
                onChangeText={setEnvText}
                placeholder={"GITHUB_PERSONAL_ACCESS_TOKEN=${GITHUB_TOKEN}"}
                placeholderTextColor={theme.colors.foregroundMuted}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.multilineInput}
              />
            </View>
          </>
        ) : (
          <>
            <View style={styles.field}>
              <Text style={styles.label}>服务端 URL</Text>
              <TextInput
                value={url}
                onChangeText={setUrl}
                placeholder="https://mcp.example.com/mcp"
                placeholderTextColor={theme.colors.foregroundMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>HTTP Headers（每行 Key: Value，支持 ${"{ENV_VAR}"}）</Text>
              <TextInput
                value={headersText}
                onChangeText={setHeadersText}
                placeholder={"Authorization: Bearer ${MY_MCP_TOKEN}"}
                placeholderTextColor={theme.colors.foregroundMuted}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.multilineInput}
              />
            </View>
          </>
        )}

        <View style={styles.sectionCard}>
          <Text style={styles.label}>Provider 作用域</Text>
          <View style={styles.segmentRow}>
            {SCOPE_MODES.map((m) => {
              const active = providerMode === m.value;
              return (
                <Pressable
                  key={m.value}
                  accessibilityRole="button"
                  onPress={() => setProviderMode(m.value)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={active ? styles.chipTextActive : styles.chipText}>{m.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {providerMode !== "all" ? (
            <View style={styles.segmentRow}>
              {providers.map((p) => {
                const picked = selectedProviders.includes(p.id);
                return (
                  <Pressable
                    key={p.id}
                    accessibilityRole="button"
                    onPress={() => toggleProvider(p.id)}
                    style={[styles.chip, picked && styles.chipActive]}
                  >
                    <Text style={picked ? styles.chipTextActive : styles.chipText}>
                      {p.label} ({p.id})
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <Text style={styles.hint}>所有支持 MCP 的 Provider 均会自动注入此服务。</Text>
          )}
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.label}>工作区路径作用域</Text>
          <View style={styles.segmentRow}>
            {SCOPE_MODES.map((m) => {
              const active = workspaceMode === m.value;
              return (
                <Pressable
                  key={m.value}
                  accessibilityRole="button"
                  onPress={() => setWorkspaceMode(m.value)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={active ? styles.chipTextActive : styles.chipText}>{m.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {workspaceMode !== "all" ? (
            <>
              {workspaces.length > 0 ? (
                <View style={styles.segmentRow}>
                  {workspaces.slice(0, 8).map((w) => (
                    <Pressable
                      key={w.id}
                      accessibilityRole="button"
                      onPress={() => addWorkspacePath(w.directory)}
                      style={styles.chip}
                    >
                      <Text style={styles.chipText}>+ {w.name}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              <TextInput
                value={workspacePathsText}
                onChangeText={setWorkspacePathsText}
                placeholder={"每行一个目录前缀（支持 ~/），例如：\n~/Projects/my-app"}
                placeholderTextColor={theme.colors.foregroundMuted}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.multilineInput}
              />
            </>
          ) : (
            <Text style={styles.hint}>所有工作区均生效。</Text>
          )}
        </View>

        <View style={styles.sectionCard}>
          <View style={styles.toggleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>启用此服务</Text>
              <Text style={styles.hint}>关闭后保留配置但不会自动注入</Text>
            </View>
            <Pressable
              accessibilityRole="switch"
              onPress={() => setEnabled((v) => !v)}
              style={[styles.togglePill, enabled && styles.togglePillOn]}
            >
              <Text style={enabled ? styles.chipTextActive : styles.chipText}>
                {enabled ? "已开启" : "已停用"}
              </Text>
            </Pressable>
          </View>

          <View style={styles.toggleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Always Load（仅 Claude 生效）</Text>
              <Text style={styles.hint}>始终展开所有工具 schema，不走延迟工具搜索</Text>
            </View>
            <Pressable
              accessibilityRole="switch"
              onPress={() => setAlwaysLoad((v) => !v)}
              style={[styles.togglePill, alwaysLoad && styles.togglePillOn]}
            >
              <Text style={alwaysLoad ? styles.chipTextActive : styles.chipText}>
                {alwaysLoad ? "开启" : "关闭"}
              </Text>
            </Pressable>
          </View>

          <View style={styles.toggleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>注入到后台辅助 Agent</Text>
              <Text style={styles.hint}>默认跳过后台任务 agent 以节省进程与 token</Text>
            </View>
            <Pressable
              accessibilityRole="switch"
              onPress={() => setInjectBackground((v) => !v)}
              style={[styles.togglePill, injectBackground && styles.togglePillOn]}
            >
              <Text style={injectBackground ? styles.chipTextActive : styles.chipText}>
                {injectBackground ? "允许" : "跳过"}
              </Text>
            </Pressable>
          </View>
        </View>

        {probeResult ? (
          <View
            style={[
              styles.probeBox,
              {
                borderColor: probeResult.ok
                  ? theme.colors.statusSuccess
                  : theme.colors.statusDanger,
              },
            ]}
          >
            <Text
              style={{
                color: probeResult.ok
                  ? theme.colors.statusSuccess
                  : theme.colors.statusDanger,
                fontSize: 13,
                fontWeight: "600",
              }}
            >
              {probeResult.ok ? "✓ " : "✕ "}
              {probeResult.message}（{probeResult.latencyMs}ms）
            </Text>
            {probeResult.serverName ? (
              <Text style={styles.hint}>
                服务端：{probeResult.serverName}
                {probeResult.serverVersion ? ` v${probeResult.serverVersion}` : ""}
              </Text>
            ) : null}
            {probeResult.missingEnvVars && probeResult.missingEnvVars.length > 0 ? (
              <Text style={{ color: theme.colors.statusWarning, fontSize: 12 }}>
                未找到环境变量：{probeResult.missingEnvVars.join(", ")}
              </Text>
            ) : null}
          </View>
        ) : null}

        {errorText ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{errorText}</Text>
          </View>
        ) : null}

        <View style={styles.footer}>
          <Pressable
            accessibilityRole="button"
            disabled={probing}
            onPress={() => void handleProbe()}
            style={styles.secondaryBtn}
          >
            <Icon name="Activity" size={14} color={theme.colors.foreground} />
            <Text style={styles.chipText}>{probing ? "探测中..." : "测试连接"}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => onOpenChange(false)}
            style={styles.secondaryBtn}
          >
            <Text style={styles.chipText}>取消</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => void handleSave()}
            style={styles.primaryBtn}
          >
            <Icon name="Check" size={14} color={theme.colors.accentForeground} />
            <Text style={styles.chipTextActive}>{saving ? "保存中..." : "保存"}</Text>
          </Pressable>
        </View>
      </Modal.Content>
    </Modal>
  );
}

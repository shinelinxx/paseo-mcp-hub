import { useRpc, type PluginHostProps } from "@getpaseo/plugin/client";
import { copyText, Icon, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { exportJsonRpc, importJsonRpc } from "../shared/contracts";
import type { McpHubConfig } from "../shared/types";

export interface ImportExportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (config: McpHubConfig) => void;
  theme: PluginHostProps["theme"];
  layout: PluginHostProps["layout"];
}

export function ImportExportModal({
  open,
  onOpenChange,
  onImported,
  theme,
  layout,
}: ImportExportModalProps) {
  const toast = useToast();
  const runImport = useRpc(importJsonRpc);
  const runExport = useRpc(exportJsonRpc);

  const [tab, setTab] = useState<"import" | "export">("import");
  const [rawJson, setRawJson] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [importing, setImporting] = useState(false);
  const [summary, setSummary] = useState<{
    imported: string[];
    skipped: string[];
    errors: string[];
  } | null>(null);

  const [includeDisabled, setIncludeDisabled] = useState(true);
  const [exportedJson, setExportedJson] = useState("");
  const [exportCount, setExportCount] = useState(0);

  useEffect(() => {
    if (!open) return;
    setSummary(null);
  }, [open]);

  useEffect(() => {
    if (!open || tab !== "export") return;
    let active = true;
    void runExport({ includeDisabled })
      .then((res) => {
        if (!active) return;
        setExportedJson(res.json);
        setExportCount(res.count);
      })
      .catch((err) => {
        if (!active) return;
        toast.error(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [open, tab, includeDisabled, runExport, toast]);

  const styles = useMemo(
    () => ({
      tabRow: {
        flexDirection: "row" as const,
        gap: 8,
      },
      chip: {
        paddingHorizontal: 12,
        paddingVertical: 8,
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
        fontSize: 13,
        fontWeight: "500" as const,
      },
      chipTextActive: {
        color: theme.colors.accentForeground,
        fontSize: 13,
        fontWeight: "600" as const,
      },
      hint: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
      },
      editor: {
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 8,
        padding: 12,
        color: theme.colors.foreground,
        fontSize: 12,
        minHeight: 180,
        textAlignVertical: "top" as const,
      },
      rowBetween: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 10,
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
      summaryBox: {
        padding: 10,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        gap: 4,
      },
      footer: {
        flexDirection: layout.compact ? ("column" as const) : ("row" as const),
        justifyContent: "flex-end" as const,
        gap: 8,
      },
    }),
    [theme, layout.compact],
  );

  const handleImport = async () => {
    if (!rawJson.trim()) {
      toast.error("请先粘贴 MCP JSON 配置");
      return;
    }
    setImporting(true);
    try {
      const res = await runImport({ rawJson, overwrite });
      setSummary({
        imported: res.imported,
        skipped: res.skipped,
        errors: res.errors,
      });
      if (res.imported.length > 0) {
        onImported(res.config);
        toast.show(`已导入 ${res.imported.length} 个 MCP 服务`, { variant: "success" });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  const handleCopy = async () => {
    try {
      await copyText(exportedJson);
      toast.show("已复制标准 mcpServers JSON", { variant: "success" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "复制失败");
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="导入 / 导出标准 JSON"
      icon={<Icon name="FileJson" size={18} color={theme.colors.accent} />}
    >
      <Modal.Content>
        <View style={styles.tabRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setTab("import")}
            style={[styles.chip, tab === "import" && styles.chipActive]}
          >
            <Text style={tab === "import" ? styles.chipTextActive : styles.chipText}>导入 JSON</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setTab("export")}
            style={[styles.chip, tab === "export" && styles.chipActive]}
          >
            <Text style={tab === "export" ? styles.chipTextActive : styles.chipText}>导出 JSON</Text>
          </Pressable>
        </View>

        {tab === "import" ? (
          <>
            <Text style={styles.hint}>
              支持标准 Claude / Cursor / Antigravity / VS Code 的 {"{ \"mcpServers\": { ... } }"}{" "}
              格式，也支持直接粘贴服务映射对象。
            </Text>
            <TextInput
              value={rawJson}
              onChangeText={setRawJson}
              placeholder={'{\n  "mcpServers": {\n    "context7": {\n      "command": "npx",\n      "args": ["-y", "@upstash/context7-mcp"]\n    }\n  }\n}'}
              placeholderTextColor={theme.colors.foregroundMuted}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.editor}
            />

            <View style={styles.rowBetween}>
              <Text style={styles.hint}>遇到同名服务时覆盖已有配置</Text>
              <Pressable
                accessibilityRole="switch"
                onPress={() => setOverwrite((v) => !v)}
                style={[styles.chip, overwrite && styles.chipActive]}
              >
                <Text style={overwrite ? styles.chipTextActive : styles.chipText}>
                  {overwrite ? "覆盖同名" : "跳过同名"}
                </Text>
              </Pressable>
            </View>

            {summary ? (
              <View style={styles.summaryBox}>
                {summary.imported.length > 0 ? (
                  <Text style={{ color: theme.colors.statusSuccess, fontSize: 12 }}>
                    ✓ 已导入：{summary.imported.join(", ")}
                  </Text>
                ) : null}
                {summary.skipped.length > 0 ? (
                  <Text style={{ color: theme.colors.statusWarning, fontSize: 12 }}>
                    已跳过（同名）：{summary.skipped.join(", ")}
                  </Text>
                ) : null}
                {summary.errors.map((err, i) => (
                  <Text key={i} style={{ color: theme.colors.statusDanger, fontSize: 12 }}>
                    ✕ {err}
                  </Text>
                ))}
              </View>
            ) : null}

            <View style={styles.footer}>
              <Pressable
                accessibilityRole="button"
                disabled={importing}
                onPress={() => void handleImport()}
                style={styles.primaryBtn}
              >
                <Icon name="Download" size={14} color={theme.colors.accentForeground} />
                <Text style={styles.chipTextActive}>{importing ? "导入中..." : "执行导入"}</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <>
            <View style={styles.rowBetween}>
              <Text style={styles.hint}>共 {exportCount} 个服务（保留 ${"{ENV_VAR}"} 占位符）</Text>
              <Pressable
                accessibilityRole="switch"
                onPress={() => setIncludeDisabled((v) => !v)}
                style={[styles.chip, includeDisabled && styles.chipActive]}
              >
                <Text style={includeDisabled ? styles.chipTextActive : styles.chipText}>
                  {includeDisabled ? "含已停用" : "仅已启用"}
                </Text>
              </Pressable>
            </View>
            <TextInput
              value={exportedJson}
              editable={false}
              multiline
              style={styles.editor}
            />
            <View style={styles.footer}>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleCopy()}
                style={styles.primaryBtn}
              >
                <Icon name="Copy" size={14} color={theme.colors.accentForeground} />
                <Text style={styles.chipTextActive}>复制 JSON</Text>
              </Pressable>
            </View>
          </>
        )}
      </Modal.Content>
    </Modal>
  );
}

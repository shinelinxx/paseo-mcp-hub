import { useRpc, type PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, Loading, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { importDiscoveredRpc, scanLocalClisRpc } from "../shared/contracts";
import type { DiscoveredMcp, McpHubConfig, ScannedSource } from "../shared/types";

export interface CliScannerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingNames: ReadonlySet<string>;
  onImported: (config: McpHubConfig) => void;
  theme: PluginHostProps["theme"];
  layout: PluginHostProps["layout"];
}

function itemKey(item: DiscoveredMcp): string {
  return `${item.source}::${item.name}`;
}

export function CliScannerModal({
  open,
  onOpenChange,
  existingNames,
  onImported,
  theme,
  layout,
}: CliScannerModalProps) {
  const toast = useToast();
  const scanClis = useRpc(scanLocalClisRpc);
  const importDiscovered = useRpc(importDiscoveredRpc);

  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<DiscoveredMcp[]>([]);
  const [sources, setSources] = useState<ScannedSource[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [overwrite, setOverwrite] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    void scanClis({})
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setSources(res.sources);
        const preselected = new Set<string>();
        const seenNames = new Set<string>();
        for (const item of res.items) {
          if (!existingNames.has(item.name) && !seenNames.has(item.name)) {
            preselected.add(itemKey(item));
            seenNames.add(item.name);
          }
        }
        setSelectedKeys(preselected);
      })
      .catch((err) => {
        if (!active) return;
        toast.error(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, existingNames, scanClis, toast]);

  const styles = useMemo(
    () => ({
      hint: { color: theme.colors.foregroundMuted, fontSize: 12 },
      sourceWrap: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        gap: 6,
      },
      sourceBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      },
      card: {
        padding: 12,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        gap: 4,
      },
      cardSelected: {
        borderColor: theme.colors.accent,
      },
      rowBetween: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      title: {
        color: theme.colors.foreground,
        fontSize: 14,
        fontWeight: "600" as const,
      },
      badge: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        backgroundColor: theme.colors.surface2,
      },
      badgeText: {
        color: theme.colors.foregroundMuted,
        fontSize: 11,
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
      chipText: { color: theme.colors.foreground, fontSize: 12, fontWeight: "500" as const },
      chipTextActive: {
        color: theme.colors.accentForeground,
        fontSize: 12,
        fontWeight: "600" as const,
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
      footer: {
        flexDirection: layout.compact ? ("column" as const) : ("row" as const),
        justifyContent: "space-between" as const,
        alignItems: layout.compact ? ("stretch" as const) : ("center" as const),
        gap: 10,
      },
    }),
    [theme, layout.compact],
  );

  const toggleItem = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleImport = async () => {
    const picked = items.filter((item) => selectedKeys.has(itemKey(item)));
    if (picked.length === 0) {
      toast.error("请至少选择一个 MCP 服务");
      return;
    }
    setImporting(true);
    try {
      const res = await importDiscovered({ items: picked, overwrite });
      if (res.imported.length > 0) {
        onImported(res.config);
        toast.show(
          `成功导入 ${res.imported.length} 个服务${res.skipped.length > 0 ? `，跳过 ${res.skipped.length} 个同名` : ""}`,
          { variant: "success" },
        );
        onOpenChange(false);
      } else {
        toast.show(`未导入新服务（跳过 ${res.skipped.length} 个同名）`, { variant: "warning" });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="扫描本地 CLI MCP 配置"
      icon={<Icon name="Radar" size={18} color={theme.colors.accent} />}
    >
      <Modal.Content>
        <Text style={styles.hint}>
          仅只读扫描本机常见 CLI 配置文件，不会修改任何原有文件。导入到 MCP Hub 后建议移除原 CLI
          中的重复项以避免工具重复加载。
        </Text>

        {loading ? (
          <View style={{ minHeight: 120 }}>
            <Loading />
          </View>
        ) : (
          <>
            <View style={styles.sourceWrap}>
              {sources.map((src) => (
                <View key={src.source} style={styles.sourceBadge}>
                  <Text
                    style={{
                      color: src.found ? theme.colors.foreground : theme.colors.foregroundMuted,
                      fontSize: 11,
                    }}
                  >
                    {src.source}: {src.found ? `${src.count} 项` : "未找到"}
                  </Text>
                </View>
              ))}
            </View>

            {items.length === 0 ? (
              <View style={styles.card}>
                <Text style={styles.hint}>未在本地 CLI 配置中发现外部 MCP 服务。</Text>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {items.map((item) => {
                  const key = itemKey(item);
                  const selected = selectedKeys.has(key);
                  const alreadyExists = existingNames.has(item.name);
                  const endpoint =
                    item.transport === "stdio"
                      ? [item.command, ...item.args].join(" ")
                      : item.url;
                  return (
                    <Pressable
                      key={key}
                      accessibilityRole="checkbox"
                      onPress={() => toggleItem(key)}
                      style={[styles.card, selected && styles.cardSelected]}
                    >
                      <View style={styles.rowBetween}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                          <Icon
                            name={selected ? "CheckSquare" : "Square"}
                            size={16}
                            color={selected ? theme.colors.accent : theme.colors.foregroundMuted}
                          />
                          <Text style={styles.title} numberOfLines={1}>
                            {item.name}
                          </Text>
                        </View>
                        <View style={{ flexDirection: "row", gap: 6 }}>
                          <View style={styles.badge}>
                            <Text style={styles.badgeText}>{item.source}</Text>
                          </View>
                          <View style={styles.badge}>
                            <Text style={styles.badgeText}>{item.transport.toUpperCase()}</Text>
                          </View>
                        </View>
                      </View>
                      <Text style={styles.hint} numberOfLines={1}>
                        {endpoint}
                      </Text>
                      {alreadyExists ? (
                        <Text style={{ color: theme.colors.statusWarning, fontSize: 11 }}>
                          MCP Hub 中已存在同名服务
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            )}

            {items.length > 0 ? (
              <View style={styles.footer}>
                <Pressable
                  accessibilityRole="switch"
                  onPress={() => setOverwrite((v) => !v)}
                  style={[styles.chip, overwrite && styles.chipActive]}
                >
                  <Text style={overwrite ? styles.chipTextActive : styles.chipText}>
                    {overwrite ? "覆盖同名服务" : "跳过同名服务"}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={importing || selectedKeys.size === 0}
                  onPress={() => void handleImport()}
                  style={styles.primaryBtn}
                >
                  <Icon name="Download" size={14} color={theme.colors.accentForeground} />
                  <Text style={styles.chipTextActive}>
                    {importing ? "导入中..." : `导入已选（${selectedKeys.size}）`}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </>
        )}
      </Modal.Content>
    </Modal>
  );
}

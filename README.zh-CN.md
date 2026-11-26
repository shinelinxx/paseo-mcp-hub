# Paseo MCP Hub

[English README](./README.md)

在 [Paseo](https://paseo.sh) daemon 上统一配置外部 MCP（Model Context Protocol）服务，切换任意兼容 Provider（Claude Code、Codex、Antigravity、GitHub Copilot、OpenCode、Muse 以及各类 ACP Agent）时自动注入，无需在每个 CLI 配置文件里重复维护。

## 核心功能

- **一次配置，全 Provider 通用**：通过 Paseo 的 `agent.open.before` 生命周期钩子注入标准 `stdio` / `http` / `sse` MCP 配置，由 Paseo 自动转换为各 Provider 原生格式。
- **精细作用域控制**：支持全局总开关、按 Provider 过滤（全部 / 仅选定 / 排除）、按工作区路径前缀过滤（支持 `~/`）、后台辅助 Agent 跳过策略，以及自动跳过历史加载（`purpose === "history"`）。
- **单会话 MCP 胶囊**：在活跃对话输入框上方展示当前会话实际生效的 MCP 数量，支持按会话单独强制开启/关闭覆盖并一键重载会话生效。
- **真实连接与工具探测**：一键对 `stdio` 进程或 `http` / `sse` 端点发起 `initialize` + `tools/list` 握手探测，返回延迟、服务端信息、可用工具列表与缺失环境变量提示。
- **标准 JSON 导入导出 + 本地 CLI 扫描**：支持粘贴标准 `{ "mcpServers": { ... } }` 导入导出；支持只读扫描本机 Claude Code、Codex CLI（TOML）、Antigravity、Gemini CLI、Cursor、OpenCode 配置一键迁移，并自动检测同名重复配置。
- **密钥安全**：配置保存在 `<PASEO_HOME>/mcp-hub/config.json`（权限 `0600`），支持 `${ENV_VAR}` 与 `${ENV_VAR:-default}` 读取 daemon 环境变量，绝不向日志输出敏感值。

## 环境要求

- Paseo `>= 0.17.4`
- 已在 Paseo 中启用插件（`~/.paseo/config.json` 中 `pluginsEnabled: true`）

## 安装

直接通过 GitHub 安装：

```bash
paseo plugin install github:shinelinxx/paseo-mcp-hub --id mcp-hub
```

或本地克隆开发安装：

```bash
git clone https://github.com/shinelinxx/paseo-mcp-hub.git
cd paseo-mcp-hub
npm install
paseo plugin install "$(pwd)" --id mcp-hub
```

## 使用方式

- 从左侧边栏顶部点击 **MCP Hub**，或通过 **Settings → MCP Hub**、`⌘K` 搜索 **MCP Hub**、或在工作区输入 `/mcp` 打开管理界面。
- 点击 **“扫描本地 CLI”** 可一键导入已有配置（导入后建议清理原 CLI 中的同名项，避免工具重复加载）。
- 在任意对话输入框上方点击 **`MCP`** 胶囊即可查看/临时调整当前会话的 MCP 并一键重载生效。

## 开发与测试

```bash
npm install
npm run typecheck
npm test
paseo plugin reload mcp-hub
```

## 开源协议

[MIT](./LICENSE)

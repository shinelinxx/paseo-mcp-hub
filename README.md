# Paseo MCP Hub

[中文文档](./README.zh-CN.md)

Configure external Model Context Protocol (MCP) servers once on your [Paseo](https://paseo.sh) daemon and automatically inject them across every compatible provider (Claude Code, Codex, Antigravity, GitHub Copilot, OpenCode, Muse, and ACP agents).

## Features

- **Configure once, inject everywhere**: Hooks into Paseo's `agent.open.before` lifecycle hook and supplies canonical `stdio`, `http`, and `sse` MCP server definitions translated by Paseo into each provider's native format.
- **Granular scoping**: Filter each MCP server by provider (`all` / `include` / `exclude`), workspace directory prefix (with `~/` expansion), background agent policy, and a global master kill switch. Automatically skips history-only opens (`purpose === "history"`).
- **Per-session composer pill**: Inspect effective MCP servers directly from any active conversation, toggle per-session overrides (force ON / force OFF / restore default), and reload the session in one tap.
- **Live connectivity & tool probe**: Sends real MCP `initialize` + `tools/list` handshakes to verify `stdio` processes and `http`/`sse` endpoints, reporting latency, server info, discovered tool count, and missing environment variables.
- **Standard JSON import/export & local CLI scanner**: Paste standard `{ "mcpServers": { ... } }` JSON or run a read-only scan of existing local CLI configs (Claude Code, Codex CLI TOML, Antigravity, Gemini CLI, Cursor, OpenCode) with duplicate detection warnings.
- **Secret hygiene**: Stores configs locally at `<PASEO_HOME>/mcp-hub/config.json` with `0600` permissions, supports `${ENV_VAR}` and `${ENV_VAR:-default}` daemon environment expansion, and never logs env/header values.

## Requirements

- Paseo `>= 0.17.4` with plugins enabled (`pluginsEnabled: true` in `~/.paseo/config.json`)

## Install

Install directly from GitHub:

```bash
paseo plugin install github:shinelinxx/paseo-mcp-hub --id mcp-hub
```

Or install from a local clone for development:

```bash
git clone https://github.com/shinelinxx/paseo-mcp-hub.git
cd paseo-mcp-hub
npm install
paseo plugin install "$(pwd)" --id mcp-hub
```

## Usage

- Open **MCP Hub** from the Paseo sidebar header, **Settings → MCP Hub**, Command Center (`⌘K` / `Ctrl+K`), or `/mcp` in any workspace composer.
- Use **Scan Local CLIs** to import existing MCP definitions from Claude Code, Codex, Antigravity, Gemini CLI, Cursor, or OpenCode (remember to remove duplicates from native CLI configs to avoid loading the same tools twice).
- Click the **`MCP`** pill above any active agent composer to view active servers for that session, toggle per-session overrides, and reload the session.

## Development

```bash
npm install
npm run typecheck
npm test
paseo plugin reload mcp-hub
```

## License

[MIT](./LICENSE)

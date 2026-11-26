MCP Hub lets you configure external Model Context Protocol (MCP) servers once on your Paseo daemon and automatically inject them when any compatible provider opens a session.

It hooks into `agent.open.before` so servers defined in a single local registry are translated by Paseo into each provider's native format (including Claude Code, Codex, OpenCode, Muse, and ACP providers such as Antigravity and GitHub Copilot) without duplicating configs across CLI tools or persisting secrets into agent snapshots.

## Capabilities

- Supports `stdio`, `http`, and `sse` MCP transports with `${ENV_VAR}` and `${ENV_VAR:-default}` daemon environment expansion in arguments, URLs, environment variables, and headers.
- Controls injection scope per server by provider (all, include, exclude) and workspace path prefix, plus a global master toggle and automatic skipping for history-only opens and background agents.
- Includes a live connectivity and tool discovery probe (`initialize` and `tools/list`) for both stdio and HTTP/SSE servers.
- Imports and exports standard `mcpServers` JSON and optionally scans local CLI configs (Claude, Codex, Gemini/Antigravity, Cursor, OpenCode) read-only for one-click migration and duplicate detection.
- Adds an optional per-agent composer pill to inspect effective MCP servers for the current session, apply per-session overrides, and reload the session on demand.

## Storage and privacy

Configurations are stored locally on the daemon machine at `<PASEO_HOME>/mcp-hub/config.json` with `0600` file permissions. Environment variable values and HTTP headers are never logged to plugin stdout/stderr.

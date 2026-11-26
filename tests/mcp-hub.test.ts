import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import test from "node:test";
import { buildCanonicalMcpConfig, expandEnvString } from "../server/env-expand.ts";
import {
  formatStandardMcpJson,
  parseCodexTomlMcpServers,
  parseMcpServersJson,
} from "../server/importer.ts";
import { probeMcpServer } from "../server/probe.ts";
import { resolveMcpServersForSession } from "../server/resolver.ts";
import { McpHubStore } from "../server/store.ts";
import { matchesWorkspacePath } from "../shared/evaluate.ts";
import {
  createDefaultConfig,
  SESSION_META_KEY,
  type McpHubConfig,
  type McpServerEntry,
} from "../shared/types.ts";

function makeServer(overrides: Partial<McpServerEntry> = {}): McpServerEntry {
  return {
    name: "context7",
    description: "",
    enabled: true,
    transport: "stdio",
    command: "npx",
    args: ["-y", "@upstash/context7-mcp"],
    env: {},
    url: "",
    headers: {},
    alwaysLoad: false,
    injectBackground: false,
    scope: {
      providerMode: "all",
      providers: [],
      workspaceMode: "all",
      workspacePaths: [],
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

test("expandEnvString handles present vars, defaults, and missing vars", () => {
  const res = expandEnvString(
    "Bearer ${API_KEY} ${FALLBACK_VAR:-default-val} ${MISSING_ONE}",
    { API_KEY: "secret-123" },
  );
  assert.equal(res.value, "Bearer secret-123 default-val ${MISSING_ONE}");
  assert.deepEqual(res.missing, ["MISSING_ONE"]);
});

test("buildCanonicalMcpConfig builds stdio and http configs cleanly", () => {
  const stdio = buildCanonicalMcpConfig(
    makeServer({
      command: "node",
      args: ["${SCRIPT_PATH:-/app/server.js}"],
      env: { TOKEN: "${MY_TOKEN}" },
      alwaysLoad: true,
    }),
    { MY_TOKEN: "abc" },
  );
  assert.deepEqual(stdio.missingEnvVars, []);
  assert.deepEqual(stdio.config, {
    type: "stdio",
    command: "node",
    args: ["/app/server.js"],
    env: { TOKEN: "abc" },
    alwaysLoad: true,
  });

  const http = buildCanonicalMcpConfig(
    makeServer({
      transport: "http",
      command: "",
      args: [],
      url: "https://mcp.example.com/v1",
      headers: { Authorization: "Bearer ${TOKEN}" },
    }),
    { TOKEN: "xyz" },
  );
  assert.deepEqual(http.config, {
    type: "http",
    url: "https://mcp.example.com/v1",
    headers: { Authorization: "Bearer xyz" },
  });
});

test("matchesWorkspacePath enforces directory boundary and tilde expansion", () => {
  assert.equal(matchesWorkspacePath("/Users/alice/app", "~/app", "/Users/alice"), true);
  assert.equal(matchesWorkspacePath("/Users/alice/app/sub", "~/app", "/Users/alice"), true);
  assert.equal(matchesWorkspacePath("/Users/alice/app2", "~/app", "/Users/alice"), false);
});

test("resolveMcpServersForSession respects history, provider, workspace, background, existing, and overrides", () => {
  const config: McpHubConfig = {
    ...createDefaultConfig(),
    servers: [
      makeServer({ name: "global-mcp" }),
      makeServer({
        name: "codex-only",
        scope: {
          providerMode: "include",
          providers: ["codex"],
          workspaceMode: "all",
          workspacePaths: [],
        },
      }),
      makeServer({
        name: "proj-only",
        scope: {
          providerMode: "all",
          providers: [],
          workspaceMode: "include",
          workspacePaths: ["~/work/repo-a"],
        },
      }),
      makeServer({
        name: "disabled-global",
        enabled: false,
      }),
      makeServer({
        name: "bg-allowed",
        injectBackground: true,
      }),
    ],
  };

  // 1. History open must inject nothing
  const historyRes = resolveMcpServersForSession(
    config,
    {
      provider: "codex",
      cwd: "/Users/alice/work/repo-a",
      purpose: "history",
      background: false,
      metadata: {},
      mcpServers: {},
    },
    { homeDir: "/Users/alice" },
  );
  assert.deepEqual(historyRes.injectedNames, []);

  // 2. Interactive codex in repo-a gets global-mcp, codex-only, proj-only, bg-allowed
  const codexRes = resolveMcpServersForSession(
    config,
    {
      provider: "codex",
      cwd: "/Users/alice/work/repo-a/pkg",
      purpose: "interactive",
      background: false,
      metadata: {},
      mcpServers: {},
    },
    { homeDir: "/Users/alice" },
  );
  assert.deepEqual(codexRes.injectedNames, ["global-mcp", "codex-only", "proj-only", "bg-allowed"]);

  // 3. Antigravity in repo-b with session override forcing disabled-global ON and global-mcp OFF,
  //    plus existing bg-allowed preserved.
  const agyRes = resolveMcpServersForSession(
    config,
    {
      provider: "antigravity",
      cwd: "/Users/alice/work/repo-b",
      purpose: "interactive",
      background: false,
      metadata: {
        [SESSION_META_KEY]: {
          overrides: {
            "disabled-global": true,
            "global-mcp": false,
          },
        },
      },
      mcpServers: {
        "bg-allowed": { type: "http", url: "http://already-present" },
      },
    },
    { homeDir: "/Users/alice" },
  );
  assert.deepEqual(agyRes.injectedNames, ["disabled-global"]);

  // 4. Background agent skips non-injectBackground servers
  const bgRes = resolveMcpServersForSession(
    config,
    {
      provider: "codex",
      cwd: "/Users/alice/work/repo-a",
      purpose: "interactive",
      background: true,
      metadata: {},
      mcpServers: {},
    },
    { homeDir: "/Users/alice" },
  );
  assert.deepEqual(bgRes.injectedNames, ["bg-allowed"]);
});

test("parseMcpServersJson and parseCodexTomlMcpServers parse multi-client formats", () => {
  const jsonInput = JSON.stringify({
    mcpServers: {
      fs: { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "."] },
      remoteDocs: { serverUrl: "https://docs.example.com/mcp", headers: { "X-Key": "${KEY}" } },
      paseo: { url: "http://localhost:6767/mcp" },
    },
  });
  const parsed = parseMcpServersJson(jsonInput);
  assert.equal(parsed.drafts.length, 2);
  assert.equal(parsed.drafts[0].name, "fs");
  assert.equal(parsed.drafts[0].transport, "stdio");
  assert.equal(parsed.drafts[1].name, "remoteDocs");
  assert.equal(parsed.drafts[1].transport, "http");
  assert.equal(parsed.errors.length, 1); // reserved paseo skipped

  const exported = formatStandardMcpJson(
    parsed.drafts.map((d) => ({ ...d, createdAt: "", updatedAt: "" })),
    true,
  );
  assert.equal(exported.count, 2);
  assert.ok(exported.json.includes('"remoteDocs"'));

  const toml = `
[mcp_servers.github]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-github"]

[mcp_servers.github.env]
GITHUB_PERSONAL_ACCESS_TOKEN = "tok"

[mcp_servers."remote-http"]
url = "https://api.example.com/mcp"

[mcp_servers."remote-http".http_headers]
Authorization = "Bearer 123"
`;
  const codexItems = parseCodexTomlMcpServers(toml, "/tmp/config.toml");
  assert.equal(codexItems.length, 2);
  assert.equal(codexItems[0].name, "github");
  assert.deepEqual(codexItems[0].args, ["-y", "@modelcontextprotocol/server-github"]);
  assert.equal(codexItems[0].env.GITHUB_PERSONAL_ACCESS_TOKEN, "tok");
  assert.equal(codexItems[1].name, "remote-http");
  assert.equal(codexItems[1].transport, "http");
  assert.equal(codexItems[1].headers.Authorization, "Bearer 123");
});

test("McpHubStore persists atomically with 0600 permissions and handles CRUD", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "paseo-mcp-hub-test-"));
  const cfgPath = path.join(tmpDir, "config.json");
  const store = new McpHubStore(cfgPath);

  const initial = await store.read();
  assert.equal(initial.servers.length, 0);

  await store.upsertServer({
    name: "demo",
    description: "test server",
    enabled: true,
    transport: "stdio",
    command: "node",
    args: ["-v"],
    env: {},
    url: "",
    headers: {},
    alwaysLoad: false,
    injectBackground: false,
    scope: {
      providerMode: "all",
      providers: [],
      workspaceMode: "all",
      workspacePaths: [],
    },
  });

  const stat = await fs.stat(cfgPath);
  assert.equal(stat.mode & 0o777, 0o600);

  const toggled = await store.toggleServer("demo", false);
  assert.equal(toggled.servers[0].enabled, false);

  const deleted = await store.deleteServer("demo");
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.config.servers.length, 0);

  await fs.rm(tmpDir, { recursive: true, force: true });
});

test("probeMcpServer handshakes with a real stdio JSON-RPC MCP server", async () => {
  const mockScript = `
    let buf = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf("\\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.method === "initialize") {
          process.stdout.write(JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              protocolVersion: "2024-11-05",
              serverInfo: { name: "mock-mcp", version: "1.2.3" },
              capabilities: { tools: {} }
            }
          }) + "\\n");
        } else if (msg.method === "tools/list") {
          process.stdout.write(JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            result: { tools: [{ name: "alpha" }, { name: "beta" }] }
          }) + "\\n");
        }
      }
    });
  `;
  const result = await probeMcpServer(
    makeServer({
      name: "mock",
      command: process.execPath,
      args: ["-e", mockScript],
    }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.serverName, "mock-mcp");
  assert.equal(result.serverVersion, "1.2.3");
  assert.equal(result.toolCount, 2);
  assert.deepEqual(result.toolNames, ["alpha", "beta"]);
});

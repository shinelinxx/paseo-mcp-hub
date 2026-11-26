import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import type { McpServerDraft, McpServerEntry, ProbeResult } from "../shared/types.ts";
import { buildCanonicalMcpConfig } from "./env-expand.ts";

const PROBE_TIMEOUT_MS = 10_000;

function isExecutableFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveCommandOnPath(command: string, env: Record<string, string | undefined>): string | null {
  if (!command) return null;
  if (command.includes("/") || command.includes("\\")) {
    return isExecutableFile(command) ? command : null;
  }
  const pathValue = env.PATH || process.env.PATH || "";
  const dirs = pathValue.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, command);
    if (isExecutableFile(candidate)) return candidate;
  }
  return null;
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
}

function parseBufferedMessages(buffer: string): { messages: JsonRpcResponse[]; rest: string } {
  const messages: JsonRpcResponse[] = [];
  let cursor = buffer;

  while (cursor.length > 0) {
    // Support Content-Length framing (LSP-style MCP stdio)
    const headerMatch = cursor.match(/^Content-Length:\s*(\d+)\r?\n(?:[^\r\n]+\r?\n)*\r?\n/i);
    if (headerMatch) {
      const length = Number.parseInt(headerMatch[1], 10);
      const headerBytes = headerMatch[0].length;
      const bodyStart = headerBytes;
      if (Buffer.byteLength(cursor.slice(bodyStart), "utf8") < length) {
        break;
      }
      const restBuf = Buffer.from(cursor.slice(bodyStart), "utf8");
      const jsonText = restBuf.subarray(0, length).toString("utf8");
      cursor = restBuf.subarray(length).toString("utf8");
      try {
        const parsed = JSON.parse(jsonText) as JsonRpcResponse;
        messages.push(parsed);
      } catch {
        // Ignore malformed frame
      }
      continue;
    }

    // Support newline-delimited JSON-RPC (standard MCP stdio SDK)
    const nlIndex = cursor.indexOf("\n");
    if (nlIndex < 0) break;
    const line = cursor.slice(0, nlIndex).trim();
    cursor = cursor.slice(nlIndex + 1);
    if (!line || !line.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(line) as JsonRpcResponse;
      messages.push(parsed);
    } catch {
      // Non-JSON log line on stdout; skip
    }
  }

  return { messages, rest: cursor };
}

async function probeStdioServer(
  command: string,
  args: string[],
  extraEnv: Record<string, string>,
  missingEnvVars: string[],
): Promise<ProbeResult> {
  const start = Date.now();
  const mergedEnv = { ...process.env, ...extraEnv };
  const resolved = resolveCommandOnPath(command, mergedEnv);

  if (!resolved) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: `找不到可执行命令 "${command}"（请确认它在 daemon 的 PATH 中，或改用绝对路径）`,
      missingEnvVars: missingEnvVars.length > 0 ? missingEnvVars : undefined,
    };
  }

  return new Promise<ProbeResult>((resolve) => {
    let settled = false;
    let stdoutBuffer = "";
    let stderrTail = "";
    let serverName: string | undefined;
    let serverVersion: string | undefined;
    let initialized = false;

    const child = spawn(resolved, args, {
      env: mergedEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });

    const cleanup = () => {
      try {
        if (!child.killed) {
          child.kill("SIGTERM");
          setTimeout(() => {
            try {
              if (!child.killed) child.kill("SIGKILL");
            } catch {
              // Ignore
            }
          }, 300).unref();
        }
      } catch {
        // Ignore
      }
    };

    const finish = (result: ProbeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve({
        ...result,
        missingEnvVars: missingEnvVars.length > 0 ? missingEnvVars : undefined,
      });
    };

    const timer = setTimeout(() => {
      const hint = stderrTail.trim() ? `（stderr: ${stderrTail.trim().slice(-200)}）` : "";
      if (initialized) {
        finish({
          ok: true,
          latencyMs: Date.now() - start,
          serverName,
          serverVersion,
          message: `MCP 握手成功，但 tools/list 超时${hint}`,
        });
      } else {
        finish({
          ok: false,
          latencyMs: Date.now() - start,
          message: `连接超时（>${PROBE_TIMEOUT_MS / 1000}s 未收到 initialize 响应）${hint}`,
        });
      }
    }, PROBE_TIMEOUT_MS);

    child.on("error", (err) => {
      finish({
        ok: false,
        latencyMs: Date.now() - start,
        message: `进程启动失败：${err.message}`,
      });
    });

    child.on("exit", (code, signal) => {
      if (settled) return;
      const hint = stderrTail.trim() ? `：${stderrTail.trim().slice(-240)}` : "";
      finish({
        ok: false,
        latencyMs: Date.now() - start,
        message: `进程提前退出（code=${code ?? "null"}, signal=${signal ?? "null"}）${hint}`,
      });
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString("utf8")).slice(-600);
    });

    child.stdout.on("data", (chunk: Buffer) => {
      stdoutBuffer += chunk.toString("utf8");
      const { messages, rest } = parseBufferedMessages(stdoutBuffer);
      stdoutBuffer = rest;

      for (const msg of messages) {
        if (msg.id === 1) {
          if (msg.error) {
            finish({
              ok: false,
              latencyMs: Date.now() - start,
              message: `MCP initialize 失败：${msg.error.message ?? "unknown error"}`,
            });
            return;
          }
          initialized = true;
          const info = msg.result?.serverInfo as
            | { name?: string; version?: string }
            | undefined;
          serverName = info?.name;
          serverVersion = info?.version;

          const notif = `${JSON.stringify({
            jsonrpc: "2.0",
            method: "notifications/initialized",
          })}\n`;
          const listReq = `${JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "tools/list",
            params: {},
          })}\n`;
          child.stdin.write(notif + listReq);
        } else if (msg.id === 2) {
          if (msg.error) {
            finish({
              ok: true,
              latencyMs: Date.now() - start,
              serverName,
              serverVersion,
              message: `握手成功（tools/list 返回：${msg.error.message ?? "unsupported"}）`,
            });
            return;
          }
          const rawTools = Array.isArray(msg.result?.tools)
            ? (msg.result?.tools as Array<{ name?: string }>)
            : [];
          const toolNames = rawTools
            .map((t) => (typeof t?.name === "string" ? t.name : ""))
            .filter(Boolean);
          finish({
            ok: true,
            latencyMs: Date.now() - start,
            serverName,
            serverVersion,
            toolCount: toolNames.length,
            toolNames: toolNames.slice(0, 30),
            message: `连接成功 · 发现 ${toolNames.length} 个工具`,
          });
          return;
        }
      }
    });

    const initReq = `${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "paseo-mcp-hub", version: "0.1.0" },
      },
    })}\n`;
    child.stdin.write(initReq);
  });
}

function extractJsonRpcFromSseText(text: string): JsonRpcResponse | null {
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (!payload.startsWith("{")) continue;
    try {
      return JSON.parse(payload) as JsonRpcResponse;
    } catch {
      // Keep scanning
    }
  }
  return null;
}

async function probeHttpOrSseServer(
  transport: "http" | "sse",
  url: string,
  headers: Record<string, string>,
  missingEnvVars: string[],
): Promise<ProbeResult> {
  const start = Date.now();
  const missingProp = missingEnvVars.length > 0 ? { missingEnvVars } : {};

  if (transport === "sse") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          Accept: "text/event-stream",
          ...headers,
        },
        signal: controller.signal,
      });
      const statusCode = response.status;
      if (!response.ok) {
        return {
          ok: false,
          statusCode,
          latencyMs: Date.now() - start,
          message: `SSE 端点返回 HTTP ${statusCode} ${response.statusText}`,
          ...missingProp,
        };
      }
      // Read just the first chunk to confirm SSE stream opens cleanly, then abort.
      const reader = response.body?.getReader();
      if (reader) {
        await Promise.race([
          reader.read(),
          new Promise((r) => setTimeout(r, 1500)),
        ]);
        await reader.cancel().catch(() => undefined);
      }
      return {
        ok: true,
        statusCode,
        latencyMs: Date.now() - start,
        message: `SSE 端点可达（HTTP ${statusCode}）`,
        ...missingProp,
      };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: `SSE 连接失败：${error instanceof Error ? error.message : String(error)}`,
        ...missingProp,
      };
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  // Streamable HTTP MCP probe
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const initResponse = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "paseo-mcp-hub", version: "0.1.0" },
        },
      }),
      signal: controller.signal,
    });

    const statusCode = initResponse.status;
    if (!initResponse.ok) {
      return {
        ok: false,
        statusCode,
        latencyMs: Date.now() - start,
        message: `HTTP 端点返回 ${statusCode} ${initResponse.statusText}`,
        ...missingProp,
      };
    }

    const contentType = initResponse.headers.get("content-type") ?? "";
    const sessionId = initResponse.headers.get("mcp-session-id");
    const bodyText = await initResponse.text();
    let rpc: JsonRpcResponse | null = null;
    if (contentType.includes("text/event-stream")) {
      rpc = extractJsonRpcFromSseText(bodyText);
    } else {
      try {
        rpc = JSON.parse(bodyText) as JsonRpcResponse;
      } catch {
        rpc = extractJsonRpcFromSseText(bodyText);
      }
    }

    if (rpc?.error) {
      return {
        ok: false,
        statusCode,
        latencyMs: Date.now() - start,
        message: `MCP initialize 错误：${rpc.error.message ?? "unknown"}`,
        ...missingProp,
      };
    }

    const info = rpc?.result?.serverInfo as { name?: string; version?: string } | undefined;
    let toolCount: number | undefined;
    let toolNames: string[] | undefined;

    // Try tools/list if handshake succeeded
    if (rpc?.result) {
      try {
        const listHeaders: Record<string, string> = {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...headers,
          ...(sessionId ? { "mcp-session-id": sessionId } : {}),
        };
        const listRes = await fetch(url, {
          method: "POST",
          headers: listHeaders,
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "tools/list",
            params: {},
          }),
          signal: controller.signal,
        });
        if (listRes.ok) {
          const listText = await listRes.text();
          const listRpc = (listRes.headers.get("content-type") ?? "").includes("text/event-stream")
            ? extractJsonRpcFromSseText(listText)
            : (JSON.parse(listText) as JsonRpcResponse);
          const rawTools = Array.isArray(listRpc?.result?.tools)
            ? (listRpc?.result?.tools as Array<{ name?: string }>)
            : [];
          toolNames = rawTools
            .map((t) => (typeof t?.name === "string" ? t.name : ""))
            .filter(Boolean);
          toolCount = toolNames.length;
        }
      } catch {
        // Initialize already succeeded; tools/list failure is non-fatal
      }
    }

    return {
      ok: true,
      statusCode,
      latencyMs: Date.now() - start,
      serverName: info?.name,
      serverVersion: info?.version,
      toolCount,
      toolNames: toolNames?.slice(0, 30),
      message:
        toolCount !== undefined
          ? `HTTP MCP 握手成功 · 发现 ${toolCount} 个工具`
          : `HTTP MCP 握手成功（HTTP ${statusCode}）`,
      ...missingProp,
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: `HTTP 请求失败：${error instanceof Error ? error.message : String(error)}`,
      ...missingProp,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeMcpServer(entry: McpServerDraft | McpServerEntry): Promise<ProbeResult> {
  const { config, missingEnvVars } = buildCanonicalMcpConfig(entry);
  if (config.type === "stdio") {
    return probeStdioServer(config.command, config.args ?? [], config.env ?? {}, missingEnvVars);
  }
  return probeHttpOrSseServer(config.type, config.url, config.headers ?? {}, missingEnvVars);
}

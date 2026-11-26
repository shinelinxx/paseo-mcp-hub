import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {
  createDefaultConfig,
  McpHubConfigSchema,
  McpHubOptionsSchema,
  McpServerDraftSchema,
  type McpHubConfig,
  type McpHubOptions,
  type McpServerDraft,
  type McpServerEntry,
} from "../shared/types.ts";

export function resolveConfigPath(): string {
  const paseoHome = process.env.PASEO_HOME?.trim() || path.join(os.homedir(), ".paseo");
  return path.join(paseoHome, "mcp-hub", "config.json");
}

export class McpHubStore {
  readonly configPath: string;
  private cached: { mtimeMs: number; config: McpHubConfig } | null = null;
  private writeChain: Promise<unknown> = Promise.resolve();

  constructor(configPath: string = resolveConfigPath()) {
    this.configPath = configPath;
  }

  async read(): Promise<McpHubConfig> {
    try {
      const stat = await fs.stat(this.configPath);
      if (this.cached && this.cached.mtimeMs === stat.mtimeMs) {
        return structuredClone(this.cached.config);
      }
      const raw = await fs.readFile(this.configPath, "utf8");
      const json: unknown = JSON.parse(raw);
      const parsed = McpHubConfigSchema.safeParse(json);
      if (!parsed.success) {
        console.error(
          "[mcp-hub] Invalid config.json schema, falling back to default:",
          parsed.error.issues[0]?.message ?? "unknown",
        );
        return createDefaultConfig();
      }
      this.cached = { mtimeMs: stat.mtimeMs, config: parsed.data };
      return structuredClone(parsed.data);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") {
        return createDefaultConfig();
      }
      console.error("[mcp-hub] Failed reading config.json:", String(error));
      return createDefaultConfig();
    }
  }

  private async persist(config: McpHubConfig): Promise<McpHubConfig> {
    const validated = McpHubConfigSchema.parse(config);
    const dir = path.dirname(this.configPath);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const tmpPath = `${this.configPath}.${process.pid}.${Date.now()}.tmp`;
    const serialized = `${JSON.stringify(validated, null, 2)}\n`;
    await fs.writeFile(tmpPath, serialized, { encoding: "utf8", mode: 0o600 });
    await fs.rename(tmpPath, this.configPath);
    try {
      await fs.chmod(this.configPath, 0o600);
    } catch {
      // Ignore chmod failures on filesystems that don't support POSIX modes.
    }
    const stat = await fs.stat(this.configPath);
    this.cached = { mtimeMs: stat.mtimeMs, config: validated };
    return structuredClone(validated);
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(task, task);
    this.writeChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async upsertServer(
    draft: McpServerDraft,
    previousName?: string,
  ): Promise<{ server: McpServerEntry; config: McpHubConfig }> {
    const validatedDraft = McpServerDraftSchema.parse(draft);
    return this.enqueue(async () => {
      const current = await this.read();
      const now = new Date().toISOString();
      const lookupName = previousName?.trim() || validatedDraft.name;
      const existingIndex = current.servers.findIndex((s) => s.name === lookupName);

      // Guard against renaming onto another existing server name.
      if (previousName && previousName !== validatedDraft.name) {
        const collision = current.servers.some((s) => s.name === validatedDraft.name);
        if (collision) {
          throw new Error(`已存在名为 "${validatedDraft.name}" 的 MCP 服务`);
        }
      }

      const existing = existingIndex >= 0 ? current.servers[existingIndex] : null;
      const entry: McpServerEntry = {
        ...validatedDraft,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      const servers = [...current.servers];
      if (existingIndex >= 0) {
        servers[existingIndex] = entry;
      } else {
        servers.push(entry);
      }

      const saved = await this.persist({ ...current, servers });
      return { server: entry, config: saved };
    });
  }

  async deleteServer(name: string): Promise<{ deleted: boolean; config: McpHubConfig }> {
    return this.enqueue(async () => {
      const current = await this.read();
      const nextServers = current.servers.filter((s) => s.name !== name);
      if (nextServers.length === current.servers.length) {
        return { deleted: false, config: current };
      }
      const saved = await this.persist({ ...current, servers: nextServers });
      return { deleted: true, config: saved };
    });
  }

  async toggleServer(name: string, enabled: boolean): Promise<McpHubConfig> {
    return this.enqueue(async () => {
      const current = await this.read();
      const idx = current.servers.findIndex((s) => s.name === name);
      if (idx < 0) {
        throw new Error(`未找到名为 "${name}" 的 MCP 服务`);
      }
      const servers = [...current.servers];
      servers[idx] = {
        ...servers[idx],
        enabled,
        updatedAt: new Date().toISOString(),
      };
      return this.persist({ ...current, servers });
    });
  }

  async updateOptions(patch: Partial<McpHubOptions>): Promise<McpHubConfig> {
    return this.enqueue(async () => {
      const current = await this.read();
      const options = McpHubOptionsSchema.parse({ ...current.options, ...patch });
      return this.persist({ ...current, options });
    });
  }

  async mergeServers(
    drafts: McpServerDraft[],
    overwrite: boolean,
  ): Promise<{ imported: string[]; skipped: string[]; errors: string[]; config: McpHubConfig }> {
    return this.enqueue(async () => {
      const current = await this.read();
      const servers = [...current.servers];
      const imported: string[] = [];
      const skipped: string[] = [];
      const errors: string[] = [];
      const now = new Date().toISOString();

      for (const draft of drafts) {
        const parsed = McpServerDraftSchema.safeParse(draft);
        if (!parsed.success) {
          errors.push(`${draft.name || "(未命名)"}: ${parsed.error.issues[0]?.message ?? "校验失败"}`);
          continue;
        }
        const clean = parsed.data;
        const idx = servers.findIndex((s) => s.name === clean.name);
        if (idx >= 0) {
          if (!overwrite) {
            skipped.push(clean.name);
            continue;
          }
          servers[idx] = {
            ...clean,
            createdAt: servers[idx].createdAt || now,
            updatedAt: now,
          };
          imported.push(clean.name);
        } else {
          servers.push({
            ...clean,
            createdAt: now,
            updatedAt: now,
          });
          imported.push(clean.name);
        }
      }

      const saved = imported.length > 0 ? await this.persist({ ...current, servers }) : current;
      return { imported, skipped, errors, config: saved };
    });
  }
}

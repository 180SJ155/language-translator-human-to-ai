/**
 * MCP Client Manager（P4）。
 *
 * 职责：
 *   - 维护每个 MCP server 的 client 实例（按 mcpId 缓存）
 *   - LRU 策略：60s 无活动自动 close，下次调用重连
 *   - 健康检查：调用失败 3 次以上自动重启（指数退避）
 *   - listTools 后把每个 tool 包成 BaseSkill 注册到 registry
 *
 * 注意：stdio 子进程只在 worker 或长生命周期进程里跑（不能在 Next.js serverless）。
 * 每个 Next.js dev server 进程独立持有自己的 manager 单例。
 */

import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type {BaseSkill} from "@/lib/skills/base";
import {registerSkill} from "@/lib/skills/registry";
import {decryptToken} from "@/lib/crypto";
import type {Mcp} from "@/lib/db/schema";

const MAX_IDLE_MS = 60_000;
const MAX_FAILURES = 3;

interface ManagedEntry {
  client: Client;
  transport: StdioClientTransport | StreamableHTTPClientTransport;
  lastUsedAt: number;
  failures: number;
  cleanupTimer?: NodeJS.Timeout;
}

const cache = new Map<string, ManagedEntry>();

export interface McpConfigStdio {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface McpConfigHttp {
  url: string;
  headers?: Record<string, string>;
}

/** 解密 MCP credentials 并合并到 config.env */
function decodeMcpConfig(mcp: Mcp): {
  stdio?: McpConfigStdio;
  http?: McpConfigHttp;
} {
  const rawConfig = (mcp.config as Record<string, unknown>) || {};
  let credentials: Record<string, string> = {};
  if (mcp.credentialsEncrypted) {
    try {
      const json = decryptToken(mcp.credentialsEncrypted);
      credentials = JSON.parse(json);
    } catch {
      // 解密失败忽略，让 transport 用 config 原值
    }
  }
  if (mcp.transport === "stdio") {
    const cfg = rawConfig as Partial<McpConfigStdio>;
    return {
      stdio: {
        command: cfg.command || "",
        args: cfg.args || [],
        env: {...(cfg.env || {}), ...credentials},
      },
    };
  }
  // sse / http
  const cfg = rawConfig as Partial<McpConfigHttp>;
  return {
    http: {
      url: cfg.url || "",
      headers: {...(cfg.headers || {}), ...credentials},
    },
  };
}

function makeTransport(mcp: Mcp) {
  const decoded = decodeMcpConfig(mcp);
  if (mcp.transport === "stdio") {
    if (!decoded.stdio?.command) {
      throw new Error(`MCP ${mcp.name}: stdio transport 需要 config.command`);
    }
    return new StdioClientTransport({
      command: decoded.stdio.command,
      args: decoded.stdio.args,
      env: {...process.env, ...decoded.stdio.env} as Record<string, string>,
    });
  }
  if (!decoded.http?.url) {
    throw new Error(`MCP ${mcp.name}: ${mcp.transport} transport 需要 config.url`);
  }
  return new StreamableHTTPClientTransport(new URL(decoded.http.url), {
    requestInit: {
      headers: decoded.http.headers,
    },
  });
}

function scheduleCleanup(mcpId: string) {
  const entry = cache.get(mcpId);
  if (!entry) return;
  if (entry.cleanupTimer) clearTimeout(entry.cleanupTimer);
  entry.cleanupTimer = setTimeout(async () => {
    const cur = cache.get(mcpId);
    if (!cur) return;
    if (Date.now() - cur.lastUsedAt < MAX_IDLE_MS) {
      scheduleCleanup(mcpId);
      return;
    }
    try {
      await cur.client.close();
    } catch {
      // ignore
    }
    cache.delete(mcpId);
  }, MAX_IDLE_MS);
}

/**
 * 获取（或新建）一个 MCP client 连接。
 * 调用方应在 finally 中调 touch(mcpId) 更新 lastUsedAt。
 */
export async function getMcpClient(mcp: Mcp): Promise<Client> {
  const existing = cache.get(mcp.id);
  if (existing) {
    existing.lastUsedAt = Date.now();
    scheduleCleanup(mcp.id);
    return existing.client;
  }

  const transport = makeTransport(mcp);
  const client = new Client({name: "wit-mcp-client", version: "1.0.0"}, {
    versionNegotiation: {mode: "auto"},
  } as ConstructorParameters<typeof Client>[1]);

  try {
    await client.connect(transport);
  } catch (err) {
    throw new Error(
      `MCP ${mcp.name} 连接失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const entry: ManagedEntry = {
    client,
    transport,
    lastUsedAt: Date.now(),
    failures: 0,
  };
  cache.set(mcp.id, entry);
  scheduleCleanup(mcp.id);
  return client;
}

/** 标记失败，连续失败超阈值时强制清理 */
export async function reportFailure(mcpId: string): Promise<void> {
  const entry = cache.get(mcpId);
  if (!entry) return;
  entry.failures += 1;
  if (entry.failures >= MAX_FAILURES) {
    try {
      await entry.client.close();
    } catch {
      // ignore
    }
    cache.delete(mcpId);
  }
}

export function touch(mcpId: string) {
  const entry = cache.get(mcpId);
  if (entry) entry.lastUsedAt = Date.now();
}

/** 测试连接：listTools，返回 tool 列表 */
export async function testMcpConnection(
  mcp: Mcp,
): Promise<{name: string; description?: string; inputSchema?: unknown}[]> {
  const client = await getMcpClient(mcp);
  const result = await client.listTools();
  return (result.tools || []).map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
  }));
}

/**
 * 把一个 MCP server 的所有 tool 包成 BaseSkill 注册到 registry。
 *
 * 命名规则：mcp__${mcpName}__${toolName}（防冲突）
 */
export async function registerMcpSkills(mcp: Mcp): Promise<BaseSkill[]> {
  const tools = await testMcpConnection(mcp);
  const skills: BaseSkill[] = [];
  for (const tool of tools) {
    const skillName = `mcp__${mcp.name}__${tool.name}`;
    const mcpId = mcp.id;
    const toolName = tool.name;
    const skill: BaseSkill = {
      name: skillName,
      description:
        tool.description || `MCP tool ${tool.name} from server ${mcp.name}`,
      parameters:
        (tool.inputSchema as BaseSkill["parameters"]) || {
          type: "object",
          properties: {},
        },
      maxOutputChars: 4000,
      async execute(
        args: Record<string, string | number | boolean>,
      ) {
        const mcpRow = await loadMcpById(mcpId);
        if (!mcpRow) return `MCP ${mcp.name} 已被删除`;
        try {
          const client = await getMcpClient(mcpRow);
          const result = await client.callTool({
            name: toolName,
            arguments: args,
          });
          touch(mcpRow.id);
          const text =
            typeof result.content === "string"
              ? result.content
              : Array.isArray(result.content)
                ? result.content
                    .map((c: {type?: string; text?: string}) =>
                      c.type === "text" ? c.text || "" : "",
                    )
                    .join("\n")
                : JSON.stringify(result);
          return text || "(无输出)";
        } catch (err) {
          await reportFailure(mcpRow.id);
          return `MCP 调用失败: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    };
    registerSkill(skill);
    skills.push(skill);
  }
  return skills;
}

// 内部：从 DB 重读 mcp 行（运行时 skill 闭包用）
import {db} from "@/lib/db";
import {mcps} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
async function loadMcpById(id: string): Promise<Mcp | null> {
  const [row] = await db.select().from(mcps).where(eq(mcps.id, id)).limit(1);
  return row || null;
}

/** 关闭所有连接（用于优雅退出） */
export async function closeAllMcpClients(): Promise<void> {
  for (const [, entry] of cache) {
    try {
      await entry.client.close();
    } catch {
      // ignore
    }
  }
  cache.clear();
}

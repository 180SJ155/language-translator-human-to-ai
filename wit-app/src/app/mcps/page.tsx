"use client";

import {useEffect, useState, useCallback} from "react";
import {
  Plug,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Terminal,
  Globe,
} from "lucide-react";

interface McpRow {
  id: string;
  name: string;
  description: string | null;
  transport: "stdio" | "sse" | "http";
  config: Record<string, unknown>;
  isEnabled: boolean;
  hasCredentials: boolean;
  creatorId: string | null;
  updatedAt: string;
}

interface ToolInfo {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export default function McpsPage() {
  const [list, setList] = useState<McpRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    mcpId: string;
    ok: boolean;
    tools?: ToolInfo[];
    error?: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/mcps");
      if (res.ok) setList(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function test(mcp: McpRow) {
    setTesting(mcp.id);
    setTestResult(null);
    try {
      const res = await fetch(`/api/mcps/${mcp.id}/test?action=register`, {
        method: "POST",
      });
      const data = await res.json();
      setTestResult({mcpId: mcp.id, ...data});
    } finally {
      setTesting(null);
    }
  }

  async function remove(mcp: McpRow) {
    if (!confirm(`删除 MCP "${mcp.name}"？项目挂载会一并解除。`)) return;
    await fetch(`/api/mcps/${mcp.id}`, {method: "DELETE"});
    setList((prev) => prev.filter((m) => m.id !== mcp.id));
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-6">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-[20px] font-semibold text-slate-800">
            <Plug className="h-5 w-5 text-violet-600" />
            MCP 连接
          </h1>
          <p className="mt-1 text-[12px] text-slate-500">
            把外部 MCP server 桥接为可调用的 skill。stdio 跑本地子进程，SSE/HTTP 走远程。
          </p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          新建连接
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-white px-4 py-12 text-center text-[13px] text-slate-400">
          还没有 MCP 连接。常见的有 <code>npx -y @modelcontextprotocol/server-filesystem /tmp</code>
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((m) => (
            <McpCard
              key={m.id}
              mcp={m}
              testing={testing === m.id}
              testResult={testResult?.mcpId === m.id ? testResult : null}
              onTest={() => test(m)}
              onDelete={() => remove(m)}
            />
          ))}
        </div>
      )}

      {showCreate && (
        <CreateMcpDialog
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function McpCard({
  mcp,
  testing,
  testResult,
  onTest,
  onDelete,
}: {
  mcp: McpRow;
  testing: boolean;
  testResult: {ok: boolean; tools?: ToolInfo[]; error?: string} | null;
  onTest: () => void;
  onDelete: () => void;
}) {
  const Icon = mcp.transport === "stdio" ? Terminal : Globe;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-700">
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[14px] font-semibold text-slate-800">
                {mcp.name}
              </span>
              <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500">
                {mcp.transport}
              </span>
              {mcp.hasCredentials && (
                <span className="rounded bg-emerald-50 px-1 py-0.5 text-[10px] text-emerald-700">
                  已配置凭证
                </span>
              )}
            </div>
            {mcp.description && (
              <div className="mt-0.5 text-[12px] text-slate-500">
                {mcp.description}
              </div>
            )}
            <pre className="mt-2 overflow-x-auto rounded bg-slate-50 p-2 text-[11px] text-slate-600">
              {JSON.stringify(mcp.config, null, 2)}
            </pre>
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <button
            onClick={onTest}
            disabled={testing}
            className="flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2 text-[11px] hover:bg-slate-50 disabled:opacity-50"
          >
            {testing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Plug className="h-3 w-3" />
            )}
            测试连接
          </button>
          <button
            onClick={onDelete}
            disabled={!mcp.creatorId}
            className="flex h-7 w-7 items-center justify-center rounded text-rose-500 hover:bg-rose-50 disabled:opacity-30"
            title={mcp.creatorId ? "删除" : "非自建，不能删"}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {testResult && (
        <div
          className={`mt-3 rounded-lg border px-3 py-2 text-[12px] ${
            testResult.ok
              ? "border-emerald-200 bg-emerald-50/50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {testResult.ok ? (
            <div>
              <div className="flex items-center gap-1 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" />
                连接成功，发现 {testResult.tools?.length || 0} 个工具
              </div>
              {testResult.tools && testResult.tools.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 text-[11px]">
                  {testResult.tools.map((t) => (
                    <li key={t.name} className="font-mono">
                      <span className="font-semibold">{t.name}</span>
                      {t.description && (
                        <span className="ml-1 text-slate-500">
                          — {t.description.slice(0, 100)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5" />
              <span>{testResult.error}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CreateMcpDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [transport, setTransport] = useState<"stdio" | "sse" | "http">("stdio");
  const [command, setCommand] = useState("npx");
  const [args, setArgs] = useState("-y @modelcontextprotocol/server-filesystem /tmp");
  const [url, setUrl] = useState("");
  const [headers, setHeaders] = useState("");
  const [credentialKeys, setCredentialKeys] = useState("");
  const [credentialValues, setCredentialValues] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const config: Record<string, unknown> = {};
      const credentials: Record<string, string> = {};
      if (transport === "stdio") {
        config.command = command.trim();
        config.args = args.trim().split(/\s+/).filter(Boolean);
      } else {
        config.url = url.trim();
        if (headers.trim()) {
          try {
            config.headers = JSON.parse(headers);
          } catch {
            throw new Error("headers 必须是合法 JSON 对象");
          }
        }
      }

      if (credentialKeys.trim() && credentialValues.trim()) {
        const keys = credentialKeys.split(",").map((k) => k.trim()).filter(Boolean);
        const values = credentialValues.split("\n").map((v) => v.trim()).filter(Boolean);
        if (keys.length !== values.length) {
          throw new Error("credentials 键值数量不匹配");
        }
        keys.forEach((k, i) => {
          credentials[k] = values[i];
        });
      }

      const res = await fetch("/api/mcps", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          transport,
          config,
          credentials: Object.keys(credentials).length > 0 ? credentials : undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `创建失败 ${res.status}`);
      }
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30">
      <div className="w-full max-w-2xl rounded-xl bg-white p-5 shadow-xl">
        <h3 className="mb-3 flex items-center gap-1.5 text-[14px] font-semibold text-slate-800">
          <Plug className="h-4 w-4 text-violet-600" />
          新建 MCP 连接
        </h3>
        {error && (
          <div className="mb-2 rounded bg-rose-50 px-2 py-1 text-[12px] text-rose-700">
            {error}
          </div>
        )}
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">名称</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="filesystem-server"
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] font-mono outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-500">描述</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-slate-500">Transport</label>
            <div className="flex gap-2">
              {(["stdio", "sse", "http"] as const).map((t) => (
                <label
                  key={t}
                  className={`flex cursor-pointer items-center gap-1 rounded-lg border px-3 py-1.5 text-[12px] ${
                    transport === t
                      ? "border-blue-600 bg-blue-50 text-blue-700"
                      : "border-slate-200 text-slate-600"
                  }`}
                >
                  <input
                    type="radio"
                    name="transport"
                    checked={transport === t}
                    onChange={() => setTransport(t)}
                    className="hidden"
                  />
                  {t}
                </label>
              ))}
            </div>
          </div>

          {transport === "stdio" ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">command</label>
                <input
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] font-mono outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">args（空格分隔）</label>
                <input
                  value={args}
                  onChange={(e) => setArgs(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] font-mono outline-none focus:border-blue-600"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">URL</label>
                <input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://example.com/mcp"
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] font-mono outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">Headers (JSON, 可选)</label>
                <input
                  value={headers}
                  onChange={(e) => setHeaders(e.target.value)}
                  placeholder='{"Authorization": "Bearer ..."}'
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] font-mono outline-none focus:border-blue-600"
                />
              </div>
            </div>
          )}

          <details className="rounded-lg border border-slate-200 p-2">
            <summary className="cursor-pointer text-[12px] font-medium text-slate-700">
              加密凭证（可选，AES-256-GCM）
            </summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">
                  Keys（逗号分隔）
                </label>
                <input
                  value={credentialKeys}
                  onChange={(e) => setCredentialKeys(e.target.value)}
                  placeholder="API_KEY, ANOTHER"
                  className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-[12px] font-mono outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-500">
                  Values（每行一个）
                </label>
                <textarea
                  value={credentialValues}
                  onChange={(e) => setCredentialValues(e.target.value)}
                  className="h-16 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-[12px] font-mono outline-none focus:border-blue-600"
                />
              </div>
            </div>
          </details>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-[13px] text-slate-600 hover:bg-slate-100"
          >
            取消
          </button>
          <button
            onClick={submit}
            disabled={saving || !name.trim()}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {saving ? "创建中..." : "创建"}
          </button>
        </div>
      </div>
    </div>
  );
}

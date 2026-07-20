"use client";

import {useEffect, useState, useCallback} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bot,
  Plus,
  Trash2,
  Copy,
  Sparkles,
  Search,
  Loader2,
} from "lucide-react";

interface Agent {
  id: string;
  name: string;
  description: string | null;
  kind: "builtin" | "custom";
  systemPrompt: string;
  modelProvider: string;
  modelName: string | null;
  temperature: number | null;
  skillIds: string[] | null;
  maxToolRounds: number | null;
  isBuiltin: boolean;
  creatorId: string | null;
  updatedAt: string;
}

export default function AgentsPage() {
  const router = useRouter();
  const [list, setList] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/agents");
      if (res.ok) setList(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function createBlank() {
    const res = await fetch("/api/agents", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        name: `我的 Agent ${new Date().toLocaleString("zh-CN")}`,
        systemPrompt: "你是一个乐于助人的 AI 助手。",
        skillIds: [],
      }),
    });
    if (res.ok) {
      const created = await res.json();
      router.push(`/agents/${created.id}`);
    }
  }

  async function duplicate(agent: Agent) {
    const res = await fetch(`/api/agents/${agent.id}/duplicate`, {
      method: "POST",
    });
    if (res.ok) {
      const created = await res.json();
      router.push(`/agents/${created.id}`);
    }
  }

  async function remove(agent: Agent) {
    if (!confirm(`删除 Agent 「${agent.name}」？关联会话将自动解挂。`)) return;
    await fetch(`/api/agents/${agent.id}`, {method: "DELETE"});
    setList((prev) => prev.filter((a) => a.id !== agent.id));
  }

  const filtered = list.filter((a) => {
    if (!keyword.trim()) return true;
    const k = keyword.toLowerCase();
    return (
      a.name.toLowerCase().includes(k) ||
      (a.description || "").toLowerCase().includes(k)
    );
  });

  const builtinList = filtered.filter((a) => a.isBuiltin);
  const customList = filtered.filter((a) => !a.isBuiltin);

  return (
    <div className="mx-auto max-w-6xl px-6 py-6">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-[20px] font-semibold text-slate-800">
            <Bot className="h-5 w-5 text-violet-600" />
            Agent 管理
          </h1>
          <p className="mt-1 text-[12px] text-slate-500">
            把 system prompt + 偏好模型 + 激活 skills 打包成可命名的 Agent，在聊天顶部一键切换。
          </p>
        </div>
        <button
          onClick={createBlank}
          className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          新建 Agent
        </button>
      </div>

      <div className="mb-4 flex items-center gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="搜索 Agent 名称或描述"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            className="w-full rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-[13px] outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : (
        <div className="space-y-6">
          {builtinList.length > 0 && (
            <section>
              <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
                <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                内置 Agent
                <span className="text-[11px] text-slate-400">
                  （基础模板，可基于此复制后自定义）
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {builtinList.map((a) => (
                  <AgentCard
                    key={a.id}
                    agent={a}
                    onDuplicate={() => duplicate(a)}
                  />
                ))}
              </div>
            </section>
          )}

          <section>
            <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
              我的 Agent
              <span className="text-[11px] text-slate-400">
                （共 {customList.length} 个）
              </span>
            </div>
            {customList.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-400">
                还没有自建 Agent，点击右上角「新建 Agent」开始
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {customList.map((a) => (
                  <AgentCard
                    key={a.id}
                    agent={a}
                    onDuplicate={() => duplicate(a)}
                    onDelete={() => remove(a)}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function AgentCard({
  agent,
  onDuplicate,
  onDelete,
}: {
  agent: Agent;
  onDuplicate: () => void;
  onDelete?: () => void;
}) {
  return (
    <div className="group flex flex-col rounded-xl border border-slate-200 bg-white p-4 transition-shadow hover:shadow-md">
      <Link href={`/agents/${agent.id}`} className="flex-1">
        <div className="flex items-start gap-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-700">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[14px] font-semibold text-slate-800">
                {agent.name}
              </span>
              {agent.isBuiltin && (
                <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500">
                  内置
                </span>
              )}
            </div>
            <div className="mt-0.5 line-clamp-2 text-[12px] text-slate-500">
              {agent.description || "(无描述)"}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
          <span className="rounded bg-slate-50 px-1.5 py-0.5">
            {agent.modelProvider}
          </span>
          {agent.modelName && (
            <span className="rounded bg-slate-50 px-1.5 py-0.5">
              {agent.modelName}
            </span>
          )}
          <span className="rounded bg-slate-50 px-1.5 py-0.5">
            T={agent.temperature ?? 0.5}
          </span>
          <span className="rounded bg-slate-50 px-1.5 py-0.5">
            {(agent.skillIds || []).length} skill
          </span>
        </div>
      </Link>

      <div className="mt-3 flex justify-end gap-1 border-t border-slate-100 pt-2 opacity-0 transition-opacity group-hover:opacity-100">
        <button
          onClick={onDuplicate}
          className="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-slate-500 hover:bg-slate-100"
          title="复制一份"
        >
          <Copy className="h-3 w-3" />
          复制
        </button>
        {onDelete && (
          <button
            onClick={onDelete}
            className="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-rose-500 hover:bg-rose-50"
            title="删除"
          >
            <Trash2 className="h-3 w-3" />
            删除
          </button>
        )}
      </div>
    </div>
  );
}

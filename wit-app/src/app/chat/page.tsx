"use client";

import {useEffect, useState, useCallback} from "react";
import {useRouter, useSearchParams} from "next/navigation";
import {Plus, MessageCircle, Trash2, Search, Globe, FolderOpen} from "lucide-react";

interface SessionListItem {
  id: string;
  title: string;
  projectId: string | null;
  requirementId: string | null;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ProjectLite {
  id: string;
  name: string;
}

function formatTime(s: string | null) {
  if (!s) return "";
  const d = new Date(s);
  const now = new Date();
  const diff = (now.getTime() - d.getTime()) / 1000;
  if (diff < 60) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`;
  return d.toLocaleDateString("zh-CN");
}

function groupSessions(list: SessionListItem[]) {
  const now = new Date();
  const today: SessionListItem[] = [];
  const yesterday: SessionListItem[] = [];
  const week: SessionListItem[] = [];
  const older: SessionListItem[] = [];

  for (const s of list) {
    const ref = s.lastMessageAt ? new Date(s.lastMessageAt) : new Date(s.updatedAt);
    const diffDays = (now.getTime() - ref.getTime()) / 86400000;
    if (diffDays < 1 && ref.getDate() === now.getDate()) today.push(s);
    else if (diffDays < 2) yesterday.push(s);
    else if (diffDays < 7) week.push(s);
    else older.push(s);
  }

  return [
    {label: "今天", items: today},
    {label: "昨天", items: yesterday},
    {label: "7 天内", items: week},
    {label: "更早", items: older},
  ].filter((g) => g.items.length > 0);
}

export default function ChatListPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialProjectId = searchParams.get("projectId") || "";

  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [projects, setProjects] = useState<ProjectLite[]>([]);
  const [filterProject, setFilterProject] = useState<string>(initialProjectId || "all");
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetch("/api/projects?lite=1");
      if (res.ok) setProjects(await res.json());
    } catch {
      // ignore
    }
  }, []);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (filterProject === "null") qs.set("projectId", "null");
    else if (filterProject !== "all") qs.set("projectId", filterProject);
    qs.set("limit", "100");
    try {
      const res = await fetch(`/api/chat/sessions?${qs}`);
      if (res.ok) setSessions(await res.json());
    } finally {
      setLoading(false);
    }
  }, [filterProject]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadSessions();
  }, [loadSessions]);

  async function createSession() {
    setCreating(true);
    try {
      const res = await fetch("/api/chat/sessions", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          title: "新对话",
          projectId: filterProject !== "all" && filterProject !== "null" ? filterProject : null,
        }),
      });
      if (!res.ok) throw new Error("create failed");
      const created = await res.json();
      router.push(`/chat/${created.id}`);
    } finally {
      setCreating(false);
    }
  }

  async function deleteSession(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!confirm("删除这个对话？历史消息将一并清除。")) return;
    await fetch(`/api/chat/sessions/${id}`, {method: "DELETE"});
    setSessions((prev) => prev.filter((s) => s.id !== id));
  }

  const filtered = sessions.filter((s) =>
    !keyword.trim() ? true : s.title.toLowerCase().includes(keyword.toLowerCase()),
  );

  const grouped = groupSessions(filtered);
  const activeProject = projects.find((p) => p.id === filterProject);

  return (
    <div className="mx-auto flex h-[calc(100vh-3.5rem)] max-w-7xl gap-4 p-4">
      {/* Left: session list */}
      <aside className="flex w-80 flex-col rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-800">对话</span>
            <button
              onClick={createSession}
              disabled={creating}
              className="flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Plus className="h-3 w-3" />
              新建对话
            </button>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
            <Search className="h-3 w-3 text-slate-400" />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              className="w-full bg-transparent text-[12px] outline-none"
              placeholder="搜索标题..."
            />
          </div>
          <select
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[12px] outline-none"
          >
            <option value="all">全部对话</option>
            <option value="null">🌐 全局对话</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                📁 {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {loading ? (
            <div className="p-8 text-center text-[12px] text-slate-400">加载中...</div>
          ) : grouped.length === 0 ? (
            <div className="px-4 py-12 text-center text-[12px] text-slate-400">
              <MessageCircle className="mx-auto mb-2 h-8 w-8 opacity-40" />
              还没有对话
              <div className="mt-1">点击右上角「新建对话」开始</div>
            </div>
          ) : (
            grouped.map((g) => (
              <div key={g.label} className="mb-3">
                <div className="px-2 py-1 text-[11px] text-slate-400">{g.label}</div>
                {g.items.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => router.push(`/chat/${s.id}`)}
                    className="group flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-slate-50"
                  >
                    <MessageCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-slate-700">
                        {s.title}
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        {formatTime(s.lastMessageAt)}
                      </div>
                    </div>
                    <span
                      onClick={(e) => deleteSession(s.id, e)}
                      className="invisible flex h-5 w-5 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 group-hover:visible"
                    >
                      <Trash2 className="h-3 w-3" />
                    </span>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Right: empty placeholder */}
      <section className="flex flex-1 flex-col items-center justify-center rounded-xl border border-slate-200 bg-white">
        <div className="max-w-md text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-linear-to-br from-blue-100 to-violet-100">
            <MessageCircle className="h-8 w-8 text-blue-600" />
          </div>
          <h2 className="text-lg font-semibold text-slate-800">开始一个新的对话</h2>
          <p className="mt-2 text-[13px] leading-relaxed text-slate-500">
            通用 AI 助手可以基于你绑定的项目基因（技术栈、代码、知识库）回答问题。
            <br />
            选择项目 → 新建对话，或直接发起一个全局对话。
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <button
              onClick={createSession}
              disabled={creating}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {creating ? "创建中..." : "新建对话"}
            </button>
          </div>
          {activeProject ? (
            <div className="mt-4 inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] text-blue-700">
              <FolderOpen className="h-3 w-3" />
              当前筛选：{activeProject.name}
            </div>
          ) : filterProject === "null" ? (
            <div className="mt-4 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] text-emerald-700">
              <Globe className="h-3 w-3" />
              当前筛选：全局对话
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

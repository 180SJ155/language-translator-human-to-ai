"use client";

import {useState, useEffect} from "react";
import Link from "next/link";
import {Search, ChevronLeft, ChevronRight, Trash2} from "lucide-react";
import {Button} from "@/components/ui/button";

interface Requirement {
  id: string;
  projectId: string;
  title: string;
  status: string;
  createdAt: string;
  hasKanban: boolean;
}

interface Project {
  id: string;
  name: string;
}

const statusConfig: Record<string, {label: string; className: string}> = {
  draft: {label: "草稿", className: "bg-slate-100 text-slate-600"},
  analyzing: {label: "分析中", className: "bg-blue-50 text-blue-700"},
  clarifying: {label: "待澄清", className: "bg-amber-50 text-amber-700"},
  confirmed: {label: "已确认", className: "bg-emerald-50 text-emerald-700"},
  compiled: {label: "已编译", className: "bg-violet-50 text-violet-700"},
};

export default function RequirementsPage() {
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [filterProjectId, setFilterProjectId] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [search, setSearch] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    id: string;
    title: string;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/requirements").then((r) => r.json()),
      fetch("/api/projects").then((r) => r.json()),
    ]).then(([reqs, projs]) => {
      setRequirements(reqs);
      setProjects(projs);
    });
  }, []);

  const projectMap = Object.fromEntries(projects.map((p) => [p.id, p.name]));

  async function handleDelete(id: string, title: string) {
    setDeletingId(id);
    await fetch(`/api/requirements/${id}`, {method: "DELETE"});
    setRequirements((prev) => prev.filter((r) => r.id !== id));
    setDeletingId(null);
    setConfirmDelete(null);
  }

  const filtered = requirements.filter((r) => {
    if (filterProjectId && r.projectId !== filterProjectId) return false;
    if (filterStatus && r.status !== filterStatus) return false;
    if (search && !r.title.toLowerCase().includes(search.toLowerCase()))
      return false;
    return true;
  });

  return (
    <div className="flex flex-col h-[calc(100vh-90px)] overflow-hidden">
      <div className="mb-6 shrink-0">
        <h1 className="text-xl font-bold">需求管理</h1>
        <p className="mt-1 text-sm text-slate-500">
          录入原始需求素材，关联项目，启动 AI 分析
        </p>
      </div>

      <div className="flex flex-col flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {/* Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-slate-100 px-4 py-3">
          <select
            className="min-w-45 rounded-lg border border-slate-200 bg-white px-3 py-1.75 text-[13px] font-medium outline-none focus:border-blue-600"
            value={filterProjectId}
            onChange={(e) => setFilterProjectId(e.target.value)}
          >
            <option value="">全部项目</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              className="w-40 border-none bg-transparent text-[13px] outline-none placeholder:text-slate-400"
              placeholder="搜索需求名称..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.75 text-[13px] text-slate-500 outline-none focus:border-blue-600"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
          >
            <option value="">全部状态</option>
            <option value="draft">草稿</option>
            <option value="analyzing">分析中</option>
            <option value="clarifying">待澄清</option>
            <option value="confirmed">已确认</option>
            <option value="compiled">已编译</option>
          </select>

          <div className="flex-1" />

          <Link href="/requirements/new">
            <Button size="sm">+ 新建需求</Button>
          </Link>
        </div>

        {/* Table header */}
        <div className="grid shrink-0 grid-cols-[1fr_100px_120px_120px_300px] gap-4 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-500">
          <span>需求标题</span>
          <span className="text-center">状态</span>
          <span>关联项目</span>
          <span>创建时间</span>
          <span>操作</span>
        </div>

        {/* Table rows */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden">
        {filtered.length === 0 ? (
          <div className="px-4 py-12 text-center text-sm text-slate-400">
            暂无需求
          </div>
        ) : (
          filtered.map((r) => {
            const status = statusConfig[r.status] || statusConfig.draft;
            return (
              <div
                key={r.id}
                className="grid grid-cols-[1fr_100px_120px_120px_300px] items-center gap-4 border-b border-slate-50 px-4 py-3 transition-colors hover:bg-slate-50"
              >
                <span className="truncate text-[13px] font-medium" title={r.title}>
                  <Link
                    href={`/requirements/${r.id}`}
                    className="hover:text-blue-600 hover:underline"
                  >
                    {r.title}
                  </Link>
                </span>
                <div className="flex justify-center shrink-0">
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${status.className}`}
                  >
                    {status.label}
                  </span>
                </div>
                <span className="text-xs text-slate-500">
                  {projectMap[r.projectId] || "—"}
                </span>
                <span className="text-xs text-slate-400">
                  {new Date(r.createdAt).toLocaleDateString("zh-CN", {
                    month: "2-digit",
                    day: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/requirements/${r.id}`}
                    className="whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-slate-400 hover:text-slate-800"
                  >
                    详情
                  </Link>
                  <Link
                    href={`/requirements/${r.id}/chat`}
                    className="whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-blue-400 hover:text-blue-600"
                  >
                    AI对话
                  </Link>
                  {(r.status === "confirmed" || r.status === "compiled") && (
                    <Link
                      href={`/requirements/${r.id}/output`}
                      className="whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-emerald-400 hover:text-emerald-600"
                    >
                      确认单
                    </Link>
                  )}
                  {r.hasKanban && (
                    <Link
                      href={`/tasks?requirementId=${r.id}`}
                      className="whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-violet-400 hover:text-violet-600"
                    >
                      看板
                    </Link>
                  )}
                  <button
                    className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 text-slate-400 hover:border-red-300 hover:bg-red-50 hover:text-red-500 disabled:opacity-40"
                    disabled={deletingId === r.id}
                    onClick={() => setConfirmDelete({id: r.id, title: r.title})}
                    title="删除需求"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
        </div>

        {/* Pagination stub */}
        {filtered.length > 0 && (
          <div className="flex shrink-0 items-center justify-between border-t border-slate-100 px-4 py-2.5">
            <span className="text-xs text-slate-500">
              共 <strong className="text-slate-700">{filtered.length}</strong>{" "}
              条
            </span>
            <div className="flex items-center gap-1">
              <button className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-400">
                <ChevronLeft className="h-3 w-3" />
              </button>
              <button className="flex h-8 w-8 items-center justify-center rounded-md border border-blue-600 bg-blue-600 text-xs text-white">
                1
              </button>
              <button className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-400">
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Delete confirm dialog */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="mx-4 w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="mb-2 text-base font-semibold">确认删除</h3>
            <p className="mb-5 text-[13px] text-slate-500">
              确定要删除需求「
              <span className="font-medium text-slate-700">
                {confirmDelete.title}
              </span>
              」吗？此操作不可恢复。
            </p>
            <div className="flex gap-3">
              <button
                className="flex-1 rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-50"
                onClick={() => setConfirmDelete(null)}
              >
                取消
              </button>
              <button
                className="flex-1 rounded-lg bg-red-500 px-4 py-2 text-[13px] font-medium text-white hover:bg-red-600"
                onClick={() =>
                  handleDelete(confirmDelete.id, confirmDelete.title)
                }
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

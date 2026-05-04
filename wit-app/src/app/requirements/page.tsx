"use client";

import {useState, useEffect} from "react";
import Link from "next/link";
import {Search, ChevronLeft, ChevronRight} from "lucide-react";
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

  const filtered = requirements.filter((r) => {
    if (filterProjectId && r.projectId !== filterProjectId) return false;
    if (filterStatus && r.status !== filterStatus) return false;
    if (search && !r.title.toLowerCase().includes(search.toLowerCase()))
      return false;
    return true;
  });

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold">需求管理</h1>
        <p className="mt-1 text-sm text-slate-500">
          录入原始需求素材，关联项目，启动 AI 分析
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 px-4 py-3">
          <select
            className="min-w-[180px] rounded-lg border border-slate-200 bg-white px-3 py-[7px] text-[13px] font-medium outline-none focus:border-blue-600"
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

          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-[6px]">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              className="w-40 border-none bg-transparent text-[13px] outline-none placeholder:text-slate-400"
              placeholder="搜索需求名称..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="rounded-lg border border-slate-200 bg-white px-3 py-[7px] text-[13px] text-slate-500 outline-none focus:border-blue-600"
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
        <div className="grid grid-cols-[1fr_100px_120px_120px_260px] gap-4 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-500">
          <span>需求标题</span>
          <span className="text-center">状态</span>
          <span>关联项目</span>
          <span>创建时间</span>
          <span>操作</span>
        </div>

        {/* Table rows */}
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
                className="grid grid-cols-[1fr_100px_120px_120px_260px] items-center gap-4 border-b border-slate-50 px-4 py-3 transition-colors hover:bg-slate-50"
              >
                <span className="text-[13px] font-medium">
                  <Link
                    href={`/requirements/${r.id}`}
                    className="hover:text-blue-600 hover:underline"
                  >
                    {r.title}
                  </Link>
                </span>
                <div className="flex justify-center">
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
                    → 详情
                  </Link>
                  <Link
                    href={`/requirements/${r.id}/chat`}
                    className="whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-blue-400 hover:text-blue-600"
                  >
                    → AI对话
                  </Link>
                  {(r.status === "confirmed" || r.status === "compiled") && (
                    <Link
                      href={`/requirements/${r.id}/output`}
                      className="whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-emerald-400 hover:text-emerald-600"
                    >
                      → 确认单
                    </Link>
                  )}
                  {r.hasKanban && (
                    <Link
                      href={`/tasks?requirementId=${r.id}`}
                      className="whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-violet-400 hover:text-violet-600"
                    >
                      → 看板
                    </Link>
                  )}
                </div>
              </div>
            );
          })
        )}

        {/* Pagination stub */}
        {filtered.length > 0 && (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5">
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
    </div>
  );
}

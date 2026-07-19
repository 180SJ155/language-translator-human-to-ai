"use client";

import {useState, useEffect, useMemo, Suspense} from "react";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Trash2,
  FileText,
  Clock,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {PageHeader} from "@/components/ui/page-header";
import {StatCard} from "@/components/ui/stat-card";
import {FilterBar, SearchInput, FilterSelect} from "@/components/ui/filter-bar";
import {DemoFieldTag} from "@/components/ui/demo-badge";
import {requirementPmFields, type RequirementPmFields} from "@/lib/demo/adapters";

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

const PAGE_SIZE = 10;

function RequirementsInner() {
  const searchParams = useSearchParams();
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterProjectId, setFilterProjectId] = useState(
    searchParams.get("projectId") ?? "",
  );
  const [filterStatus, setFilterStatus] = useState("");
  const [filterPriority, setFilterPriority] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    id: string;
    title: string;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/requirements").then((r) => r.json()),
      fetch("/api/projects").then((r) => r.json()),
    ])
      .then(([reqs, projs]) => {
        setRequirements(Array.isArray(reqs) ? reqs : []);
        setProjects(Array.isArray(projs) ? projs : []);
      })
      .finally(() => setLoading(false));
  }, []);

  const projectMap = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p.name])),
    [projects],
  );

  // 稳定演示字段：按创建时间倒序的全量列表分配编号，保证同一需求编号恒定
  const pmMap = useMemo(() => {
    const sorted = [...requirements].sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    const map = new Map<string, RequirementPmFields>();
    sorted.forEach((r, i) => {
      map.set(r.id, requirementPmFields(r.id, r.createdAt, i));
    });
    return map;
  }, [requirements]);

  async function handleDelete(id: string) {
    setDeletingId(id);
    await fetch(`/api/requirements/${id}`, {method: "DELETE"});
    setRequirements((prev) => prev.filter((r) => r.id !== id));
    setDeletingId(null);
    setConfirmDelete(null);
  }

  const filtered = useMemo(
    () =>
      requirements.filter((r) => {
        if (filterProjectId && r.projectId !== filterProjectId) return false;
        if (filterStatus && r.status !== filterStatus) return false;
        if (
          filterPriority &&
          pmMap.get(r.id)?.priorityValue !== filterPriority
        )
          return false;
        if (search && !r.title.toLowerCase().includes(search.toLowerCase()))
          return false;
        return true;
      }),
    [requirements, filterProjectId, filterStatus, filterPriority, search, pmMap],
  );

  const stats = useMemo(() => {
    const total = requirements.length;
    const pending = requirements.filter(
      (r) => r.status === "draft" || r.status === "analyzing",
    ).length;
    const clarifying = requirements.filter(
      (r) => r.status === "clarifying",
    ).length;
    const done = requirements.filter(
      (r) => r.status === "confirmed" || r.status === "compiled",
    ).length;
    return {total, pending, clarifying, done};
  }, [requirements]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  return (
    <div>
      <PageHeader
        title="需求管理"
        subtitle="AI 驱动的需求分析与全生命周期管理"
        actions={
          <Link href="/requirements/new">
            <Button>+ 新建需求</Button>
          </Link>
        }
      />

      {/* Stats */}
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="需求总数" value={stats.total} icon={FileText} tone="blue" />
        <StatCard label="待处理" value={stats.pending} icon={Clock} tone="amber" />
        <StatCard label="待澄清" value={stats.clarifying} icon={Loader2} tone="violet" />
        <StatCard label="已确认/编译" value={stats.done} icon={CheckCircle2} tone="emerald" />
      </div>

      {/* Filters */}
      <FilterBar className="mb-4">
        <FilterSelect
          value={filterProjectId}
          onChange={(v) => {
            setFilterProjectId(v);
            setPage(1);
          }}
          aria-label="按项目筛选"
          className="min-w-40"
        >
          <option value="">全部项目</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </FilterSelect>
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="搜索需求名称..."
        />
        <FilterSelect
          value={filterStatus}
          onChange={(v) => {
            setFilterStatus(v);
            setPage(1);
          }}
          aria-label="按状态筛选"
        >
          <option value="">全部状态</option>
          <option value="draft">草稿</option>
          <option value="analyzing">分析中</option>
          <option value="clarifying">待澄清</option>
          <option value="confirmed">已确认</option>
          <option value="compiled">已编译</option>
        </FilterSelect>
        <FilterSelect
          value={filterPriority}
          onChange={(v) => {
            setFilterPriority(v);
            setPage(1);
          }}
          aria-label="按优先级筛选"
        >
          <option value="">全部优先级</option>
          <option value="P0">🔴 高</option>
          <option value="P1">🔵 中</option>
          <option value="P2">🟢 低</option>
        </FilterSelect>
      </FilterBar>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-slate-50 text-left text-[12px] font-medium text-slate-500">
                <th className="px-4 py-2.5">
                  需求编号
                  <DemoFieldTag />
                </th>
                <th className="px-4 py-2.5">需求标题</th>
                <th className="px-4 py-2.5">
                  优先级
                  <DemoFieldTag />
                </th>
                <th className="px-4 py-2.5">关联项目</th>
                <th className="px-4 py-2.5">状态</th>
                <th className="px-4 py-2.5">
                  经办人
                  <DemoFieldTag />
                </th>
                <th className="px-4 py-2.5">
                  核定工时
                  <DemoFieldTag />
                </th>
                <th className="px-4 py-2.5">创建时间</th>
                <th className="px-4 py-2.5">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-sm text-slate-400">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                  </td>
                </tr>
              ) : paged.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-sm text-slate-400">
                    暂无需求
                  </td>
                </tr>
              ) : (
                paged.map((r) => {
                  const status = statusConfig[r.status] || statusConfig.draft;
                  const pm = pmMap.get(r.id);
                  return (
                    <tr
                      key={r.id}
                      className="border-t border-slate-50 text-[13px] hover:bg-slate-50/60"
                    >
                      <td className="whitespace-nowrap px-4 py-3 text-[12px] font-medium text-slate-500">
                        {pm?.shortCode ?? "—"}
                      </td>
                      <td className="max-w-[240px] px-4 py-3">
                        <Link
                          href={`/requirements/${r.id}`}
                          className="block truncate font-medium text-slate-700 hover:text-blue-600"
                          title={r.title}
                        >
                          {r.title}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded px-2 py-0.5 text-[11px] font-medium ${pm?.priorityCls ?? ""}`}
                        >
                          {pm?.priorityLabel ?? "—"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        {projectMap[r.projectId] || "—"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${status.className}`}
                        >
                          {status.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-500">{pm?.owner ?? "—"}</td>
                      <td className="px-4 py-3 text-slate-500">{pm?.hours ?? "—"}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-400">
                        {new Date(r.createdAt).toLocaleDateString("zh-CN", {
                          month: "2-digit",
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={`/requirements/${r.id}`}
                            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-slate-400 hover:text-slate-800"
                          >
                            详情
                          </Link>
                          <Link
                            href={`/requirements/${r.id}/chat`}
                            className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-blue-400 hover:text-blue-600"
                          >
                            AI对话
                          </Link>
                          {(r.status === "confirmed" ||
                            r.status === "compiled") && (
                            <Link
                              href={`/requirements/${r.id}/output`}
                              className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-emerald-400 hover:text-emerald-600"
                            >
                              确认单
                            </Link>
                          )}
                          {r.hasKanban && (
                            <Link
                              href={`/tasks?requirementId=${r.id}`}
                              className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:border-violet-400 hover:text-violet-600"
                            >
                              看板
                            </Link>
                          )}
                          <button
                            className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 text-slate-400 hover:border-red-300 hover:bg-red-50 hover:text-red-500 disabled:opacity-40"
                            disabled={deletingId === r.id}
                            onClick={() =>
                              setConfirmDelete({id: r.id, title: r.title})
                            }
                            title="删除需求"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination (real) */}
        {filtered.length > 0 && (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5">
            <span className="text-xs text-slate-500">
              共 <strong className="text-slate-700">{filtered.length}</strong> 条 · 第{" "}
              <strong className="text-slate-700">{safePage}</strong> /{" "}
              <strong className="text-slate-700">{totalPages}</strong> 页
            </span>
            <div className="flex items-center gap-1">
              <button
                disabled={safePage <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-400 hover:border-blue-300 hover:text-blue-600 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              {Array.from({length: totalPages}, (_, i) => i + 1)
                .filter(
                  (p) =>
                    p === 1 ||
                    p === totalPages ||
                    Math.abs(p - safePage) <= 1,
                )
                .map((p, idx, arr) => (
                  <span key={p} className="flex items-center">
                    {idx > 0 && arr[idx - 1] !== p - 1 && (
                      <span className="px-1 text-slate-300">…</span>
                    )}
                    <button
                      onClick={() => setPage(p)}
                      className={`flex h-8 w-8 items-center justify-center rounded-md border text-xs ${
                        p === safePage
                          ? "border-blue-600 bg-blue-600 text-white"
                          : "border-slate-200 text-slate-500 hover:border-blue-300 hover:text-blue-600"
                      }`}
                    >
                      {p}
                    </button>
                  </span>
                ))}
              <button
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-400 hover:border-blue-300 hover:text-blue-600 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      <p className="mt-2 text-[11px] text-slate-400">
        标注「演示」的列（需求编号、优先级、经办人、核定工时）由 typed adapter
        依据真实创建信息稳定生成，用于原型展示，非数据库真实字段。
      </p>

      {/* Delete confirm dialog */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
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
                onClick={() => handleDelete(confirmDelete.id)}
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

export default function RequirementsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-40 items-center justify-center text-sm text-slate-400">
          加载中...
        </div>
      }
    >
      <RequirementsInner />
    </Suspense>
  );
}

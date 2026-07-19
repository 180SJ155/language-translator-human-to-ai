"use client";

import {useCallback, useEffect, useMemo, useState} from "react";
import Link from "next/link";
import {
  Rocket,
  Clock,
  FileEdit,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  X,
  Info,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {PageHeader} from "@/components/ui/page-header";
import {StatCard} from "@/components/ui/stat-card";
import {FilterBar, SearchInput, FilterSelect} from "@/components/ui/filter-bar";
import {LoadingState, ErrorState, formatDateTime} from "@/components/testing/common";
import {apiGet, apiPost, errorMessage} from "@/components/testing/api";
import {
  VERSION_STATUS_META,
  VERSION_STATUS_ORDER,
  type VersionListItem,
} from "@/lib/versions/client-types";

interface ProjectOption {
  id: string;
  name: string;
}

const PAGE_SIZE = 5;

export default function VersionsPage() {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectsError, setProjectsError] = useState<string | null>(null);

  const [items, setItems] = useState<VersionListItem[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);

  const [showApply, setShowApply] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadProjects = useCallback(() => {
    apiGet<ProjectOption[]>("/api/projects")
      .then((rows) => {
        setProjects(rows.map((p) => ({id: p.id, name: p.name})));
        setProjectsError(null);
      })
      .catch((err) => setProjectsError(errorMessage(err)));
  }, []);

  const loadVersions = useCallback(() => {
    const query = projectFilter
      ? `?projectId=${encodeURIComponent(projectFilter)}`
      : "";
    apiGet<VersionListItem[]>(`/api/versions${query}`)
      .then((rows) => {
        setItems(rows);
        setListError(null);
      })
      .catch((err) => {
        setItems([]);
        setListError(errorMessage(err));
      })
      .finally(() => setListLoading(false));
  }, [projectFilter]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    loadVersions();
  }, [loadVersions]);

  const stats = useMemo(() => {
    const acc = {total: items.length, pending: 0, reviewing: 0, released: 0};
    for (const v of items) {
      if (v.status === "pending") acc.pending += 1;
      else if (v.status === "reviewing") acc.reviewing += 1;
      else if (v.status === "released") acc.released += 1;
    }
    return acc;
  }, [items]);

  const filtered = useMemo(
    () =>
      items.filter((v) => {
        if (search && !v.version.toLowerCase().includes(search.toLowerCase()))
          return false;
        if (statusFilter && v.status !== statusFilter) return false;
        return true;
      }),
    [items, search, statusFilter],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  async function handleSubmitApproval(v: VersionListItem) {
    try {
      await apiPost(`/api/versions/${v.id}/approvals`, {});
      setNotice(`已提交「${v.version}」审批，版本进入审批中。`);
      loadVersions();
    } catch (err) {
      setNotice(errorMessage(err));
    }
  }

  return (
    <div>
      <PageHeader
        title="版本管理"
        subtitle="发版计划、审批流程、版本追溯与发布管理"
        actions={
          <Button
            onClick={() => setShowApply(true)}
            disabled={projects.length === 0}
          >
            <Rocket className="mr-1.5 h-3.5 w-3.5" />
            发版申请
          </Button>
        }
      />

      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-[13px] text-blue-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{notice}</span>
          <button
            onClick={() => setNotice(null)}
            className="text-blue-400 hover:text-blue-600"
            aria-label="关闭提示"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Stats */}
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="版本总数" value={stats.total} icon={Rocket} tone="violet" />
        <StatCard label="待发版" value={stats.pending} icon={Clock} tone="amber" />
        <StatCard
          label="审批中"
          value={stats.reviewing}
          icon={FileEdit}
          tone="blue"
        />
        <StatCard
          label="已发版"
          value={stats.released}
          icon={CheckCircle2}
          tone="emerald"
        />
      </div>

      {/* Filters */}
      <FilterBar className="mb-4">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          placeholder="搜索版本号..."
        />
        <FilterSelect
          value={projectFilter}
          onChange={(value) => {
            setListLoading(true);
            setProjectFilter(value);
            setPage(1);
          }}
          aria-label="按项目筛选"
        >
          <option value="">全部项目</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          value={statusFilter}
          onChange={(value) => {
            setStatusFilter(value);
            setPage(1);
          }}
          aria-label="按状态筛选"
        >
          <option value="">全部状态</option>
          {VERSION_STATUS_ORDER.map((k) => (
            <option key={k} value={k}>
              {VERSION_STATUS_META[k].label}
            </option>
          ))}
        </FilterSelect>
      </FilterBar>

      {projectsError ? (
        <ErrorState message={projectsError} onRetry={loadProjects} />
      ) : listLoading && items.length === 0 ? (
        <LoadingState label="加载版本..." />
      ) : listError ? (
        <ErrorState message={listError} onRetry={loadVersions} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-slate-50 text-left text-[12px] font-medium text-slate-500">
                  <th className="px-4 py-2.5">版本号</th>
                  <th className="px-4 py-2.5">关联项目</th>
                  <th className="px-4 py-2.5">包含需求</th>
                  <th className="px-4 py-2.5">计划发版</th>
                  <th className="px-4 py-2.5">实际发版</th>
                  <th className="px-4 py-2.5">发版人</th>
                  <th className="px-4 py-2.5">审批状态</th>
                  <th className="px-4 py-2.5">操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-12 text-center text-sm text-slate-400"
                    >
                      无匹配版本
                    </td>
                  </tr>
                ) : (
                  pageItems.map((v) => {
                    const meta = VERSION_STATUS_META[v.status];
                    return (
                      <tr
                        key={v.id}
                        className="border-t border-slate-50 text-[13px] hover:bg-slate-50/60"
                      >
                        <td className="px-4 py-3 font-semibold text-slate-800">
                          {v.version}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {v.projectName ?? "—"}
                        </td>
                        <td className="max-w-[220px] truncate px-4 py-3 text-slate-500">
                          {v.requirementsText || `${v.requirementCount} 个需求`}
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {formatDateTime(v.plannedAt)}
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {formatDateTime(v.releasedAt)}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {v.ownerName ?? "—"}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${meta.cls}`}
                          >
                            {meta.icon} {meta.label}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <Link
                            href={`/versions/${v.id}`}
                            className="text-[12px] font-medium text-blue-600 hover:underline"
                          >
                            详情
                          </Link>
                          {(v.status === "pending" ||
                            v.status === "reviewing") && (
                            <button
                              onClick={() => handleSubmitApproval(v)}
                              className="ml-3 text-[12px] font-medium text-slate-500 hover:text-blue-600"
                            >
                              提交审批
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5">
            <span className="text-xs text-slate-500">
              共 <strong className="text-slate-700">{filtered.length}</strong> 条
            </span>
            <div className="flex items-center gap-1">
              <button
                disabled={safePage <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-400 disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="上一页"
              >
                <ChevronLeft className="h-3 w-3" />
              </button>
              {Array.from({length: totalPages}, (_, index) => index + 1).map(
                (pageNumber) => (
                  <button
                    key={pageNumber}
                    onClick={() => setPage(pageNumber)}
                    className={`flex h-8 w-8 items-center justify-center rounded-md border text-xs ${
                      pageNumber === safePage
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-200 text-slate-500 hover:border-blue-300 hover:text-blue-600"
                    }`}
                  >
                    {pageNumber}
                  </button>
                ),
              )}
              <button
                disabled={safePage >= totalPages}
                onClick={() =>
                  setPage((current) => Math.min(totalPages, current + 1))
                }
                className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-400 disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="下一页"
              >
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>
      )}

      {showApply && (
        <VersionApplyModal
          projects={projects}
          defaultProjectId={projectFilter || projects[0]?.id || ""}
          onClose={() => setShowApply(false)}
          onSubmitted={(version) => {
            setShowApply(false);
            setNotice(`发版申请「${version}」已创建。`);
            loadVersions();
          }}
        />
      )}
    </div>
  );
}

function VersionApplyModal({
  projects,
  defaultProjectId,
  onClose,
  onSubmitted,
}: {
  projects: ProjectOption[];
  defaultProjectId: string;
  onClose: () => void;
  onSubmitted: (version: string) => void;
}) {
  const [version, setVersion] = useState("");
  const [projectId, setProjectId] = useState(defaultProjectId);
  const [plannedAt, setPlannedAt] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    const trimmed = version.trim();
    if (!trimmed) {
      setError("请填写版本号");
      return;
    }
    if (!projectId) {
      setError("请选择关联项目");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiPost("/api/versions", {
        projectId,
        version: trimmed,
        plannedAt: plannedAt ? new Date(plannedAt).toISOString() : null,
        releaseNotes: notes.trim() || null,
      });
      onSubmitted(trimmed);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-lg font-semibold">发版申请</h3>
          <button
            className="rounded-md p-1 text-slate-400 hover:text-slate-600"
            onClick={onClose}
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
              版本号 <span className="text-red-500">*</span>
            </label>
            <input
              className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600"
              placeholder="如：V2.3.3"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
              关联项目 <span className="text-red-500">*</span>
            </label>
            <select
              className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
              计划发版时间
            </label>
            <input
              type="datetime-local"
              className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600"
              value={plannedAt}
              onChange={(e) => setPlannedAt(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
              Release Notes
            </label>
            <textarea
              className="min-h-20 w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600"
              placeholder="填写本次发版更新内容..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
              {error}
            </p>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            取消
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? "提交中..." : "提交申请"}
          </Button>
        </div>
      </div>
    </div>
  );
}

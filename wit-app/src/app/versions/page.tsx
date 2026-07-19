"use client";

import {useMemo, useState} from "react";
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
import {DemoBadge} from "@/components/ui/demo-badge";
import {
  DEMO_VERSIONS,
  DEMO_VERSION_STATS,
  VERSION_STATUS_META,
  type VersionStatus,
} from "@/lib/demo/versions";

const PROJECT_OPTIONS = Array.from(
  new Set(DEMO_VERSIONS.map((v) => v.projectName)),
);
const PAGE_SIZE = 5;

export default function VersionsPage() {
  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showApply, setShowApply] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const filtered = useMemo(
    () =>
      DEMO_VERSIONS.filter((v) => {
        if (search && !v.version.toLowerCase().includes(search.toLowerCase()))
          return false;
        if (projectFilter && v.projectName !== projectFilter) return false;
        if (statusFilter && v.status !== statusFilter) return false;
        return true;
      }),
    [search, projectFilter, statusFilter],
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            版本管理 <DemoBadge />
          </span>
        }
        subtitle="发版计划、审批流程、版本追溯与发布管理（演示数据）"
        actions={
          <Button onClick={() => setShowApply(true)}>
            <Rocket className="mr-1.5 h-3.5 w-3.5" />
            发版申请
          </Button>
        }
      />

      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Stats */}
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="版本总数"
          value={DEMO_VERSION_STATS.total}
          icon={Rocket}
          tone="violet"
        />
        <StatCard
          label="待发版"
          value={DEMO_VERSION_STATS.pending}
          icon={Clock}
          tone="amber"
        />
        <StatCard
          label="审批中"
          value={DEMO_VERSION_STATS.reviewing}
          icon={FileEdit}
          tone="blue"
        />
        <StatCard
          label="已发版"
          value={DEMO_VERSION_STATS.released}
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
            setProjectFilter(value);
            setPage(1);
          }}
          aria-label="按项目筛选"
        >
          <option value="">全部项目</option>
          {PROJECT_OPTIONS.map((p) => (
            <option key={p} value={p}>
              {p}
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
          {Object.entries(VERSION_STATUS_META).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </FilterSelect>
      </FilterBar>

      {/* Table */}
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
                  const meta = VERSION_STATUS_META[v.status as VersionStatus];
                  return (
                    <tr
                      key={v.id}
                      className="border-t border-slate-50 text-[13px] hover:bg-slate-50/60"
                    >
                      <td className="px-4 py-3 font-semibold text-slate-800">
                        {v.version}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {v.projectName}
                      </td>
                      <td className="max-w-[220px] truncate px-4 py-3 text-slate-500">
                        {v.requirementsText}
                      </td>
                      <td className="px-4 py-3 text-slate-500">{v.plannedAt}</td>
                      <td className="px-4 py-3 text-slate-500">
                        {v.releasedAt ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{v.owner}</td>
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
                            onClick={() =>
                              setNotice(
                                `演示：已模拟提交「${v.version}」审批，未实际持久化。`,
                              )
                            }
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
            共 <strong className="text-slate-700">{filtered.length}</strong>{" "}
            条（演示）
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

      {showApply && (
        <VersionApplyModal
          onClose={() => setShowApply(false)}
          onSubmit={(version) => {
            setShowApply(false);
            setNotice(
              `演示：发版申请「${version || "未命名版本"}」已记录，未实际持久化到数据库。`,
            );
          }}
        />
      )}
    </div>
  );
}

function VersionApplyModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (version: string) => void;
}) {
  const [version, setVersion] = useState("");
  const [project, setProject] = useState(PROJECT_OPTIONS[0] ?? "");
  const [plannedAt, setPlannedAt] = useState("");
  const [notes, setNotes] = useState("");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-semibold">
            发版申请 <DemoBadge />
          </h3>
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
              关联项目
            </label>
            <select
              className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600"
              value={project}
              onChange={(e) => setProject(e.target.value)}
            >
              {PROJECT_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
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
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-700">
            演示模式：提交不会写入数据库，仅用于原型展示发版申请流程。
          </p>
        </div>

        <div className="mt-5 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button onClick={() => onSubmit(version.trim())}>提交申请</Button>
        </div>
      </div>
    </div>
  );
}

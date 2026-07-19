"use client";

import {use, useCallback, useEffect, useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {
  ArrowLeft,
  Info,
  ListChecks,
  FileText,
  History,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Timeline, type TimelineEntry} from "@/components/ui/timeline";
import {LoadingState, formatDateTime} from "@/components/testing/common";
import {apiGet, apiPatch, apiPost, errorMessage} from "@/components/testing/api";
import {
  VERSION_STATUS_META,
  APPROVAL_STATUS_META,
  REQUIREMENT_STATUS_META,
  type VersionApprovalItem,
  type VersionDetail,
} from "@/lib/versions/client-types";

export default function VersionDetailPage({
  params,
}: {
  params: Promise<{id: string}>;
}) {
  const {id} = use(params);
  const router = useRouter();

  const [version, setVersion] = useState<VersionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiGet<VersionDetail>(`/api/versions/${id}`)
      .then((data) => {
        setVersion(data);
        setError(null);
      })
      .catch((err) => {
        setVersion(null);
        setError(errorMessage(err));
      })
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading && !version) {
    return <LoadingState label="加载版本详情..." />;
  }

  if (error || !version) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3">
        <p className="text-sm text-slate-500">{error ?? "版本不存在"}</p>
        <Link href="/versions" className="text-sm text-blue-600 hover:underline">
          返回版本列表
        </Link>
      </div>
    );
  }

  const meta = VERSION_STATUS_META[version.status];
  const released = version.status === "released";
  const releaseNoteLines = (version.releaseNotes ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const timelineItems: TimelineEntry[] = [];
  timelineItems.push({
    time: formatDateTime(version.createdAt),
    title: "版本计划创建",
    desc: version.ownerName ? `发版负责人：${version.ownerName}` : undefined,
    tone: "primary",
  });
  if (version.plannedAt) {
    timelineItems.push({
      time: formatDateTime(version.plannedAt),
      title: "计划发版时间",
      tone: "warning",
    });
  }
  if (version.releasedAt) {
    timelineItems.push({
      time: formatDateTime(version.releasedAt),
      title: "已发版",
      tone: "success",
    });
  }
  if (version.status === "rolled_back") {
    timelineItems.push({
      time: formatDateTime(version.updatedAt),
      title: "已回滚",
      desc: version.rollbackNote ?? undefined,
      tone: "danger",
    });
  }

  function handleSubmitApproval() {
    run(() => apiPost(`/api/versions/${id}/approvals`, {}));
  }

  function handleReview(approvalId: string, status: "approved" | "rejected") {
    run(() =>
      apiPatch(`/api/versions/${id}/approvals/${approvalId}`, {status}),
    );
  }

  function handleRelease() {
    run(() => apiPatch(`/api/versions/${id}`, {status: "released"}));
  }

  function handleRollback() {
    const note = window.prompt("请输入回滚说明（可选）：") ?? "";
    run(() =>
      apiPatch(`/api/versions/${id}`, {
        status: "rolled_back",
        rollbackNote: note.trim() || null,
      }),
    );
  }

  return (
    <div>
      <button
        onClick={() => router.push("/versions")}
        className="mb-3 flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="h-4 w-4" />
        返回版本列表
      </button>

      {/* Header */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[12px] font-medium text-slate-600">
              {version.version}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${meta.cls}`}
            >
              {meta.icon} {meta.label}
            </span>
            {version.projectName && (
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-600">
                {version.projectName}
              </span>
            )}
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            {version.version} 发版计划
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {version.status !== "released" &&
            version.status !== "rolled_back" && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleSubmitApproval}
                  disabled={busy}
                >
                  提交审批
                </Button>
                <Button size="sm" onClick={handleRelease} disabled={busy}>
                  标记已发版
                </Button>
              </>
            )}
          {version.status === "released" && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleRollback}
              disabled={busy}
            >
              回滚
            </Button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">
          {actionError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_320px]">
        {/* Main column */}
        <div className="space-y-4">
          {/* Basic info */}
          <Section
            icon={<Info className="h-4 w-4 text-blue-500" />}
            title="版本基本信息"
          >
            <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
              <InfoItem label="版本号" value={version.version} />
              <InfoItem label="关联项目" value={version.projectName ?? "—"} />
              <InfoItem label="发版负责人" value={version.ownerName ?? "—"} />
              <InfoItem
                label={released ? "实际发版时间" : "计划发版时间"}
                value={formatDateTime(
                  released ? version.releasedAt : version.plannedAt,
                )}
                highlight={released}
              />
              <InfoItem
                label="关联需求数"
                value={`${version.requirements.length} 个`}
              />
              <InfoItem
                label="审批节点数"
                value={`${version.approvals.length} 个`}
              />
              <InfoItem
                label="审批状态"
                value={
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${meta.cls}`}
                  >
                    {meta.label}
                  </span>
                }
              />
            </div>
          </Section>

          {/* Requirements */}
          <Section
            icon={<ListChecks className="h-4 w-4 text-violet-500" />}
            title="包含需求"
          >
            {version.requirements.length === 0 ? (
              <p className="py-4 text-center text-[13px] text-slate-400">
                暂未关联需求
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-slate-50 text-left text-[12px] text-slate-500">
                      <th className="px-3 py-2">需求 ID</th>
                      <th className="px-3 py-2">需求标题</th>
                      <th className="px-3 py-2">状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {version.requirements.map((r) => {
                      const rMeta = r.status
                        ? REQUIREMENT_STATUS_META[r.status]
                        : undefined;
                      return (
                        <tr key={r.linkId} className="border-t border-slate-50">
                          <td className="px-3 py-2 font-medium text-blue-600">
                            {r.id ? r.id.slice(0, 8) : "—"}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {r.title ?? "（需求已删除）"}
                          </td>
                          <td className="px-3 py-2">
                            {rMeta ? (
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${rMeta.cls}`}
                              >
                                {rMeta.label}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          {/* Release notes */}
          <Section
            icon={<FileText className="h-4 w-4 text-emerald-500" />}
            title="发版说明（Release Notes）"
          >
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-[13px] leading-relaxed text-slate-600">
              {releaseNoteLines.length > 0 ? (
                <ol className="list-decimal space-y-1 pl-5">
                  {releaseNoteLines.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ol>
              ) : (
                <p className="text-slate-400">暂无发版说明</p>
              )}
              {version.rollbackNote && (
                <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-700">
                  <strong>回滚方案：</strong>
                  {version.rollbackNote}
                </div>
              )}
            </div>
          </Section>
        </div>

        {/* Sidebar column */}
        <div className="space-y-4">
          {/* Approval flow */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="mb-3 text-[13px] font-semibold text-slate-700">
              发版审批流程
            </h3>
            {version.approvals.length === 0 ? (
              <p className="py-3 text-center text-[12px] text-slate-400">
                暂无审批记录，点击「提交审批」发起。
              </p>
            ) : (
              <div className="space-y-1.5">
                {version.approvals.map((node, i) => (
                  <div key={node.id}>
                    <ApprovalNodeRow
                      node={node}
                      index={i}
                      busy={busy}
                      onReview={handleReview}
                    />
                    {i < version.approvals.length - 1 && (
                      <div className="py-0.5 text-center text-slate-300">↓</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Operations timeline */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
              <History className="h-3.5 w-3.5 text-slate-400" />
              {released ? "发版时间线" : "操作记录"}
            </h3>
            <Timeline items={timelineItems} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex items-center gap-2 border-b border-slate-100 pb-2.5 text-[13px] font-semibold text-slate-700">
        {icon}
        {title}
      </div>
      {children}
    </div>
  );
}

function InfoItem({
  label,
  value,
  highlight,
}: {
  label: string;
  value: React.ReactNode;
  highlight?: boolean;
}) {
  return (
    <div>
      <div className="mb-0.5 text-[11px] text-slate-400">{label}</div>
      <div
        className={`text-[13px] font-medium ${
          highlight ? "text-emerald-600" : "text-slate-700"
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function ApprovalNodeRow({
  node,
  index,
  busy,
  onReview,
}: {
  node: VersionApprovalItem;
  index: number;
  busy: boolean;
  onReview: (approvalId: string, status: "approved" | "rejected") => void;
}) {
  const m = APPROVAL_STATUS_META[node.status];
  return (
    <div className={`rounded-lg border px-3 py-2.5 ${m.cls}`}>
      <div className="flex items-center gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/70 text-[13px] font-semibold text-slate-600">
          {node.status === "pending" ? index + 1 : m.icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-slate-700">
            {node.reviewerName ?? "未指派审批人"}
          </div>
          <div className="truncate text-[11px] text-slate-400">
            {node.comment || formatDateTime(node.createdAt)}
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${m.tagCls}`}
        >
          {m.label}
        </span>
      </div>
      {node.status === "pending" && (
        <div className="mt-2 flex justify-end gap-2">
          <button
            onClick={() => onReview(node.id, "rejected")}
            disabled={busy}
            className="rounded-md border border-rose-200 px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
          >
            驳回
          </button>
          <button
            onClick={() => onReview(node.id, "approved")}
            disabled={busy}
            className="rounded-md border border-emerald-200 px-2 py-1 text-[11px] font-medium text-emerald-600 hover:bg-emerald-50 disabled:opacity-50"
          >
            通过
          </button>
        </div>
      )}
    </div>
  );
}

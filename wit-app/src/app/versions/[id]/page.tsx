"use client";

import {use} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {ArrowLeft, Info, ListChecks, FileText, Package, History} from "lucide-react";
import {Button} from "@/components/ui/button";
import {DemoBadge} from "@/components/ui/demo-badge";
import {Timeline, type TimelineTone} from "@/components/ui/timeline";
import {
  getDemoVersion,
  VERSION_STATUS_META,
  type ApprovalNode,
  type ApprovalState,
  type VersionStatus,
} from "@/lib/demo/versions";

const APPROVAL_STATE_META: Record<
  ApprovalState,
  {cls: string; icon: string; tag: string; tagCls: string}
> = {
  approved: {
    cls: "border-emerald-200 bg-emerald-50",
    icon: "✓",
    tag: "通过",
    tagCls: "bg-emerald-100 text-emerald-700",
  },
  pending: {
    cls: "border-amber-200 bg-amber-50",
    icon: "⏳",
    tag: "审批中",
    tagCls: "bg-amber-100 text-amber-700",
  },
  waiting: {
    cls: "border-slate-200 bg-white",
    icon: "•",
    tag: "等待中",
    tagCls: "bg-slate-100 text-slate-500",
  },
  rejected: {
    cls: "border-rose-200 bg-rose-50",
    icon: "✕",
    tag: "已回滚",
    tagCls: "bg-rose-100 text-rose-700",
  },
};

export default function VersionDetailPage({
  params,
}: {
  params: Promise<{id: string}>;
}) {
  const {id} = use(params);
  const router = useRouter();
  const version = getDemoVersion(id);

  if (!version) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3">
        <p className="text-sm text-slate-500">版本不存在</p>
        <Link href="/versions" className="text-sm text-blue-600 hover:underline">
          返回版本列表
        </Link>
      </div>
    );
  }

  const meta = VERSION_STATUS_META[version.status as VersionStatus];
  const released = version.status === "released";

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
            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-600">
              {version.projectName}
            </span>
            <DemoBadge />
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            {version.version} 发版计划
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {released ? (
            <>
              <Button variant="outline" size="sm">
                下载发版包
              </Button>
              <Button variant="outline" size="sm">
                下载 Release Notes
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="sm">
                编辑
              </Button>
              <Button size="sm">提交审批</Button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_320px]">
        {/* Main column */}
        <div className="space-y-4">
          {/* Basic info */}
          <Section icon={<Info className="h-4 w-4 text-blue-500" />} title="版本基本信息">
            <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
              <InfoItem label="版本号" value={version.version} />
              <InfoItem label="关联项目" value={version.projectName} />
              <InfoItem label="发版负责人" value={version.owner} />
              <InfoItem
                label={released ? "实际发版时间" : "计划发版时间"}
                value={version.releasedAt ?? version.plannedAt}
                highlight={released}
              />
              <InfoItem label="关联需求数" value={`${version.requirements.length} 个`} />
              <InfoItem label="关联任务数" value={`${version.taskCount} 个`} />
              <InfoItem
                label={released ? "测试通过率" : "测试用例数"}
                value={
                  released
                    ? version.testPassText ?? "—"
                    : `${version.testCaseCount} 个`
                }
                highlight={released}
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
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="bg-slate-50 text-left text-[12px] text-slate-500">
                    <th className="px-3 py-2">需求编号</th>
                    <th className="px-3 py-2">需求标题</th>
                    <th className="px-3 py-2">经办人</th>
                    <th className="px-3 py-2">核定工时</th>
                    <th className="px-3 py-2">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {version.requirements.map((r) => (
                    <tr key={r.code} className="border-t border-slate-50">
                      <td className="px-3 py-2 font-medium text-blue-600">
                        {r.code}
                      </td>
                      <td className="px-3 py-2 text-slate-700">{r.title}</td>
                      <td className="px-3 py-2 text-slate-500">{r.owner}</td>
                      <td className="px-3 py-2 text-slate-500">{r.hours}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${r.statusCls}`}
                        >
                          {r.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          {/* Release notes */}
          <Section
            icon={<FileText className="h-4 w-4 text-emerald-500" />}
            title="发版说明（Release Notes）"
          >
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-[13px] leading-relaxed text-slate-600">
              <p className="mb-2 font-semibold text-slate-700">
                {version.version} 版本更新内容：
              </p>
              <ol className="list-decimal space-y-1 pl-5">
                {version.releaseNotes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ol>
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
            <div className="space-y-1.5">
              {version.approvals.map((node, i) => (
                <div key={i}>
                  <ApprovalNodeRow node={node} index={i} />
                  {i < version.approvals.length - 1 && (
                    <div className="py-0.5 text-center text-slate-300">↓</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Operations timeline */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
              <History className="h-3.5 w-3.5 text-slate-400" />
              {released ? "发版时间线" : "操作记录"}
            </h3>
            <Timeline
              items={version.operations.map((op) => ({
                time: op.time,
                title: op.title,
                desc: op.desc,
                tone: (op.tone as TimelineTone) ?? "primary",
              }))}
            />
          </div>

          {/* Package info */}
          {version.packageInfo && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
                <Package className="h-3.5 w-3.5 text-slate-400" />
                版本包信息
              </h3>
              <div className="space-y-1.5 text-[12px] text-slate-500">
                <div>构建版本：{version.packageInfo.buildVersion}</div>
                <div>Git Tag：{version.packageInfo.gitTag}</div>
                <div>包大小：{version.packageInfo.size}</div>
                <div>发版耗时：{version.packageInfo.cost}</div>
              </div>
            </div>
          )}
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

function ApprovalNodeRow({node, index}: {node: ApprovalNode; index: number}) {
  const m = APPROVAL_STATE_META[node.state];
  return (
    <div className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 ${m.cls}`}>
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/70 text-[13px] font-semibold text-slate-600">
        {node.state === "waiting" ? index + 1 : m.icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-slate-700">{node.name}</div>
        <div className="truncate text-[11px] text-slate-400">{node.owner}</div>
      </div>
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${m.tagCls}`}
      >
        {m.tag}
      </span>
    </div>
  );
}

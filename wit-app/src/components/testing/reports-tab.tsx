"use client";

import {EmptyState, EnumBadge, formatDateTime} from "./common";
import {
  DEFECT_SEVERITY_META,
  DEFECT_STATUS_META,
  DEFECT_STATUS_ORDER,
  TEST_CASE_STATUS_META,
  TEST_CASE_STATUS_ORDER,
  TEST_RUN_STATUS_META,
  TEST_RUN_TYPE_META,
  type TestingSummary,
} from "@/lib/testing/client-types";

/**
 * 测试报告：完全基于服务端 summary（用例 / 执行 / 缺陷聚合）与最近批次呈现，
 * 不含任何演示数据。数字随各 Tab 的真实 mutation 同步刷新。
 */
export function ReportsTab({
  summary,
  projectName,
}: {
  summary: TestingSummary;
  projectName: string;
}) {
  const {cases, execution, runs, defects} = summary;
  const openCritical =
    defects.openBySeverity.critical + defects.openBySeverity.major;

  const conclusion = buildConclusion(summary);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-4 text-[14px] font-semibold text-slate-700">
          测试概览 — {projectName}
        </h3>

        <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <SummaryStat
            value={`${execution.passRate}%`}
            label="执行通过率"
            hint={`${execution.passed}/${execution.total} 条执行通过`}
            tone="emerald"
          />
          <SummaryStat
            value={openCritical}
            label="未解决致命/严重缺陷"
            hint={`共 ${defects.open} 个未关闭缺陷`}
            tone="amber"
          />
          <SummaryStat
            value={cases.total}
            label="测试用例总数"
            hint={`生效 ${cases.byStatus.active} · 草稿 ${cases.byStatus.draft}`}
            tone="blue"
          />
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-[13px] leading-relaxed text-slate-600">
          <p className="mb-2">
            <strong className="text-slate-700">测试结论：</strong>
            {conclusion}
          </p>
          <p>
            <strong className="text-slate-700">执行分布：</strong>
            通过 {execution.passed} · 失败 {execution.failed} · 阻塞{" "}
            {execution.blocked} · 跳过 {execution.skipped} · 待执行{" "}
            {execution.pending}（累计 {execution.total} 次执行，来自 {runs.total}{" "}
            个批次）
          </p>
        </div>
      </div>

      {/* 用例状态分布 */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h4 className="mb-3 text-[13px] font-semibold text-slate-700">
          用例状态分布
        </h4>
        <div className="flex flex-wrap gap-2">
          {TEST_CASE_STATUS_ORDER.map((s) => (
            <div
              key={s}
              className="flex items-center gap-2 rounded-lg border border-slate-100 px-3 py-1.5 text-[12px]"
            >
              <EnumBadge meta={TEST_CASE_STATUS_META[s]} />
              <span className="font-semibold text-slate-700">
                {cases.byStatus[s]}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 缺陷状态分布 */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h4 className="mb-3 text-[13px] font-semibold text-slate-700">
          缺陷状态分布
        </h4>
        {defects.total === 0 ? (
          <p className="text-[13px] text-slate-400">暂无缺陷记录</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {DEFECT_STATUS_ORDER.map((s) => (
              <div
                key={s}
                className="flex items-center gap-2 rounded-lg border border-slate-100 px-3 py-1.5 text-[12px]"
              >
                <EnumBadge meta={DEFECT_STATUS_META[s]} />
                <span className="font-semibold text-slate-700">
                  {defects.byStatus[s]}
                </span>
              </div>
            ))}
          </div>
        )}
        {defects.open > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {(["critical", "major", "minor", "trivial"] as const).map((s) =>
              defects.openBySeverity[s] > 0 ? (
                <div
                  key={s}
                  className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-[12px]"
                >
                  <span className="text-slate-400">未关闭</span>
                  <EnumBadge meta={DEFECT_SEVERITY_META[s]} />
                  <span className="font-semibold text-slate-700">
                    {defects.openBySeverity[s]}
                  </span>
                </div>
              ) : null,
            )}
          </div>
        )}
      </div>

      {/* 最近批次 */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h4 className="mb-3 text-[13px] font-semibold text-slate-700">最近批次</h4>
        {runs.recent.length === 0 ? (
          <EmptyState title="暂无执行批次" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50 text-left text-[12px] text-slate-500">
                  <th className="px-3 py-2">批次</th>
                  <th className="px-3 py-2">类型</th>
                  <th className="px-3 py-2">状态</th>
                  <th className="px-3 py-2">通过/总数</th>
                  <th className="px-3 py-2">发起人</th>
                  <th className="px-3 py-2">时间</th>
                </tr>
              </thead>
              <tbody>
                {runs.recent.map((r) => (
                  <tr key={r.id} className="border-t border-slate-50">
                    <td className="px-3 py-2 font-medium text-slate-700">
                      {r.name}
                      {r.version && (
                        <span className="ml-1.5 text-[11px] text-slate-400">
                          {r.version}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <EnumBadge meta={TEST_RUN_TYPE_META[r.type]} />
                    </td>
                    <td className="px-3 py-2">
                      <EnumBadge meta={TEST_RUN_STATUS_META[r.status]} />
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      <span className="font-semibold text-emerald-600">
                        {r.passedCount}
                      </span>
                      /{r.totalCount}
                    </td>
                    <td className="px-3 py-2 text-slate-500">
                      {r.triggeredByName ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-slate-400">
                      {formatDateTime(r.finishedAt ?? r.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function buildConclusion(summary: TestingSummary): string {
  const {cases, execution, defects} = summary;
  if (cases.total === 0) {
    return "该项目暂无测试用例，请先创建用例并组织执行批次后再生成结论。";
  }
  if (execution.total === 0) {
    return `已有 ${cases.total} 条测试用例，但尚未产生任何执行记录，暂无法评估质量。`;
  }
  const openCritical =
    defects.openBySeverity.critical + defects.openBySeverity.major;
  const parts: string[] = [
    `累计执行 ${execution.total} 次，通过率 ${execution.passRate}%。`,
  ];
  if (execution.failed > 0) parts.push(`存在 ${execution.failed} 次失败`);
  if (execution.blocked > 0) parts.push(`${execution.blocked} 次阻塞`);
  if (openCritical > 0) {
    parts.push(
      `仍有 ${openCritical} 个未解决的致命/严重缺陷，建议修复后再发版`,
    );
  } else if (defects.open > 0) {
    parts.push(`另有 ${defects.open} 个未关闭缺陷待跟进`);
  } else {
    parts.push("暂无未关闭的高优缺陷");
  }
  return parts.join("，").replace(/，。/g, "。") + "。";
}

function SummaryStat({
  value,
  label,
  hint,
  tone,
}: {
  value: string | number;
  label: string;
  hint?: string;
  tone: "emerald" | "amber" | "blue";
}) {
  const toneCls = {
    emerald: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-600",
    blue: "bg-blue-50 text-blue-600",
  }[tone];
  return (
    <div className={`rounded-lg py-5 text-center ${toneCls}`}>
      <div className="text-2xl font-bold">{value}</div>
      <div className="mt-1 text-[13px] text-slate-500">{label}</div>
      {hint && <div className="mt-0.5 text-[11px] text-slate-400">{hint}</div>}
    </div>
  );
}

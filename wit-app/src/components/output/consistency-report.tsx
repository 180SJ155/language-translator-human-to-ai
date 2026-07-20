"use client";

import {Fragment} from "react";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Info,
  ShieldCheck,
} from "lucide-react";
import {cn} from "@/lib/utils";

export interface ConsistencyIssue {
  severity: "error" | "warn" | "info";
  type: string;
  message: string;
  location?: string;
  suggestion?: string;
}

export interface ConsistencyReportData {
  overall: "pass" | "warn" | "fail";
  score: number;
  covered: string[];
  uncovered: string[];
  issues: ConsistencyIssue[];
  summary: string;
}

interface ConsistencyReportProps {
  report: ConsistencyReportData;
}

const OVERALL_CONFIG = {
  pass: {
    label: "对齐良好",
    icon: CheckCircle2,
    wrap: "border-emerald-200 bg-emerald-50",
    head: "text-emerald-800",
    sub: "text-emerald-700",
    chip: "bg-emerald-500 text-white",
  },
  warn: {
    label: "存在差异",
    icon: AlertTriangle,
    wrap: "border-amber-200 bg-amber-50",
    head: "text-amber-800",
    sub: "text-amber-700",
    chip: "bg-amber-500 text-white",
  },
  fail: {
    label: "严重不一致",
    icon: XCircle,
    wrap: "border-red-200 bg-red-50",
    head: "text-red-800",
    sub: "text-red-700",
    chip: "bg-red-500 text-white",
  },
} as const;

const SEVERITY_ICON = {
  error: XCircle,
  warn: AlertTriangle,
  info: Info,
} as const;

const SEVERITY_TONE = {
  error: "text-red-600 bg-red-50 border-red-200",
  warn: "text-amber-600 bg-amber-50 border-amber-200",
  info: "text-blue-600 bg-blue-50 border-blue-200",
} as const;

const TYPE_LABEL: Record<string, string> = {
  missingRequirement: "需求未覆盖",
  scopeCreep: "范围越界",
  ungroundedReference: "引用未接地",
  brokenScenario: "场景缺失",
  crossTaskDependency: "拆分不当",
  acceptanceGap: "验收缺口",
};

function Chip({children, tone}: {children: React.ReactNode; tone: string}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-none align-middle",
        tone,
      )}
    >
      {children}
    </span>
  );
}

export function ConsistencyReportView({report}: ConsistencyReportProps) {
  const cfg = OVERALL_CONFIG[report.overall] ?? OVERALL_CONFIG.warn;
  const OverallIcon = cfg.icon;
  const sortedIssues = [...report.issues].sort((a, b) => {
    const order = {error: 0, warn: 1, info: 2} as const;
    return order[a.severity] - order[b.severity];
  });

  return (
    <div className={cn("rounded-xl border p-4", cfg.wrap)}>
      <div className="flex items-start gap-3">
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
            cfg.chip,
          )}
        >
          <OverallIcon className="h-5 w-5" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={cn("text-[14px] font-semibold", cfg.head)}>
              一致性校验：{cfg.label}
            </span>
            <span
              className={cn(
                "rounded-md px-2 py-0.5 text-[11px] font-bold",
                cfg.chip,
              )}
            >
              {report.score}/100
            </span>
            <span className="text-[11px] text-slate-500">
              覆盖 {report.covered.length} 项 / 未覆盖 {report.uncovered.length} 项
            </span>
          </div>
          {report.summary && (
            <p className={cn("mt-1 text-[12px] leading-relaxed", cfg.sub)}>
              {report.summary}
            </p>
          )}
        </div>
      </div>

      {report.uncovered.length > 0 && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
          <div className="mb-1.5 text-[12px] font-semibold text-slate-700">
            未覆盖的确认单条目
          </div>
          <ul className="space-y-1">
            {report.uncovered.map((item, i) => (
              <li
                key={i}
                className="flex items-start gap-1.5 text-[12px] text-slate-600"
              >
                <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-amber-500" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {sortedIssues.length > 0 && (
        <div className="mt-3 space-y-2">
          {sortedIssues.map((issue, i) => {
            const Icon = SEVERITY_ICON[issue.severity] ?? Info;
            const tone = SEVERITY_TONE[issue.severity] ?? SEVERITY_TONE.info;
            const typeLabel = TYPE_LABEL[issue.type] ?? issue.type;
            return (
              <div
                key={i}
                className="rounded-lg border border-slate-200 bg-white p-3"
              >
                <div className="flex items-start gap-2">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Chip tone={tone}>{typeLabel}</Chip>
                      {issue.location && (
                        <span className="text-[11px] text-slate-500">
                          @ {issue.location}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[12px] leading-relaxed text-slate-700">
                      {issue.message}
                    </p>
                    {issue.suggestion && (
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                        <Fragment>
                          <span className="font-semibold text-slate-600">
                            建议：
                          </span>
                          {issue.suggestion}
                        </Fragment>
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {report.overall === "pass" && sortedIssues.length === 0 && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-white p-3 text-[12px] text-emerald-700">
          <ShieldCheck className="h-4 w-4" />
          所有 Requirement/Scenario 均被任务覆盖，可放心生成看板。
        </div>
      )}
    </div>
  );
}

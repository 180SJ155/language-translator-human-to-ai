"use client";

import {useCallback, useEffect, useState} from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  RefreshCw,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {
  ConsistencyReportView,
  type ConsistencyReportData,
} from "@/components/output/consistency-report";
import {cn} from "@/lib/utils";

interface MachineReportRule {
  id: string;
  passed: boolean;
  severity: "error" | "warn";
  findings: Array<{location: string; message: string}>;
}

interface MachineReport {
  rules: MachineReportRule[];
  summary: {errors: number; warns: number; total: number};
}

interface ConsistencyRunRow {
  id: string;
  attemptNo: number;
  trigger: "compile" | "retry" | "manual" | "converge";
  status: "running" | "passed" | "warned" | "failed" | "aborted";
  machineReport: MachineReport | null;
  aiReport: ConsistencyReportData | null;
  fixHints: unknown;
  durationMs: number | null;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface ConsistencyRunsPanelProps {
  requirementId: string;
  /** 向后兼容：如果还没有 consistency_runs，展示 compile 时存的报告 */
  fallbackReport?: ConsistencyReportData | null;
}

const TRIGGER_LABEL: Record<ConsistencyRunRow["trigger"], string> = {
  compile: "首次编译",
  retry: "自动重试",
  manual: "手动重试",
  converge: "漂移触发",
};

const STATUS_LABEL: Record<ConsistencyRunRow["status"], string> = {
  running: "运行中",
  passed: "通过",
  warned: "有警告",
  failed: "失败",
  aborted: "中断",
};

const STATUS_TONE: Record<ConsistencyRunRow["status"], string> = {
  running: "bg-slate-100 text-slate-700",
  passed: "bg-emerald-100 text-emerald-700",
  warned: "bg-amber-100 text-amber-700",
  failed: "bg-rose-100 text-rose-700",
  aborted: "bg-slate-100 text-slate-500",
};

export function ConsistencyRunsPanel({
  requirementId,
  fallbackReport,
}: ConsistencyRunsPanelProps) {
  const [runs, setRuns] = useState<ConsistencyRunRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showMachine, setShowMachine] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/requirements/${requirementId}/consistency-runs`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setRuns(data.runs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [requirementId]);

  useEffect(() => {
    reload();
  }, [reload]);

  async function handleRetry() {
    setRetrying(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/requirements/${requirementId}/consistency-runs/retry`,
        {method: "POST"},
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRetrying(false);
    }
  }

  if (loading) {
    return (
      <div className="mb-4 flex h-20 items-center justify-center text-[12px] text-slate-400">
        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
        加载一致性校验历史...
      </div>
    );
  }

  const latest = runs[0];
  const report: ConsistencyReportData | null =
    (latest?.aiReport as ConsistencyReportData | undefined) ?? fallbackReport ?? null;

  return (
    <div className="mb-4 space-y-2">
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
          {error}
        </div>
      )}

      {report && <ConsistencyReportView report={report} />}

      {/* Action bar */}
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <Button
          size="sm"
          variant="outline"
          onClick={handleRetry}
          disabled={retrying}
        >
          {retrying ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          )}
          {retrying ? "重试中..." : "手动重试"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setShowMachine((v) => !v)}
        >
          {showMachine ? (
            <ChevronDown className="mr-1.5 h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="mr-1.5 h-3.5 w-3.5" />
          )}
          机器校验
          {latest?.machineReport && (
            <span
              className={cn(
                "ml-1.5 rounded px-1 py-0.5 text-[10px] font-semibold",
                latest.machineReport.summary.errors > 0
                  ? "bg-rose-100 text-rose-700"
                  : latest.machineReport.summary.warns > 0
                    ? "bg-amber-100 text-amber-700"
                    : "bg-emerald-100 text-emerald-700",
              )}
            >
              {latest.machineReport.summary.errors}e/{latest.machineReport.summary.warns}w
            </span>
          )}
        </Button>
        {runs.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setShowHistory((v) => !v)}
          >
            {showHistory ? (
              <ChevronDown className="mr-1.5 h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="mr-1.5 h-3.5 w-3.5" />
            )}
            历史（{runs.length}）
          </Button>
        )}
      </div>

      {/* Machine report */}
      {showMachine && latest?.machineReport && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="mb-2 text-[12px] font-semibold text-slate-700">
            机器校验（5 条规则，0 LLM 成本）
          </div>
          <ul className="space-y-1.5">
            {latest.machineReport.rules.map((r) => (
              <li
                key={r.id}
                className="flex items-start gap-2 text-[12px]"
              >
                {r.passed ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle
                    className={cn(
                      "mt-0.5 h-3.5 w-3.5 shrink-0",
                      r.severity === "error" ? "text-rose-600" : "text-amber-600",
                    )}
                  />
                )}
                <div className="flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-slate-200 px-1 py-0.5 text-[10px] font-bold text-slate-700">
                      {r.id}
                    </span>
                    <span
                      className={cn(
                        "font-medium",
                        r.passed
                          ? "text-slate-600"
                          : r.severity === "error"
                            ? "text-rose-700"
                            : "text-amber-700",
                      )}
                    >
                      {r.passed ? "通过" : r.severity === "error" ? "阻断" : "警告"}
                    </span>
                  </div>
                  {r.findings.length > 0 && (
                    <ul className="mt-1 space-y-0.5 pl-1">
                      {r.findings.map((f, i) => (
                        <li
                          key={i}
                          className="text-[11px] text-slate-600"
                        >
                          <span className="text-slate-500">@{f.location}</span>{" "}
                          {f.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Attempts history */}
      {showHistory && runs.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="mb-2 text-[12px] font-semibold text-slate-700">
            校验历史
          </div>
          <ul className="space-y-1.5">
            {runs.map((r) => (
              <li
                key={r.id}
                className="flex items-center gap-2 text-[12px]"
              >
                <span className="rounded bg-slate-200 px-1 py-0.5 text-[10px] font-bold text-slate-700">
                  #{r.attemptNo}
                </span>
                <span className="text-slate-500">
                  {TRIGGER_LABEL[r.trigger]}
                </span>
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[10px] font-medium",
                    STATUS_TONE[r.status],
                  )}
                >
                  {STATUS_LABEL[r.status]}
                </span>
                {r.durationMs != null && (
                  <span className="flex items-center gap-0.5 text-[11px] text-slate-500">
                    <Clock className="h-3 w-3" />
                    {r.durationMs < 1000
                      ? `${r.durationMs}ms`
                      : `${(r.durationMs / 1000).toFixed(1)}s`}
                  </span>
                )}
                <span className="text-[11px] text-slate-400">
                  {new Date(r.createdAt).toLocaleString("zh-CN", {
                    hour12: false,
                  })}
                </span>
                {r.error && (
                  <span className="truncate text-[11px] text-rose-600">
                    {r.error}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!report && !loading && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[12px] text-slate-500">
          尚无一致性校验记录。点击"手动重试"触发一次校验。
        </div>
      )}
    </div>
  );
}

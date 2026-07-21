"use client";

import {useState} from "react";
import {Activity, AlertCircle, AlertTriangle, CheckCircle2, Loader2, Sparkles} from "lucide-react";
import {Button} from "@/components/ui/button";

interface DriftFinding {
  code: "D1" | "D2" | "D3" | "D4" | "D5";
  severity: "error" | "warn";
  location: string;
  detail: string;
  recommendation: string;
}

interface DriftReport {
  requirementId: string;
  snapshotVersion: number;
  generatedAt: string;
  findings: DriftFinding[];
  overall: "healthy" | "drifted" | "critical";
}

interface ConvergePanelProps {
  requirementId: string;
}

export function ConvergePanel({requirementId}: ConvergePanelProps) {
  const [report, setReport] = useState<DriftReport | null>(null);
  const [d3Findings, setD3Findings] = useState<DriftFinding[]>([]);
  const [loading, setLoading] = useState(false);
  const [d3Loading, setD3Loading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runConverge() {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(
        `/api/requirements/${requirementId}/converge`,
        {method: "POST"},
      );
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as DriftReport;
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  async function runD3() {
    setD3Loading(true);
    setError(null);
    try {
      const resp = await fetch(
        `/api/requirements/${requirementId}/converge/deep`,
        {method: "POST"},
      );
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as {findings: DriftFinding[]};
      setD3Findings(data.findings ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setD3Loading(false);
    }
  }

  const overallColor =
    report?.overall === "healthy"
      ? "text-emerald-600 bg-emerald-50 border-emerald-200"
      : report?.overall === "drifted"
        ? "text-amber-600 bg-amber-50 border-amber-200"
        : report?.overall === "critical"
          ? "text-rose-600 bg-rose-50 border-rose-200"
          : "text-slate-600 bg-slate-50 border-slate-200";

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-700">
          <Activity className="h-4 w-4 text-violet-500" />
          漂移检测（Converge）
        </div>
        <div className="flex gap-1.5">
          <Button size="sm" variant="outline" onClick={runConverge} disabled={loading}>
            {loading ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Activity className="mr-1.5 h-3.5 w-3.5" />
            )}
            {report ? "重新检测" : "检测漂移"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={runD3}
            disabled={d3Loading}
            title="调用 AI 做 BDD × cursorInstructions 的语义漂移审计（D3），约 3-5 秒"
          >
            {d3Loading ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            )}
            {d3Loading ? "AI 检测中..." : "深度检测（AI）"}
          </Button>
        </div>
      </div>

      {error && (
        <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
          {error}
        </div>
      )}

      {report && (
        <div className="space-y-3">
          <div className={`rounded-lg border px-3 py-2 text-[12px] ${overallColor}`}>
            <div className="flex items-center gap-2 font-semibold">
              {report.overall === "healthy" ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : report.overall === "drifted" ? (
                <AlertTriangle className="h-4 w-4" />
              ) : (
                <AlertCircle className="h-4 w-4" />
              )}
              {report.overall === "healthy"
                ? "健康：实现与 spec 一致"
                : report.overall === "drifted"
                  ? "存在漂移：建议核对"
                  : "严重漂移：阻断交付"}
              <span className="ml-auto text-[11px] opacity-70">
                基于 snapshot v{report.snapshotVersion}
              </span>
            </div>
          </div>

          {report.findings.length === 0 && d3Findings.length === 0 ? (
            <div className="text-[12px] text-slate-500">
              没有发现漂移项，所有维度检查通过。
            </div>
          ) : (
            <ul className="space-y-2">
              {[...report.findings, ...d3Findings].map((f, i) => (
                <li
                  key={`${f.code}-${i}`}
                  className={`rounded-lg border px-3 py-2 text-[12px] ${
                    f.severity === "error"
                      ? "border-rose-200 bg-rose-50/40"
                      : "border-amber-200 bg-amber-50/40"
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium text-slate-700">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        f.severity === "error"
                          ? "bg-rose-100 text-rose-700"
                          : "bg-amber-100 text-amber-700"
                      }`}
                    >
                      {f.code}
                    </span>
                    <span className="text-slate-600">{f.location}</span>
                    {f.code === "D3" && (
                      <span className="rounded bg-violet-100 px-1 py-0.5 text-[9px] text-violet-700">
                        AI
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-slate-700">{f.detail}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    建议：{f.recommendation}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!report && d3Findings.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] text-slate-500">
            以下为 D3 深度检测结果（未跑机器检测）
          </div>
          <ul className="space-y-2">
            {d3Findings.map((f, i) => (
              <li
                key={`d3-${i}`}
                className={`rounded-lg border px-3 py-2 text-[12px] ${
                  f.severity === "error"
                    ? "border-rose-200 bg-rose-50/40"
                    : "border-amber-200 bg-amber-50/40"
                }`}
              >
                <div className="flex items-center gap-2 font-medium text-slate-700">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      f.severity === "error"
                        ? "bg-rose-100 text-rose-700"
                        : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    D3
                  </span>
                  <span className="text-slate-600">{f.location}</span>
                  <span className="rounded bg-violet-100 px-1 py-0.5 text-[9px] text-violet-700">
                    AI
                  </span>
                </div>
                <div className="mt-1 text-slate-700">{f.detail}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  建议：{f.recommendation}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!report && !loading && (
        <div className="text-[12px] text-slate-500">
          点击"检测漂移"，对比 spec 快照与当前实现状态（task / test_case / defect）。
        </div>
      )}
    </div>
  );
}

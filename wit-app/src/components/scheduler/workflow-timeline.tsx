"use client";

import {cn} from "@/lib/utils";
import {Check, Loader2, X} from "lucide-react";

/**
 * 实时工作流节点流：把 scheduler_job 的阶段
 * planning → executing → verifying → reviewing → done/failed
 * 渲染成横向节点，高亮当前阶段。数据来源为调度看板的 latestJob.status。
 */

const STAGES = [
  {key: "planning", label: "规划"},
  {key: "executing", label: "执行"},
  {key: "verifying", label: "验证"},
  {key: "reviewing", label: "评审"},
  {key: "done", label: "完成"},
] as const;

type StageState = "done" | "active" | "failed" | "pending";

function computeStates(status: string | null): StageState[] {
  // pending / null：尚未开始，所有阶段待定
  if (!status || status === "pending") {
    return STAGES.map(() => "pending");
  }
  if (status === "done") {
    return STAGES.map(() => "done");
  }
  const activeIndex = STAGES.findIndex((s) => s.key === status);
  if (status === "failed") {
    // 失败：无法确定精确阶段，最后一个节点标记为失败，其余视为已经过
    return STAGES.map((_, i) =>
      i === STAGES.length - 1 ? "failed" : "done",
    );
  }
  return STAGES.map((_, i) => {
    if (i < activeIndex) return "done";
    if (i === activeIndex) return "active";
    return "pending";
  });
}

export function WorkflowTimeline({
  status,
  compact = false,
}: {
  status: string | null;
  compact?: boolean;
}) {
  const states = computeStates(status);
  const dot = compact ? "h-5 w-5" : "h-7 w-7";

  return (
    <div className="flex items-center">
      {STAGES.map((stage, i) => {
        const state = states[i];
        const isLast = i === STAGES.length - 1;
        return (
          <div key={stage.key} className="flex items-center">
            <div className="flex flex-col items-center gap-1">
              <div
                className={cn(
                  "flex items-center justify-center rounded-full border-2 transition-colors",
                  dot,
                  state === "done" &&
                    "border-emerald-500 bg-emerald-500 text-white",
                  state === "active" &&
                    "border-blue-500 bg-blue-50 text-blue-600",
                  state === "failed" &&
                    "border-rose-500 bg-rose-500 text-white",
                  state === "pending" &&
                    "border-slate-200 bg-white text-slate-300",
                )}
              >
                {state === "done" ? (
                  <Check className={compact ? "h-3 w-3" : "h-4 w-4"} />
                ) : state === "active" ? (
                  <Loader2
                    className={cn(
                      "animate-spin",
                      compact ? "h-3 w-3" : "h-4 w-4",
                    )}
                  />
                ) : state === "failed" ? (
                  <X className={compact ? "h-3 w-3" : "h-4 w-4"} />
                ) : (
                  <span
                    className={cn(
                      "rounded-full bg-slate-300",
                      compact ? "h-1.5 w-1.5" : "h-2 w-2",
                    )}
                  />
                )}
              </div>
              {!compact && (
                <span
                  className={cn(
                    "text-[11px]",
                    state === "active"
                      ? "font-medium text-blue-600"
                      : state === "failed"
                        ? "font-medium text-rose-600"
                        : state === "done"
                          ? "text-slate-500"
                          : "text-slate-300",
                  )}
                >
                  {stage.label}
                </span>
              )}
            </div>
            {!isLast && (
              <div
                className={cn(
                  compact ? "mx-1 w-5" : "mx-1.5 w-8",
                  "h-0.5 rounded",
                  states[i + 1] === "pending"
                    ? "bg-slate-200"
                    : state === "failed"
                      ? "bg-rose-300"
                      : "bg-emerald-400",
                  compact ? "mb-0" : "mb-5",
                )}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

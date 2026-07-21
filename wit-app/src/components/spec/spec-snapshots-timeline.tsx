"use client";

import {useEffect, useState} from "react";
import {
  ChevronDown,
  ChevronRight,
  GitCommit,
  Loader2,
} from "lucide-react";
import {cn} from "@/lib/utils";

interface SnapshotRow {
  id: string;
  version: number;
  trigger: "compile" | "manual" | "converge";
  createdAt: string;
  stats: {
    specItemCount: number;
    taskCount: number;
    hasMachineReport: boolean;
    hasAiReport: boolean;
  };
}

interface SpecSnapshotsTimelineProps {
  requirementId: string;
}

const TRIGGER_LABEL: Record<SnapshotRow["trigger"], string> = {
  compile: "编译触发",
  manual: "手动触发",
  converge: "漂移触发",
};

export function SpecSnapshotsTimeline({
  requirementId,
}: SpecSnapshotsTimelineProps) {
  const [snapshots, setSnapshots] = useState<SnapshotRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    fetch(`/api/requirements/${requirementId}/spec-snapshots`)
      .then((r) => r.json())
      .then((data) => setSnapshots(data.snapshots ?? []))
      .catch(() => {
        // ignore
      })
      .finally(() => setLoading(false));
  }, [requirementId]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-700">
          <GitCommit className="h-4 w-4 text-slate-500" />
          Spec 快照时间线
        </div>
        <div className="mt-3 flex h-12 items-center justify-center text-[12px] text-slate-400">
          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          加载中...
        </div>
      </div>
    );
  }

  if (snapshots.length === 0) {
    return null;
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <button
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between text-left"
      >
        <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-700">
          {expanded ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          )}
          <GitCommit className="h-4 w-4 text-slate-500" />
          Spec 快照时间线
          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-normal text-slate-500">
            {snapshots.length} 个版本
          </span>
        </div>
        <span className="text-[11px] text-slate-400">
          最新 v{snapshots[0].version}
        </span>
      </button>

      {expanded && (
        <ol className="mt-3 space-y-2 border-l border-slate-200 pl-4">
          {snapshots.map((s, i) => (
            <li
              key={s.id}
              className={cn(
                "relative",
                i === 0 && "text-slate-700",
                i !== 0 && "text-slate-500",
              )}
            >
              <span
                className={cn(
                  "absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2",
                  i === 0
                    ? "border-violet-500 bg-violet-500"
                    : "border-slate-300 bg-white",
                )}
              />
              <div className="flex items-center gap-2 text-[12px] font-medium">
                <span className="font-mono">v{s.version}</span>
                <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px]">
                  {TRIGGER_LABEL[s.trigger]}
                </span>
                {i === 0 && (
                  <span className="rounded bg-emerald-100 px-1 py-0.5 text-[10px] text-emerald-700">
                    当前
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {new Date(s.createdAt).toLocaleString("zh-CN", {hour12: false})}
                {" · "}
                {s.stats.specItemCount} spec_items · {s.stats.taskCount} tasks
                {s.stats.hasAiReport && " · 含一致性报告"}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

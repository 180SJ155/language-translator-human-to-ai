import type {ReactNode} from "react";
import {cn} from "@/lib/utils";

export type TimelineTone = "primary" | "success" | "warning" | "danger" | "slate";

const DOT_TONE: Record<TimelineTone, string> = {
  primary: "bg-blue-500 ring-blue-100",
  success: "bg-emerald-500 ring-emerald-100",
  warning: "bg-amber-500 ring-amber-100",
  danger: "bg-rose-500 ring-rose-100",
  slate: "bg-slate-300 ring-slate-100",
};

export interface TimelineEntry {
  time?: string;
  title: ReactNode;
  desc?: ReactNode;
  tone?: TimelineTone;
}

/**
 * 竖向时间线：用于版本操作记录、发版时间线、需求处理进度等。
 */
export function Timeline({
  items,
  className,
}: {
  items: TimelineEntry[];
  className?: string;
}) {
  return (
    <div className={cn("relative pl-6", className)}>
      <span className="absolute left-[6px] top-1 bottom-1 w-px bg-slate-200" />
      <div className="space-y-4">
        {items.map((item, i) => (
          <div key={i} className="relative">
            <span
              className={cn(
                "absolute -left-[20px] top-1 h-3 w-3 rounded-full ring-2",
                DOT_TONE[item.tone ?? "primary"],
              )}
            />
            {item.time && (
              <div className="mb-1 text-[11px] text-slate-400">{item.time}</div>
            )}
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="text-[13px] font-medium text-slate-700">
                {item.title}
              </div>
              {item.desc && (
                <div className="mt-0.5 text-[12px] text-slate-500">
                  {item.desc}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

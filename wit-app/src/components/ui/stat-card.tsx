import type {LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";

export type StatTone =
  | "blue"
  | "emerald"
  | "amber"
  | "violet"
  | "cyan"
  | "rose"
  | "slate";

const TONE_MAP: Record<StatTone, {icon: string; value: string}> = {
  blue: {icon: "bg-blue-50 text-blue-600", value: "text-blue-600"},
  emerald: {icon: "bg-emerald-50 text-emerald-600", value: "text-emerald-600"},
  amber: {icon: "bg-amber-50 text-amber-600", value: "text-amber-600"},
  violet: {icon: "bg-violet-50 text-violet-600", value: "text-violet-600"},
  cyan: {icon: "bg-cyan-50 text-cyan-600", value: "text-cyan-600"},
  rose: {icon: "bg-rose-50 text-rose-600", value: "text-rose-600"},
  slate: {icon: "bg-slate-100 text-slate-600", value: "text-slate-800"},
};

/**
 * 统计卡片：左侧彩色图标 + 数值 + 标签，对齐原型 stat-card 样式。
 */
export function StatCard({
  label,
  value,
  icon: Icon,
  tone = "slate",
  hint,
  className,
}: {
  label: string;
  value: string | number;
  icon?: LucideIcon;
  tone?: StatTone;
  hint?: string;
  className?: string;
}) {
  const t = TONE_MAP[tone];
  return (
    <div
      className={cn(
        "flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4",
        className,
      )}
    >
      {Icon && (
        <div
          className={cn(
            "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl",
            t.icon,
          )}
        >
          <Icon className="h-5.5 w-5.5" />
        </div>
      )}
      <div className="min-w-0">
        <div className={cn("text-2xl font-bold leading-tight", t.value)}>
          {value}
        </div>
        <div className="mt-0.5 truncate text-[13px] text-slate-500">
          {label}
        </div>
        {hint && <div className="mt-0.5 text-[11px] text-slate-400">{hint}</div>}
      </div>
    </div>
  );
}

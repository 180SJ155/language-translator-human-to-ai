import {cn} from "@/lib/utils";

/**
 * Unified status badge with a single global color convention:
 * - 进行中 (in progress) → blue
 * - 已完成 (completed)   → green
 * - 待处理 (pending)     → slate
 * - AI 已完成 (review)   → amber
 * - 失败/阻塞 (blocked)  → red
 */
export type UnifiedStatus =
  | "pending"
  | "in_progress"
  | "ai_completed"
  | "completed"
  | "failed"
  | "to_test"
  | "testing";

const STATUS_MAP: Record<UnifiedStatus, {label: string; cls: string}> = {
  pending: {label: "待执行", cls: "bg-slate-100 text-slate-600"},
  in_progress: {label: "AI执行中", cls: "bg-blue-100 text-blue-700"},
  to_test: {label: "待测试", cls: "bg-cyan-100 text-cyan-700"},
  testing: {label: "测试中", cls: "bg-indigo-100 text-indigo-700"},
  ai_completed: {label: "AI已完成", cls: "bg-amber-100 text-amber-700"},
  completed: {label: "已完成", cls: "bg-emerald-100 text-emerald-700"},
  failed: {label: "失败", cls: "bg-rose-100 text-rose-700"},
};

export function StatusBadge({
  status,
  className,
}: {
  status: UnifiedStatus | string;
  className?: string;
}) {
  const meta = STATUS_MAP[status as UnifiedStatus] ?? {
    label: status,
    cls: "bg-slate-100 text-slate-600",
  };
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium",
        meta.cls,
        className,
      )}
    >
      {meta.label}
    </span>
  );
}

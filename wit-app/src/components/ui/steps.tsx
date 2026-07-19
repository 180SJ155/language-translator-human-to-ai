import {Check} from "lucide-react";
import {cn} from "@/lib/utils";

export interface StepItem {
  label: string;
  desc?: string;
}

/**
 * 横向步骤条：用于新建需求四步向导等场景。
 * current 为 0 基索引，小于 current 的步骤视为已完成。
 */
export function Steps({
  steps,
  current,
  className,
}: {
  steps: StepItem[];
  current: number;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center", className)}>
      {steps.map((step, i) => {
        const done = i < current;
        const active = i === current;
        const isLast = i === steps.length - 1;
        return (
          <div key={i} className="flex flex-1 items-center last:flex-none">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold transition-colors",
                  done
                    ? "bg-emerald-500 text-white"
                    : active
                      ? "bg-blue-600 text-white"
                      : "bg-slate-200 text-slate-500",
                )}
              >
                {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
              </span>
              <div className="hidden sm:block">
                <div
                  className={cn(
                    "text-[12px] font-medium whitespace-nowrap",
                    active
                      ? "text-blue-600"
                      : done
                        ? "text-slate-700"
                        : "text-slate-400",
                  )}
                >
                  {step.label}
                </div>
                {step.desc && (
                  <div className="text-[10px] text-slate-400">{step.desc}</div>
                )}
              </div>
            </div>
            {!isLast && (
              <div
                className={cn(
                  "mx-3 h-0.5 flex-1 rounded",
                  done ? "bg-emerald-400" : "bg-slate-200",
                )}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

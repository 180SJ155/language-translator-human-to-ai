import {FlaskConical} from "lucide-react";
import {cn} from "@/lib/utils";

/**
 * 演示数据标识：明确标记页面/区块使用的是演示（mock）数据，
 * 而非来自真实 API 的持久化数据。
 */
export function DemoBadge({
  label = "演示数据",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700",
        className,
      )}
    >
      <FlaskConical className="h-3 w-3" />
      {label}
    </span>
  );
}

/**
 * 演示字段标识：用于表格/详情中由 typed adapter 生成的稳定演示值，
 * 区别于真实字段。
 */
export function DemoFieldTag({className}: {className?: string}) {
  return (
    <span
      className={cn(
        "ml-1 inline-flex items-center rounded bg-amber-50 px-1 py-0.5 text-[9px] font-medium text-amber-600 align-middle",
        className,
      )}
      title="演示字段：由 typed adapter 生成的稳定演示值，非真实数据"
    >
      演示
    </span>
  );
}

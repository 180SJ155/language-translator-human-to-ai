"use client";

import {Shield} from "lucide-react";
import {cn} from "@/lib/utils";

interface RiskBannerProps {
  riskLevel: "low" | "medium" | "high";
  description: string;
}

const riskConfig = {
  low: {
    label: "低风险",
    bgClass: "bg-emerald-50 border-emerald-200",
    iconBg: "bg-emerald-500",
    titleClass: "text-emerald-800",
    descClass: "text-emerald-700",
    levelClass: "bg-emerald-500 text-white",
  },
  medium: {
    label: "中风险",
    bgClass: "bg-amber-50 border-amber-200",
    iconBg: "bg-amber-500",
    titleClass: "text-amber-800",
    descClass: "text-amber-700",
    levelClass: "bg-amber-500 text-white",
  },
  high: {
    label: "高风险",
    bgClass: "bg-red-50 border-red-200",
    iconBg: "bg-red-500",
    titleClass: "text-red-800",
    descClass: "text-red-700",
    levelClass: "bg-red-500 text-white",
  },
};

export function RiskBanner({riskLevel, description}: RiskBannerProps) {
  const config = riskConfig[riskLevel];

  return (
    <div
      className={cn(
        "flex items-center gap-2.5 rounded-lg border p-3.5",
        config.bgClass,
      )}
    >
      <div
        className={cn(
          "flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg",
          config.iconBg,
        )}
      >
        <Shield className="h-[18px] w-[18px] text-white" />
      </div>
      <div className="flex-1">
        <div className={cn("text-[13px] font-semibold", config.titleClass)}>
          风险提示
        </div>
        <div className={cn("mt-0.5 text-xs", config.descClass)}>
          {description}
        </div>
      </div>
      <span
        className={cn(
          "rounded-md px-2.5 py-1 text-xs font-semibold",
          config.levelClass,
        )}
      >
        {config.label}
      </span>
    </div>
  );
}
